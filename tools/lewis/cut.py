"""Cuts the six pieces out of a Gemini picture of the Lewis-style set (3 x 2, white background): each piece kept as the
largest shape in its cell, its floor shadow trimmed, saved as RGBA {name}-{SUFFIX}.png, with a sheet of all six.
  python3 tools/lewis/cut.py tools/lewis/lewis-front.jpg cut    (and lewis-back.jpg back)"""
import sys
from PIL import Image
import numpy as np
from scipy import ndimage
src, suffix = sys.argv[1], sys.argv[2]
im=Image.open(src).convert('RGB'); a=np.asarray(im).astype(float); H,W,_=a.shape
names=[['king','queen','bishop'],['knight','rook','pawn']]
d=255-a.min(2); sat=a.max(2)-a.min(2); fg=(d>38)|(sat>22)
for r in range(2):
  for c in range(3):
    x0,x1=c*W//3,(c+1)*W//3; y0,y1=r*H//2,(r+1)*H//2
    m=ndimage.binary_fill_holes(ndimage.binary_closing(fg[y0:y1,x0:x1],iterations=3))
    lab,n=ndimage.label(m); m=lab==(np.argmax(ndimage.sum(m,lab,range(1,n+1)))+1)
    A=a[y0:y1,x0:x1]; S=sat[y0:y1,x0:x1]; ys,_=np.nonzero(m); top,bot=ys.min(),ys.max()
    band=np.zeros_like(m); band[top+int((bot-top)*0.82):]=True
    m=m&~(band&(S<16)&(A.mean(2)>120)); m=ndimage.binary_opening(m,iterations=2)
    lab,n=ndimage.label(m); m=ndimage.binary_fill_holes(lab==(np.argmax(ndimage.sum(m,lab,range(1,n+1)))+1))
    ys,xs=np.nonzero(m); out=np.dstack([A,ndimage.gaussian_filter(m.astype(float),0.7)*255]).astype(np.uint8)
    out=out[max(ys.min()-6,0):ys.max()+7,max(xs.min()-6,0):xs.max()+7]
    Image.fromarray(out).save(f'{names[r][c]}-{suffix}.png')
ims=[Image.open(f'{n}-{suffix}.png') for n in 'king queen bishop knight rook pawn'.split()]
s=Image.new('RGB',(sum(i.width for i in ims)+70,max(i.height for i in ims)),(60,120,60)); x=0
for i in ims: s.paste(i,(x,0),i); x+=i.width+14
s.save(f'sheet-{suffix}.png')
