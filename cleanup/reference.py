"""Optional same-edition registration. Use only a page retrieved from the image's OCR.
Never fill the user's crop with text, colours or pixels copied from the reference.
"""
from pathlib import Path
import base64,hashlib,json,os,subprocess,sys,zipfile,shutil
from functools import lru_cache
from io import BytesIO
import cv2
import numpy as np
from PIL import Image,ImageOps
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'semantic'))
from passages import Concordance
cv2.setNumThreads(2)
ARCHIVES=Path(os.environ.get('SHITI_BOOKS_DIR') or ROOT/'教材')
BOOKS=json.loads((ROOT/'src/textbooks.json').read_text())
LOOKUP=[b for b in BOOKS for l in b['lessons']]

@lru_cache(maxsize=1)
def concordance():
    return Concordance()

def lookup(text):
    hits=concordance().scan(text[:2500])
    order=sorted(hits.items(),key=lambda p:(p[1][0],p[1][1]),reverse=True)
    if not order:return None
    index,(count,fraction,page)=order[0]
    if count<2 or fraction<.13 or len(order)>1 and count<=order[1][1][0]:return None
    book=LOOKUP[index]
    return (book['id'],page) if 1<=page<=book['pages'] else None

@lru_cache(maxsize=2)
def render(key,page):
    book=next(x for x in BOOKS if x['id']==key)
    archive=next(ARCHIVES.glob('初中'+key[:2]+'_*.zip'))
    with zipfile.ZipFile(archive) as z:
        f=next(item for item in z.infolist() if Path(item.filename).name==book['filename'])
        if f.file_size>115*1024*1024:raise ValueError()
        data=z.read(f)
    if hashlib.sha256(data).hexdigest()!=book['sha']:raise ValueError('书目版本不一致')
    exe=shutil.which('pdftoppm')
    if not exe:raise ValueError()
    out=subprocess.run([exe,'-singlefile','-scale-to','2030','-gray','-f',str(page),'-'],input=data,
                       capture_output=True,check=True,timeout=7)
    page_img=cv2.imdecode(np.frombuffer(out.stdout,np.uint8),cv2.IMREAD_GRAYSCALE)
    if page_img is None:raise ValueError('无法读取PDF')
    return page_img

def correspond(image,original):
    h,w=image.shape
    if min(h,w)<60:return None
    # Geometry is determined solely from visual correspondences, not book metadata.
    sift=cv2.SIFT_create(nfeatures=4200,contrastThreshold=.035)
    kp,d=sift.detectAndCompute(image,None)
    ref,rd=sift.detectAndCompute(original,None)
    if d is None or rd is None or min(len(d),len(rd))<24:return None
    pairs=cv2.BFMatcher().knnMatch(d,rd,k=2)
    keep=[m for m,n in pairs if m.distance<n.distance*.72]
    if len(keep)<20:return None
    src=np.array([kp[m.queryIdx].pt for m in keep],dtype=np.float32)
    dst=np.array([ref[m.trainIdx].pt for m in keep],dtype=np.float32)
    matrix,mask=cv2.estimateAffinePartial2D(src,dst,ransacReprojThreshold=1.9,maxIters=2000,confidence=.995)
    if matrix is None or mask is None:return None
    good=mask.ravel()!=0
    if good.sum()<18 or good.mean()<.38 or np.ptp(src[good,0])<w*.32 or np.ptp(src[good,1])<12:return None
    scale=float(np.linalg.norm(matrix[0,:2]))
    if not .33<scale<4.5 or matrix[0,0]/scale<.86:return None
    err=np.linalg.norm(src[good]@matrix[:,:2].T+matrix[:,2]-dst[good],axis=1)
    if np.median(err)>.85:return None
    refimg=cv2.warpAffine(original,matrix,(w,h),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP,borderValue=255)
    return refimg

def restore(image,text,rect=None):
    hit=lookup(text)
    if not hit:return None
    actual=cv2.cvtColor(image,cv2.COLOR_RGB2GRAY)
    match=correspond(actual,render(*hit))
    if match is None:return None
    h,w=actual.shape
    paper=cv2.morphologyEx(actual,cv2.MORPH_CLOSE,np.ones((21,21),np.uint8))
    gray=cv2.divide(actual,np.maximum(paper,1),scale=255)
    # Require strong agreement of dark printed strokes across the registered image.
    observed=gray<145
    reference=match<168
    k3=np.ones((3,3),np.uint8)
    support=cv2.dilate(reference.astype('uint8'),k3)>0
    if observed.sum()<400 or (observed&support).sum()<.61*observed.sum():return None
    # Disqualify large, highly coloured / photographic surfaces.
    if (reference.mean()>.26 or observed.mean()>.26):return None
    # Preserve printed glyphs, taking particular care at intersections.
    contrast=match.astype('int16')-gray.astype('int16')
    seed=(contrast>88)&(gray<148)&~support
    labels,ids,stats,_=cv2.connectedComponentsWithStats(seed.astype('uint8'))
    valid=(stats[:,4]>=22)&(stats[:,2:].max(axis=1)>6)
    valid[0]=False
    mask=cv2.dilate(valid[ids].astype('uint8'),np.ones((5,5),np.uint8))>0
    mask&=(match>=195)&(contrast>12)&~reference
    if rect:
        x,y,rw,rh=[rect[k] for k in ('x','y','w','h')]
        window=np.zeros_like(mask)
        window[round(y*h):round((y+rh)*h),round(x*w):round((x+rw)*w)]=True
        mask&=window
    if mask.sum()>.09*w*h:return None
    out=image.copy()
    # Inpaint only the paper, never reveal pixels from a document the user did not submit.
    if mask.any():
        background=((gray>=232)&~mask).astype(np.float32)
        norm=cv2.boxFilter(background,-1,(29,29))
        tone=cv2.boxFilter(image.astype(np.float32)*background[:,:,None],-1,(29,29))
        tone/=np.maximum(norm[:,:,None],.001)
        tone[norm<.025]=np.median(image[background>0],axis=0)
        out[mask]=np.clip(np.rint(tone[mask]),0,255).astype('uint8')
    return out,hit

def main():
    text=json.loads(sys.stdin.buffer.readline(65536))
    rect=json.loads(sys.argv[1])
    with Image.open(BytesIO(sys.stdin.buffer.read()),formats=('JPEG','PNG')) as pic:
        if min(pic.size)<20 or max(pic.size)>4000 or pic.width*pic.height>5_000_000:return None
        image=np.array(ImageOps.exif_transpose(pic).convert('RGB'))
    result=restore(image,text,rect)
    if result is None:return None
    cleaned,(key,page)=result
    count=int(np.any(cleaned!=image,axis=2).sum())
    ok,data=cv2.imencode('.png',cleaned[:,:,::-1])
    if not ok:return None
    book=next(x for x in BOOKS if x['id']==key)
    return {'image':'data:image/png;base64,'+base64.b64encode(data).decode(),'engine':'教材对照 · '+book['subject']+book['grade']+book['volume']+' PDF 第 '+str(page)+' 页',
            'changed':count>0,'removedPixels':count,'warnings':['已通过文字和版面对齐核验。请检查黑笔残留、重叠笔画及图形标注。']}

if __name__=='__main__':
    try:print(json.dumps(main()))
    except Exception:print('null')
