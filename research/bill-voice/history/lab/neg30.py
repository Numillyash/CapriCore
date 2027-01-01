from run30 import *
from proto import q
def sn(x,v):
 target=np.dot(x,v)/np.dot(x,x)*x
 return 20*np.log10(np.linalg.norm(target)/np.linalg.norm(v-target))
def test(x):
 r=np.random.default_rng(len(x))
 def late():
  h=r.normal(size=16100)*np.exp(-np.arange(16100)/3500)
  h[:538]=0;h*=.45/np.linalg.norm(h)
  return s.fftconvolve(h,x)[:len(x)]
 t=np.arange(len(x))
 copy=np.interp(t-805-115*np.sin(2*np.pi*t/48000*.87),t,x,left=0)
 y=x+.45*copy
 wet=np.stack([y+late(),y+late()],axis=1)
 inp=[np.stack([x,x],axis=1),wet]
 out=[]
 for X in inp:
  a,b,f,c=clean(X)
  v=focus(b,f,c);out.append([sn(x,z)for z in [X.mean(1),a,b,v]])
 return out
if __name__=='__main__':
 import multiprocessing as mp
 xs=[]
 for n in q.namelist():
  if n.endswith(('-old.wav','-new.wav')):
   sr,x=wav.read(io.BytesIO(q.read(n)))
   xs.append(s.resample_poly(x.astype(float),2,1))
 with mp.Pool(3) as pool:r=np.array(pool.map(test,xs))
 np.save('neg30',r)
 print(np.median(r,axis=0).round(2));print((r[:,1,:]>r[:,1,:1]).sum(0))
