"""Compact concordance for finding a crop's source lesson. No PDF text is serialized.
This is separate from the neural similarity signal and can be disabled independently.
"""
from pathlib import Path
from collections import Counter
from hashlib import file_digest
import json, re, sys, unicodedata, zlib
import numpy as np

ROOT = Path(__file__).resolve().parent
BOOKS = ROOT.parent/'src/textbooks.json'
DEFAULT = ROOT/'passages.npz'
WIDTH=7
def digest(p):
    with open(p,'rb') as f:
        return file_digest(f,'sha256').hexdigest()

def normalize(s):
    s=unicodedata.normalize('NFKC',s).lower().replace('仅供个人学习使用,未经授权不得另做他用','')
    # Poppler substitutes some italic math fonts with private glyphs, so punctuation is noise.
    return re.sub('[^a-z0-9一-龥]','',s)

def windows(s):
    for i in range(len(s)-WIDTH+1):
        word=s[i:i+WIDTH]
        if sum('0'<=c<='9' for c in word)>3:continue
        key=zlib.crc32(word.encode('utf-8'))
        # Sample deterministically by key, independently of leading text or OCR layout.
        if key%3==0:yield key,i

def build(directory,out=DEFAULT):
    books=json.loads(BOOKS.read_text(encoding='utf-8'))
    data={}
    index=0
    for book in books:
        if digest(directory/(book['id']+'.pdf'))!=book['sha']:raise ValueError('教材校验失败')
        pages=(directory/(book['id']+'.txt')).read_text(encoding='utf-8').split('\f')
        for i,l in enumerate(book['lessons']):
            end=book['lessons'][i+1]['pdf'] if i+1<len(book['lessons']) else book['pages']+1
            # A multi-section chapter review cannot be assigned to its last lesson.
            for page in range(l['pdf'],min(l['pdf']+14,end)):
                raw=pages[page-1]
                if page>l['pdf'] and re.search(r'^(?:小结|复习与提高|复习题|附录|单元复习|词汇表|学科索引|词语表)',normalize(raw)[:80]):break
                owner=(index<<10)+page
                for h,_ in windows(normalize(raw)):
                    old=data.get(h)
                    data[h]=owner if old is None or old==owner else 0
            index+=1
    a=np.asarray([(k,v) for k,v in data.items() if v],dtype='uint32')
    a=a[np.argsort(a[:,0])]
    np.savez_compressed(out,hashes=a[:,0],locations=a[:,1],books=digest(BOOKS),width=WIDTH)
    print(len(a),'unique page features',index,'lessons')

class Concordance:
    def __init__(self,path=DEFAULT):
        with np.load(path,allow_pickle=False) as f:
            if str(f['books'])!=digest(BOOKS) or int(f['width'])!=WIDTH:raise ValueError('索引版本不匹配')
            self.hashes=f['hashes']
            self.locations=f['locations']
    def scan(self,text):
        s=normalize(text)
        if len(s)<12:return {}
        tokens=dict(windows(s))
        if not tokens:return {}
        keys=np.array(list(tokens),dtype='uint32')
        ids=np.searchsorted(self.hashes,keys)
        matches={}
        for i,key in zip(ids,tokens):
            if i>=len(self.hashes) or self.hashes[i]!=key:continue
            page=int(self.locations[i])
            matches.setdefault(page,[]).append(tokens[key])
        out={}
        for page,starts in matches.items():
            # Require several different, spatially distributed clues, not one textbook phrase.
            extent=len({j for start in starts for j in range(start,start+WIDTH)})
            if len(starts)<2 or extent<11:continue
            n=page>>10
            if n in out and out[n][0]>=len(starts):continue
            out[n]=[len(starts),round(extent/len(s),3),page%1024]
        return out
if __name__=='__main__':
    build(Path(sys.argv[1]))
