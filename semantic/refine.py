"""Optional second pass for the existing local retriever; no network access."""
from pathlib import Path
import os, json, sys, re, math
import numpy as np
import onnxruntime as ort

ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT))
import engine
from passages import Concordance, normalize
from engine import digest, BOOKS, clean

RERANK=ROOT/'models/rerank.onnx'
TOKENIZER=ROOT/'models/rerank-tokenizer.json'
WEIGHTS='2059d8ef0b6e935b4845e11b38c9af9e9e2e7b91f69fc99efe03254e0a7da8d3'
VOCAB='48564c5c7d3fa64d85d95e65414a542385f88b0f128fd8d4163fd7a57f2be05c'

class CrossEncoder:
    def __init__(self):
        if digest(RERANK)!=WEIGHTS or digest(TOKENIZER)!=VOCAB:
            raise ValueError('重排模型文件校验失败')
        try:
            from tokenizers import Tokenizer
        except ModuleNotFoundError:
            # The 1.2 formula environment already contains this extension. CPU & ABI must match.
            py=f'python{sys.version_info.major}.{sys.version_info.minor}'
            deps=ROOT.parent/'formula'/'.venv'/('Lib' if os.name=='nt' else 'lib/'+py)/'site-packages'
            if not deps.is_dir():raise
            sys.path.append(str(deps))
            from tokenizers import Tokenizer
        self.tokenizer=Tokenizer.from_file(str(TOKENIZER))
        self.tokenizer.enable_padding(pad_id=self.tokenizer.token_to_id('<pad>'),pad_token='<pad>')
        self.tokenizer.enable_truncation(max_length=192)
        options=ort.SessionOptions()
        options.intra_op_num_threads=4
        options.inter_op_num_threads=1
        options.add_session_config_entry('session.intra_op.allow_spinning','0')
        self.model=ort.InferenceSession(str(RERANK),sess_options=options,providers=['CPUExecutionProvider'])
    def scores(self,text,passages):
        def batch(lines):
            tokens=self.tokenizer.encode_batch([(text,line) for line in lines])
            x=np.array([e.ids for e in tokens],np.int64)
            mask=np.array([e.attention_mask for e in tokens],np.int64)
            return self.model.run(None,{'input_ids':x,'attention_mask':mask})[0].ravel().tolist()
        values=np.empty(len(passages))
        for start in range(0,len(passages),10):
            values[start:start+10]=batch(passages[start:start+10])
        return np.round(values,4).tolist()


class RefinedSearch:
    def __init__(self, prior=None, passage_file=None):
        self.prior=prior if prior is not None else engine.Search()
        self.labels=[]
        self.docs=[]
        for b in json.loads(BOOKS.read_text(encoding='utf-8')):
            for l in b['lessons']:
                section=re.sub(r'^(?:第.{1,4}[节课章]|[\d.]+)\s*','',l['section'])
                title=b['subject']+' '+section
                chapter=re.sub(r'^(?:第.{1,5}(?:单元|章|课)|[\d.]+)\s*','',l['chapter'])
                details='、'.join([*l['topics'],*l['keywords']])
                fields=[t for t in [section,chapter,*l['topics'],*l['keywords']] if len(normalize(t))>=3]
                self.labels.append((title,[normalize(t) for t in fields],l['topics']))
                self.docs.append(title+'。'+chapter+'。'+details)
        if len(self.labels)!=len(self.prior.ids):raise ValueError('索引与教材不一致')
        self.concordance=None
        self.reranker=None
        if os.environ.get('SHITI_CONCORDANCE')!='off':
            try:
                self.concordance=Concordance(passage_file) if passage_file is not None else Concordance()
            except (ValueError, OSError,KeyError):
                print('原题定位未启用',file=sys.stderr)
        if os.environ.get('SHITI_RERANK')!='off':
            try:
                self.reranker=CrossEncoder()
            except Exception:
                print('语义重排未启用',file=sys.stderr)

    def query(self,text):
        rows=self.prior.query(text)
        if not rows:return []
        key=normalize(text[:2500])
        if len(key)<4:return rows
        locations=self.concordance.scan(text[:2500]) if self.concordance else {}
        for i,m in locations.items():rows[i].append({'source':m})
        if not self.reranker:return rows
        # Cover several independent retrieval modes. Topic and page clues may rescue a weak dense rank.
        def shortlist(i):
            _,s,d,t,_,lexical,*_=rows[i]
            literal=max((len(k) for k in self.labels[i][1] if k in key),default=0)
            return (.30*s+.45*d+.25*t+.15*math.log1p(lexical)
                    +min(.14,.023*literal)+min(.65,.09*locations.get(i,[0])[0]))
        scores=[shortlist(i) for i in range(len(rows))]
        selected=sorted(range(len(rows)),key=lambda i:-scores[i])[:12]
        if scores[selected[0]]<.20:return rows
        prompt=clean(text[:800])
        try:
            logits=self.reranker.scores(prompt,[self.docs[i] for i in selected])
            order=sorted(range(len(selected)),key=lambda j:-(scores[selected[j]]+.035*logits[j]))
            candidates=list(dict.fromkeys(selected[:3]+[selected[j] for j in order[:4]]))[:6]
            descriptors=[]
            for i in candidates:
                title,_,topics=self.labels[i]
                if len(topics)>1:
                    descriptors.extend(title+'。'+t for t in topics)
            concept=iter(self.reranker.scores(prompt,descriptors))
            for i,logit in zip(selected,logits):
                if len(rows[i])==7:rows[i].append({})
                rows[i][7]['cross']=logit
            for i in candidates:
                topics=self.labels[i][2]
                if len(topics)>1:rows[i][7]['tags']=[next(concept) for _ in topics]
        except Exception:
            # Cross-encoder errors must leave the original ranking and OCR functional.
            for i in selected:
                if len(rows[i])>7:
                    rows[i][7].pop('cross',None)
                    rows[i][7].pop('tags',None)
        return rows

def serve():
    search=RefinedSearch()
    for line in sys.stdin:
        try:
            rows=search.query(json.loads(line)['text'])
            print(json.dumps({'rows':rows},allow_nan=False,separators=(',',':')),flush=True)
        except Exception:
            print('{"error":true}',flush=True)

if __name__=='__main__':serve()
