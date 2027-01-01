from neg30 import *
from clean30 import *
import inspect
def update(x):
 m,d=x.mean(1),(x[:,0]-x[:,1])*.5
 f,t,Z=s.stft(np.stack([m,d]).astype('f'),48000,nperseg=1536,noverlap=1344)
 a,b=nd.gaussian_filter(abs(Z)**2,(0,1.05,1.15))
 eps=a.max()*1e-8+1e-20
 past=nd.uniform_filter1d(a,23,axis=1,origin=11,mode='nearest')
 past=np.pad(past,((0,0),(4,0)),mode='edge')[:,:a.shape[1]]
 noise=np.percentile(a,12,axis=1,keepdims=True)
 lateral=nd.gaussian_filter(b,(4,4))/(nd.gaussian_filter(a,(4,4))+eps)
 # suppress more when there is stereo evidence
 amount=np.clip(lateral/.42,0,1)
 prior=(.30*past*amount+.60*b+1.4*noise*amount)/(a+eps)
 g=np.maximum(.065,(1/(1+prior))**.87)
 g=nd.gaussian_filter(g,(1.2,1.05))
 g*=np.clip((f-59)/62,0,1)[:,None]
 out=s.istft(Z[0]*g,48000,nperseg=1536,noverlap=1344)[1][:len(x)]
 f0,conf=pitch(out)
 strength=np.interp(np.arange(len(out)),np.arange(amount.shape[1])*192,(amount[8:144]*a[8:144]**.45).sum(0)/((a[8:144]**.45).sum(0)+1e-12))
 strength=nd.gaussian_filter1d(strength[::48],7)
 strength=np.interp(np.arange(len(out)),np.arange(len(strength))*48,strength)
 u=comb(out,f0,conf)
 return out.astype(float),u,f0,conf,strength
if __name__=='__main__':
 import multiprocessing as mp
 ys=[]
 for n in q.namelist():
  if n.endswith(('-old.wav','-new.wav')):
   sr,x=wav.read(io.BytesIO(q.read(n)))
   ys.append(s.resample_poly(x.astype(float),2,1))
 def fake(x):
  r=np.random.default_rng(len(x))
  def late():
   h=r.normal(size=16100)*np.exp(-np.arange(16100)/3500)
   h[:538]=0;h*=.45/np.linalg.norm(h)
   return s.fftconvolve(h,x)[:len(x)]
  t=np.arange(len(x))
  copy=np.interp(t-805-115*np.sin(2*np.pi*t/48000*.87),t,x,left=0)
  y=x+.45*copy
  wet=np.stack([y+late(),y+late()],axis=1)
  a,u,g,c,d=update(wet)
  return [sn(x,v)for v in [wet.mean(1),a,*[a+k*d*(u-a) for k in [.3,.55,.80,1.0]]]]
 with mp.Pool(3) as pool:
  r=np.array(pool.map(fake,ys));print(np.median(r,0).round(2),(r>r[:,:1]).sum(0),flush=True)
  out=pool.map(update,[read(i) for i in num])
 pickle.dump(out,open('enh30','wb'))
