"""On the server (~/triposg): the arch's shape (arch/corner-42.glb, TripoSG from Dave's corner view, seed 42, 50 steps, guidance 7) bent in x and y until
its outline is the front picture's, thinned front to back, and reduced. Units: metres, the opening's middle at x = 0, the ground at y = 0.
  .venv/bin/python arch/fit.py FACES"""
import sys,numpy as np,trimesh,pymeshlab
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree
from skimage import measure
F=int(sys.argv[1]); PX=0.0579/10; X0,Y0=512.0,828.0           # m a picture pixel; the opening's middle and the ground in the picture
m=trimesh.load('arch/corner-42.glb',force='mesh'); m=max(m.split(only_watertight=False),key=lambda a:len(a.faces)); V=np.array(m.vertices)
A=np.asarray(Image.open('arch/arch-front-cut.png'))[:,:,3]>128; ys,xs=np.where(A); lo=np.array([(xs.min()-X0)*PX,0]); hi=np.array([(xs.max()-X0)*PX,(Y0-ys.min())*PX])
a,b=V.min(0),V.max(0); V[:,:2]=(V[:,:2]-a[:2])/(b-a)[:2]*(hi-lo)+lo; V[:,2]=(V[:,2]-(a[2]+b[2])/2)/(b-a)[0]*(hi-lo)[0]
S=100; O=np.array([lo[0]-.3,-.3]); G=(int((hi[1]+.6)*S),int((hi[0]-lo[0]+.6)*S))
def outline(I,f):
    P=[]
    for c in measure.find_contours(ndimage.gaussian_filter(I.astype(float),1.2),.5):
        if len(c)<150: continue
        p=f(c); t=np.roll(p,-3,0)-np.roll(p,3,0); P.append(np.hstack([p,np.stack([t[:,1],-t[:,0]],1)/np.linalg.norm(t,axis=1)[:,None]]))
    return np.vstack(P)
B=outline(np.pad(A,4),lambda c:np.stack([(c[:,1]-4-X0)*PX,(Y0-c[:,0]+4)*PX],1)); K=cKDTree(B[:,:2]+0); K2=cKDTree(np.hstack([B[:,:2],B[:,2:]*.12]))
R=250
def mask():
    I=np.zeros((int(G[0]*R/S),int(G[1]*R/S)),bool); P=np.concatenate([V,V[m.faces].mean(1)]); q=((P[:,:2]-O)*R).astype(int); I[q[:,1],q[:,0]]=1; return ndimage.binary_closing(I,iterations=3)
def score():
    I=mask(); yy,xx=np.mgrid[0:I.shape[0],0:I.shape[1]]; X,Y=xx/R+O[0],yy/R+O[1]; u=(X/PX+X0).round().astype(int),(Y0-Y/PX).round().astype(int); ok=(u[0]>=0)&(u[0]<1024)&(u[1]>=0)&(u[1]<1024); T=np.zeros_like(I); T[ok]=A[u[1][ok],u[0][ok]]; return (I&T).sum()/(I|T).sum()
print('at first',score())
# the hood mould's own points: where it ends on each side, and its peak (shape by eye from its picture; 0.7 of a pixel)
k=1024/700; pic=[(195,350),(505,350),(350,172),(222,290),(478,290)]; mm=[(206,378),(537,378),(373,185),(235,313),(509,313)]
g=lambda p:np.array([((p[0]-380)/360-a[0])/(b-a)[0]*(hi-lo)[0]+lo[0],((380-p[1])/360-a[1])/(b-a)[1]*(hi-lo)[1]+lo[1]])
L=np.array([g(p) for p in mm]); T=np.array([((p[0]*k-X0)*PX,(Y0-p[1]*k)*PX) for p in pic]); print('hood off by',(T-L).round(3).tolist())
for sig in [.6,.4,.3,.2,.2,.14,.14,.1,.1,.08,.08,.06,.06]:
    C=outline(mask(),lambda c:np.stack([c[:,1]/R+O[0],c[:,0]/R+O[1]],1)); d,i=K2.query(np.hstack([C[:,:2],-C[:,2:]*.12])); d2,i2=K2.query(np.hstack([C[:,:2],C[:,2:]*.12]))
    if np.median(d2)<np.median(d): d,i=d2,i2
    ok=d<max(.05,1.2*sig); D=np.zeros((*G,2)); W=np.zeros(G); q=((C[ok,:2]-O)*S).astype(int); dd=B[i[ok],:2]-C[ok,:2]
    np.add.at(D,(q[:,1],q[:,0]),dd); np.add.at(W,(q[:,1],q[:,0]),1)
    if sig>=.14:
        q=((L-O)*S).astype(int); np.add.at(D,(q[:,1],q[:,0]),(T-L)*60); np.add.at(W,(q[:,1],q[:,0]),60)
    s=sig*S; w=ndimage.gaussian_filter(W,s); D=np.stack([ndimage.gaussian_filter(D[:,:,j],s)/(w+2e-4) for j in (0,1)],2)
    mv=lambda P:P+np.stack([ndimage.map_coordinates(D[:,:,j],[(P[:,1]-O[1])*S,(P[:,0]-O[0])*S],order=1,mode='nearest') for j in (0,1)],1)*.9
    V[:,:2]=mv(V[:,:2]); L=mv(L)
print('now',score(),'hood off by',(T-L).round(3).tolist()); V[:,2]*=.74; V[:,1]-=.03; print(V.min(0),V.max(0))
trimesh.Trimesh(V,m.faces,process=False).export('arch/fit.ply'); ms=pymeshlab.MeshSet(); ms.load_new_mesh('arch/fit.ply')
ms.meshing_decimation_quadric_edge_collapse(targetfacenum=F,preservenormal=True,preservetopology=False,qualitythr=.4,optimalplacement=True); ms.meshing_remove_unreferenced_vertices()
ms.save_current_mesh('arch/arch.ply',binary=True); q=trimesh.load('arch/arch.ply'); print(len(q.vertices),len(q.faces),q.volume); np.savez('arch/arch.npz',v=np.asarray(q.vertices,'f4'),f=np.asarray(q.faces,'i4'))
