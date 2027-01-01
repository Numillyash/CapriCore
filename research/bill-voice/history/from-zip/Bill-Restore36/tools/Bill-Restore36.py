"""Offline harmonic separation of double tracked speech. Input mono 24 kHz."""
import numpy as np
from scipy import ndimage as nd, signal as s
from scipy.fft import rfft,irfft
RATE=24000
RATIO=2**.25
def clip(x):
 return np.clip(x,0.,1.)
def trajectory(mag,n):
 # Score two approximately parallel harmonic series, suppressing octave jumps.
 hz=2**(np.arange(0,304,1)/120)*139.
 y=mag[:,:int(5800*n/RATE)]
 floor=.009*y.max(1,keepdims=True)+.001*y.max()+1e-10
 log=np.log(y+floor)
 z=log-nd.gaussian_filter1d(log,95*n/RATE,axis=1)
 energy=y**.65
 local=energy/(nd.gaussian_filter1d(energy,105*n/RATE,axis=1)+floor**.65)
 h=np.arange(1,8)
 def comb(r):
  bins=hz[:,None]*h*n/RATE*r
  j=bins.astype(int);d=(bins-j).astype('f')
  w=(np.exp(-.13*(h-1))*np.minimum(1,4150/(hz[:,None]*h*r))).astype('f')
  w/=w.sum(1,keepdims=True)
  grid=z*.7+(local-1)*.52
  score=np.zeros((len(z),len(hz)),dtype='f')
  for l in range(len(h)):
   k=j[:,l];p=d[:,l]
   score+=w[:,l]*(grid[:,k]*(1-p)+grid[:,k+1]*p)
  return score
 top=comb(1)
 bottom=comb(1/RATIO)
 a=nd.gaussian_filter1d(top+.73*bottom+.52*np.minimum(top,bottom),.75,axis=0)
 # L1 transition with bounded reset cost, linear in number of bins.
 b=np.arange(len(hz),dtype='f')*.085
 v=np.zeros(len(hz),dtype='f');hist=np.empty_like(a)
 for i,row in enumerate(a):
  hist[i]=v
  v=np.maximum(np.maximum.accumulate(v+b)-b,np.maximum.accumulate((v-b)[::-1])[::-1]+b)
  v=np.maximum(v,-1.85)+row
  v-=v.max()
 k=int(v.argmax());path=np.empty(len(a),int)
 for i in range(len(a)-1,-1,-1):
  path[i]=k
  k=np.argmax(hist[i]-np.minimum(abs(b-b[k]),1.85))
 tr=np.arange(len(a))
 f=nd.gaussian_filter1d(hz[path],.7)
 u=top[tr,path];d=bottom[tr,path]
 power=np.sqrt((y*y).sum(1))
 strength=clip((20*np.log10((power+1e-10)/(power.max()+1e-10))+38)/17)
 conf=clip((a[tr,path]-.24)/.76)*clip((u+.05)/.48)*clip((d+.24)/.48)*strength
 conf=nd.gaussian_filter1d(conf,1.3)
 return f,conf
def prep(x):
 w=1008;n=1536;hop=120
 f,t,X=s.stft(np.asarray(x,dtype='f'),fs=RATE,nperseg=w,noverlap=w-hop,nfft=n)
 p=abs(X.T)
 high,conf=trajectory(p,n)
 g=high.astype('f')[:,None]
 freq=f.astype('f')[None,:]
 slope=nd.gaussian_filter1d(np.abs(np.gradient(g[:,0])),1.1)[:,None]
 width=21+.003*freq+np.minimum(55,slope*freq/g*.91)
 def series(f0):
  dh=freq-np.maximum(1,np.rint(freq/f0))*f0
  return np.exp(-.5*(dh/width)**2)
 H=series(g)
 L=series(g/RATIO)
 e=nd.gaussian_filter(p,(1.05,1.0))
 # Non-negative spectral model of a pitch-related copy.
 j=np.arange(len(f))*RATIO
 k=np.minimum(j.astype(int),len(f)-2);d=clip(j-k).astype('f')[None,:]
 fade=clip((10500-freq)/1900)*clip((freq-100)/100)
 def up(y):return ((1-d)*y[:,k]+d*y[:,k+1])*fade
 base=e.max()*.001+1e-10
 orig=e
 for step in range(3):
  wet=.51*up(orig)
  q=wet**2/(e**2+base**2)
  orig=e*np.sqrt(clip(1-q))
 related=clip(q)
 return X,H,L,conf[:,None],related,fade,high,w,n,hop
