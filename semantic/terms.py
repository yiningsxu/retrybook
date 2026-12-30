"""Short Chinese fragments and English word features, grouped by lesson.
The distribution, not the textbook prose, is saved to disk."""
from collections import Counter
from pathlib import Path
import numpy as np
import re, unicodedata, zlib, json, sys, hashlib

ROOT=Path(__file__).resolve().parent
FILE=ROOT/'terms.npz'
BOOKS=ROOT.parent/'src/textbooks.json'
IGNORE=set(('下列 问题 如何 我们 答案 请问 下图 证明 下述 正确 错误 起来 计算 回答 题目 写出 这道 可以 什么 哪个 哪些 一个 说明 根据 因为 为什么 为什 是什 材料 以下 图中 知道 有关 解决 图示 其中 如果 需要 填空 已知 选择 不同 自己 得到 等于 下列 判断 理由 什么 这个 表示 图的 特点 同学 怎样 看图 选项 分析 有什 哪一 你能 认为 他用 使用 未经 授权 学习 个人 仅供 求出 结果 答题 图所 所示 需要 主要 形式 多少 研究 只能 进行 比较 作用 影响 原因 什么 我国 举例 指出 包括 意义 什么 变化 那么 分别 中国 我们 为了 上的 时的 中的 提出 关于 当时 条件 大小 发生 还要 译成 是否 通过 生活 算式 得出 gave does after am you from his their they them into that there been have which with where what this some and for answer choose correct how fill following words sentences blanks student sentence different one would the are why what were write can after had use word your text could right should time when first more each other also has about did will than like most many years she school read why these').split())

def tokenize(text):
    text=unicodedata.normalize('NFKC',text).lower()
    text=re.sub(r'(?<=[一-龥])\s+(?=[一-龥])','',text)
    for seq in re.findall(r'[一-龥]+|[a-z]{3,}|[0-9]{4}(?=年)',text):
        if seq[0].isascii():
            if seq not in IGNORE and len(seq)<=18:yield seq
        else:
            for j in range(len(seq)-1):
                w=seq[j:j+2]
                if w not in IGNORE and not re.search(r'[的了着是叫这那能吗哪和也他你么与都个把在有由它为第就中或如将不去下按该且并从给各已对其请于后种做]',w):yield w

def code(t):return zlib.crc32(t.encode('utf8'))

def build(path):
    books=json.loads(BOOKS.read_text())
    rows=[]
    df=Counter()
    for b in books:
        if hashlib.sha256((path/(b['id']+'.pdf')).read_bytes()).hexdigest()!=b['sha']:
            raise ValueError('来源校验失败')
        pages=(path/(b['id']+'.txt')).read_text().split('\f')
        for i,l in enumerate(b['lessons']):
            last=b['lessons'][i+1]['pdf'] if i+1<len(b['lessons']) else b['pages']+1
            content='\n'.join(pages[l['pdf']-1:min(last-1,l['pdf']+10)])
            c=Counter(map(code,tokenize(content)))
            # Headings, reviewed concepts and section-specific clues count more than passing mentions.
            c.update(list(map(code,tokenize(' '.join([l['section'],*l['topics'],*l['keywords']]))))*4)
            df.update(c.keys())
            rows.append(c)
    a=np.array([(w,j,min(n,127)) for j,c in enumerate(rows) for w,n in c.items() if df[w]<=100],dtype='uint32')
    x=a[a[:,0].argsort()]
    lengths=np.asarray([sum(c.values()) for c in rows])
    np.savez_compressed(FILE,words=x[:,0],docs=x[:,1].astype('uint16'),counts=x[:,2].astype('uint8'),
      lengths=lengths,books=hashlib.sha256(BOOKS.read_bytes()).hexdigest())
    print(len(rows),len(df),len(a))

class Terms:
    def __init__(self):
        with np.load(FILE,allow_pickle=False) as z:
            if str(z['books'])!=hashlib.sha256(BOOKS.read_bytes()).hexdigest():raise ValueError('词索引过期')
            self.words=z['words']
            self.docs=z['docs']
            self.counts=z['counts']
            lengths=z['lengths']
        self.n=len(lengths)
        self.scale=1.1*(.65+.35*lengths/lengths.mean())
    def score(self,text):
        counts=Counter(map(code,tokenize(text)))
        keys=list(counts)
        values=np.zeros(self.n)
        for word,i,j in zip(keys,self.words.searchsorted(keys),self.words.searchsorted(keys,side='right')):
            if i==j:continue
            docs=self.docs[i:j]
            tf=self.counts[i:j].astype(float)
            strength=np.log((self.n+1)/(j-i+.5))/5
            values[docs]+=strength*(tf*2.1)/(tf+self.scale[docs])*(1.25 if counts[word]>1 else 1)
        return values
if __name__=='__main__':build(Path(sys.argv[1]))
