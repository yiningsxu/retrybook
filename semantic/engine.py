"""Local BGE retrieval. Only small, derived embeddings and lesson IDs are persisted.
Indexing is a separate offline command. The stdin worker never fetches anything.
"""
from pathlib import Path
import hashlib
import json
import re
import sys
import unicodedata as ud

import numpy as np
import onnxruntime as ort

ROOT = Path(__file__).resolve().parent
MODEL = ROOT / 'models' / 'bge.onnx'
VOCAB = ROOT / 'models' / 'vocab.txt'
INDEX = ROOT / 'lessons.npz'
BOOKS = ROOT.parent / 'src' / 'textbooks.json'
MODEL_HASH = '69a0b846f4f116b5e6aabf9546ea6754d02264f3211a13a1bd69b31b8040749a'
VOCAB_HASH = '45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c'
TOKEN = re.compile(r'[\u3400-\u9fff\uf900-\ufaff]|[a-z0-9]+|[^\s]')
sys.path.insert(0,str(ROOT))
from terms import Terms
ort.disable_telemetry_events()


def digest(path):
    with open(path, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def normalized(x):
    return x/np.maximum(np.linalg.norm(x, axis=-1, keepdims=True), 1e-9)


class Encoder:
    def __init__(self, build=False):
        if digest(MODEL)!=MODEL_HASH or digest(VOCAB)!=VOCAB_HASH:
            raise ValueError('模型文件校验失败')
        self.vocab = {t:i for i,t in enumerate(VOCAB.read_text(encoding='utf-8').splitlines())}
        opts=ort.SessionOptions()
        opts.intra_op_num_threads=4 if build else 2
        opts.inter_op_num_threads=1
        opts.add_session_config_entry('session.intra_op.allow_spinning','0')
        self.session=ort.InferenceSession(str(MODEL),sess_options=opts,providers=['CPUExecutionProvider'])
        self.inputs=[x.name for x in self.session.get_inputs()]

    def tokenize(self, text, limit):
        # BertTokenizer Chinese boundaries, lowercase and greedy longest matching WordPiece.
        text=ud.normalize('NFD',ud.normalize('NFKC',text).lower())
        text=''.join(c for c in text if ud.category(c) not in ('Mn','Cf'))
        v=self.vocab
        ids=[v['[CLS]']]
        for word in TOKEN.findall(text):
            if word in v:
                ids.append(v[word])
            elif len(word)>100:
                ids.append(v['[UNK]'])
            else:
                start=0
                parts=[]
                while start<len(word):
                    for end in range(len(word),start,-1):
                        key=('##' if start else '')+word[start:end]
                        if key in v:
                            parts.append(v[key])
                            start=end
                            break
                    else:
                        parts=[v['[UNK]']]
                        break
                ids.extend(parts)
            if len(ids)>=limit-1: break
        return ids[:limit-1]+[v['[SEP]']]

    def encode(self, texts, limit=192):
        tokens=[self.tokenize(s,limit) for s in texts]
        width=max(map(len,tokens))
        ids=np.zeros((len(tokens),width),dtype=np.int64)
        mask=np.zeros_like(ids)
        for row,t in enumerate(tokens):
            ids[row,:len(t)]=t
            mask[row,:len(t)]=1
        data={'input_ids':ids,'attention_mask':mask,'token_type_ids':np.zeros_like(ids)}
        hidden=self.session.run(None,{name:data[name] for name in self.inputs})[0]
        return normalized(hidden[:,0] if hidden.ndim==3 else hidden)


def clean(text):
    text=ud.normalize('NFKC',text).replace('仅供个人学习使用,未经授权不得另做他用','')
    text=re.sub(r'[\ue000-\uf8ff\x00-\x1f]+',' ',text)
    text=re.sub(r'\s+',' ',text)
    return re.sub(r'(?<=[一-龥])\s+(?=[一-龥])','',text).strip()


def passages(pages, lesson, last):
    # Several distinct passages across a section, with a hard bound on appendices.
    selection=pages[lesson['pdf']-1:min(last-1,lesson['pdf']+8)]
    texts=[]
    for page in selection:
        content=clean(page)
        units=re.split(r'(?<=[。！？!?])',content)
        chunk=''
        for unit in units:
            if len(chunk)+len(unit)>155:
                if len(chunk)>42: texts.append(chunk[:172])
                chunk=''
            if len(unit)>170:
                texts.append(unit[:170])
            else:
                chunk+=unit
        if len(chunk)>42: texts.append(chunk)
    if len(texts)<6: return texts
    labels=lesson['topics']+lesson['keywords']
    # Take one representative span from each part, prioritizing concrete textbook explanations.
    def value(t):
        return sum(1+min(len(term)/5,1) for term in labels if term in t)+min(len(t),125)/120-0.35*bool(re.search(r'图\d|第.{1,3}章',t))
    return [max(group,key=value) for group in np.array_split(texts,5) if len(group)]


def build(directory):
    encoder=Encoder(True)
    entries=[]
    books=json.loads(BOOKS.read_text())
    for b in books:
        if digest(directory/(b['id']+'.pdf'))!=b['sha']:
            raise ValueError('教材校验失败 '+b['id'])
        pages=(directory/(b['id']+'.txt')).read_text().split('\f')
        for i,l in enumerate(b['lessons']):
            title=re.sub(r'^(?:第.{1,4}[节课章]|[\d.]+)\s*','',l['section'])
            prefix=f"{b['subject']} {l['chapter']} {title}"
            summary=prefix+'。'+'、'.join(l['topics'])+'。'+'、'.join(l['keywords'])
            entries.append((l['id'],-1,summary))
            for j,topic in enumerate(l['topics']):
                entries.append((l['id'],j,title+'：'+topic))
            end=b['lessons'][i+1]['pdf'] if i+1<len(b['lessons']) else b['pages']+1
            for t in passages(pages,l,end):
                entries.append((l['id'],-2,title+'。'+str(t)))
    order=sorted(range(len(entries)),key=lambda i:len(entries[i][2]))
    vectors=[None]*len(entries)
    for n in range(0,len(entries),16):
        rows=order[n:n+16]
        for j,v in zip(rows,encoder.encode([entries[i][2] for i in rows])):
            vectors[j]=v.astype('float16')
        if n%512==0:print('索引',n,'/',len(order),flush=True)
    target=INDEX.with_suffix('.tmp')
    with open(target,'wb') as f:
        np.savez_compressed(f,matrix=np.stack(vectors),keys=np.asarray([t[0] for t in entries]),
            roles=np.asarray([t[1] for t in entries],dtype=np.int16),books=digest(BOOKS),model=MODEL_HASH)
    target.replace(INDEX)
    print('文档数',len(entries),'课节数',len(set(t[0] for t in entries)),'段落数',sum(t[1]==-2 for t in entries))


class Search:
    def __init__(self):
        self.encoder=Encoder()
        with np.load(INDEX,allow_pickle=False) as z:
            if str(z['books'])!=digest(BOOKS) or str(z['model'])!=MODEL_HASH: raise ValueError('索引版本不匹配')
            self.keys=z['keys'].tolist()
            self.roles=z['roles']
            self.matrix=normalized(z['matrix'].astype('float32'))
        self.center=self.matrix.mean(0)
        self.matrix=normalized(self.matrix-self.center)
        self.terms=Terms()
        self.starts=np.flatnonzero(self.roles==-1)
        self.ids=[self.keys[i] for i in self.starts]

    def query(self,text):
        text=clean(text[:2500])
        if not text: return []
        embed=self.encoder.encode([text],limit=320)[0]
        sim=self.matrix@normalized(embed-self.center)
        lexical=self.terms.score(text)
        summaries=sim[self.starts]
        detail=np.maximum.reduceat(np.where(self.roles==-2,sim,-1),self.starts)
        detail=np.where(detail<0,summaries,detail)
        ts=np.where(self.roles>=0,sim,-1)
        best=np.maximum.reduceat(ts,self.starts)
        spans=np.diff(np.append(self.starts,len(ts)))
        positions=np.maximum.reduceat(np.where(ts==np.repeat(best,spans),self.roles,-1),self.starts)
        runner_up=np.maximum.reduceat(np.where(self.roles==np.repeat(positions,spans),-1,ts),self.starts)
        return [[k,round(float(s),5),round(float(d),5),round(float(t),5),int(j),round(float(n),3),round(float(m),5)]
                for k,s,d,t,j,n,m in zip(self.ids,summaries,detail,best,positions,lexical,best-runner_up)]


def serve():
    search=Search()
    for raw in sys.stdin:
        try:
            request=json.loads(raw)
            scores=search.query(request['text'])
            print(json.dumps({'rows':scores},separators=(',',':')),flush=True)
        except Exception:
            print('{"error":true}',flush=True)


if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='build':
        build(Path(sys.argv[2]))
    elif sys.argv[1:]==['serve']:
        serve()
    else:
        sys.exit('需要指定 build 目录 或 serve')