def features(data):
 X,H,L,V,q,fade,h,w,n,hop=data
 p=abs(X.T).copy()
 # context sampled above and below each bin
 def scale(y,r):
  pos=np.arange(y.shape[1])*r
  j=np.minimum(pos.astype(int),y.shape[1]-2);d=clip(pos-j).astype('f')[None,:]
  return y[:,j]*(1-d)+y[:,j+1]*d
 floor=.001*p.max()+1e-10
 a=nd.gaussian_filter(p,(.85,1.1))
 lp=np.log(p+floor);la=np.log(a+floor)
 b=np.log(nd.gaussian_filter(p,(2.3,5.4))+floor)
 def context(arr):return (scale(arr,RATIO)-arr,scale(arr,1/RATIO)-arr)
 out=[H*V,L*V,q,V+0*H,lp-la,la-b,*context(lp),*context(la),*context(b),scale(la,RATIO**2)-la,scale(la,1/RATIO**2)-la]
 out+=[scale(H,RATIO)*V,scale(L,1/RATIO)*V]
 return np.stack(out,2).reshape(-1,len(out)).astype('f')
def extra(data,idx=None):
 X,H,L,V,q,fade,h,w,n,hop=data
 p=abs(X.T)
 # contextual features normalized to local speech levels
 e=.00013*p.max()+1e-10
 a=nd.gaussian_filter(p,(1.35,1.2))
 broad=nd.gaussian_filter(a,(2,6))
 f=np.arange(p.shape[1],dtype='f')*RATE/n
 def scale(u,r):
  pos=np.arange(u.shape[1])*r
  j=np.minimum(pos.astype(int),u.shape[1]-2);d=clip(pos-j).astype('f')[None,:]
  return u[:,j]*(1-d)+u[:,j+1]*d
 spec=features(data)
 lag=nd.uniform_filter1d(broad,79,axis=0)
 sm=np.log(a+e); base=np.log(broad+e)
 roll=np.log(nd.uniform_filter1d(broad,13,axis=0)+e)
 hf=np.linalg.norm(p[:,220:580],axis=1,keepdims=True)
 allp=np.linalg.norm(p,axis=1,keepdims=True)
 low=np.linalg.norm(p[:,:120],axis=1,keepdims=True)
 flat=nd.gaussian_filter(abs(p/(broad+e)-1),(2,6))
 pp=np.quantile(broad,.16,axis=0,keepdims=True)
 # residual phase velocity in radians per hop
 z=X.T
 rot=np.exp((-2j*np.pi*hop/n)*np.arange(len(f))).astype('complex64')
 v=np.angle(z[1:]*np.conj(z[:-1])*rot)
 v=np.pad(v,[(1,0),(0,0)],mode='edge')
 stability=nd.gaussian_filter(abs(v-np.roll(v,1,axis=0)),(1.05,.6))
 sharph=np.log(nd.gaussian_filter(p,(.4,.48))+e)
 A=[V,H,L,np.log((a+e)/(lag+e)),base-np.log(pp+e),sm-roll,flat,stability,np.abs(v),np.log((hf+e)/(low+e)),np.log((allp+e)/(allp.max()+e)),np.log((a+e)/(np.max(a)+e))*.4,f[None,:]/4300,clip((f[None,:]-3350)/1600)]
 for r in (RATIO,1/RATIO):
  A.extend([scale(roll,r)-roll,scale(flat,r),scale(stability,r),scale(sharph,r)-sharph,scale(sm-roll,r)])
 if idx is not None:
  return np.column_stack([spec[idx]]+[np.broadcast_to(z,p.shape).ravel()[idx] for z in A]).astype('f')
 return np.column_stack([spec]+[np.broadcast_to(z,p.shape).ravel()for z in A]).astype('f')
def net36(data,weights):
 mean,scale,w1,b1,w2,b2,w3,b3=weights
 x=extra(data)
 y=[]
 for k in range(0,len(x),12288):
  a=(x[k:k+12288]-mean)/scale
  a=np.maximum(a@w1+b1,0)
  a=np.maximum(a@w2+b2,0)
  y.append(a@w3+b3)
 return np.concatenate(y).reshape(*data[0].T.shape,2)
def filt(x,mask):
 w=1008;n=1536;hop=120
 X=s.stft(x.astype('f'),RATE,nperseg=w,noverlap=w-hop,nfft=n)[2]
 return s.istft(X*mask.T,RATE,nperseg=w,noverlap=w-hop,nfft=n)[1][:len(x)].astype(float)
