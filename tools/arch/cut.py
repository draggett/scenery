import sys,numpy as np
from PIL import Image
from scipy import ndimage
P=sys.argv[1]
for n in ['arch-front','archi-side','arch-corner']:
    a=np.asarray(Image.open(f'{P}/{n}.jpeg').convert('RGB')).astype(float)
    d=255-a.min(2); m=d>26; l,k=ndimage.label(m); m=l==np.bincount(l.ravel())[1:].argmax()+1
    h=ndimage.binary_closing(m,iterations=2); f=ndimage.binary_fill_holes(h); lab,c=ndimage.label(f&~h); s=np.bincount(lab.ravel())
    for i in range(1,c+1):
        if s[i]<3000: h|=lab==i
    ys,xs=np.where(h); print(n,xs.min(),xs.max(),ys.min(),ys.max(),h.mean())
    al=ndimage.gaussian_filter(h.astype(float),.7); Image.fromarray(np.dstack([a,al*255]).astype('uint8')).save(n+'-cut.png')