def finalmask(data,pred):
 X,H,L,V,q,fade,h,w,n,hop=data
 f=np.arange(H.shape[1],dtype='f')[None,:]*RATE/n
 band=clip((f-1650)/2700)
 prior=nd.gaussian_filter1d(nd.maximum_filter1d(V,4,axis=0),2,axis=0)
 un=clip((.84-prior)/.58)
 phase=clip(pred[:,:,0])
 mag=clip(pred[:,:,1])
 a=nd.gaussian_filter(abs(X.T),(1.15,1.15))
 eps=.0003*a.max()+1e-10
 global_noise=np.quantile(a,.2,axis=0,keepdims=True).astype('f')
 smooth=nd.uniform_filter1d(a,77,axis=0)
 noise_amp=np.minimum(smooth,.55*smooth+global_noise)
 ratio=noise_amp/(a+eps)
 keep=1/(1+.95*ratio**2)
 keep=.22+.78*nd.gaussian_filter(keep,(1.4,1.2))
 mix=un*(.23+.72*band)+.04*band+.08*L*prior
 raw=phase+(mag-phase)*clip(mix)
 m=nd.gaussian_filter(raw,(.6,.48))
 m*=keep*(1-.26*prior*H*(1-L))
 m*=clip((f-65)/80)*clip((11300-f)/1400)
 m*=1+.34*un*band
 return m
def remaining(x,y,f0,conf):
 freq,t,z=s.stft(y.astype('f'),RATE,nperseg=1008,noverlap=888,nfft=1536)
 M=s.stft(x.astype('f'),RATE,nperseg=1008,noverlap=888,nfft=1536)[2]
 h=f0[None,:].astype('f')
 width=31+.006*freq[:,None]
 p=h/RATIO
 low=np.exp(-.5*((freq[:,None]-np.maximum(1,np.rint(freq[:,None]/p))*p)/width)**2)
 wet=nd.gaussian_filter1d(conf,1.3)[None,:]
 a=nd.gaussian_filter(abs(z),(.9,.85))
 b=nd.gaussian_filter(abs(M),(.9,.85))
 frac=clip(a/(b+.0001*b.max()+1e-10))
 j=np.arange(len(freq))/RATIO;k=j.astype(int);r=(j-k).astype('f')[:,None]
 pair=a[k]*(1-r)+a[k+1]*r
 protect=1-.93*wet*low
 strength=clip((pair/(a+.001*b.max()+1e-10)-.48)*.8)
 g=clip((.44-frac)/.34)
 m=nd.gaussian_filter(clip(strength*g*protect),(.64,.8))
 return (1-.78*m).T
def restore(x,weights):
 d=prep(x)
 y=filt(x,finalmask(d,net36(d,weights)))
 y=np.rint(y*32768)/32768
 return filt(y,remaining(x,y,d[6],d[3].ravel()))
def process():
 import argparse,io,tempfile,json,zipfile
 from pathlib import Path
 from scipy.io import wavfile
 parser=argparse.ArgumentParser(description='Rebuild lower layer from the original mono Bill-RU-Cuts03.zip')
 parser.add_argument('source',type=Path)
 parser.add_argument('--out',type=Path,default=Path.cwd())
 parser.add_argument('--ids',type=int,nargs='+')
 args=parser.parse_args()
 weights=list(np.load(Path(__file__).with_name('weights36.npz'),allow_pickle=False).values())
 valid=list(range(34,51))+list(range(66,151))
 ids=args.ids or valid
 if not set(ids).issubset(valid):parser.error('Only group B IDs supported')
 dest=Path(tempfile.mkdtemp(prefix='Bill-Restored36-',dir=args.out))
 print('OUTPUT',dest,flush=True)
 (dest/'lower').mkdir()
 with zipfile.ZipFile(args.source) as z:
  lines=[json.loads(line)for line in z.read('manifest.jsonl').decode('utf-8-sig').splitlines() if line.strip()]
  if len(lines)!=150:raise ValueError('Unexpected cut list')
  for j,i in enumerate(ids,1):
   row=lines[i-1]
   sr,samples=wavfile.read(io.BytesIO(z.read(row['audio'])))
   if sr!=24000 or samples.ndim!=1 or samples.dtype!=np.int16:raise ValueError('Expected PCM16 mono, 24 kHz')
   y=restore(samples.astype(float)/32768,weights)
   pcm=np.rint(y*32768)
   if len(y)!=len(samples) or not np.isfinite(pcm).all() or abs(pcm).max()>=32768:
    raise ValueError('Invalid audio')
   wavfile.write(dest/'lower'/f'{i:03d}.wav',sr,pcm.astype('<i2'))
   print(f'[{j}/{len(ids)}] #{i}',flush=True)
 print('DONE',dest)
if __name__=='__main__':process()
