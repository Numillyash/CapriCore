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
def predict(data,weights):
 x=features(data)
 w,b,v,c=weights
 y=np.maximum(x@w+b,0)@v+c
 return clip(y.reshape(data[0].T.shape))
def inverse(x,data,mask):
 X,H,L,V,q,fade,h,w,n,hop=data
 low=s.istft(X*mask.T,RATE,nperseg=w,noverlap=w-hop,nfft=n)[1][:len(x)]
 return x-low,low
def separate(x,weights):
 data=prep(x)
 X,H,L,V,q,fade,h,w,n,hop=data
 base=predict(data,weights)
 # weakly periodic frames remain predominantly in the upper mix
 mask=nd.gaussian_filter(base,(.8,.65))*fade*(.32+.68*V)
 upper,lower=inverse(x,data,mask)
 return upper,lower,h,V.ravel()

def process():
 import argparse,io,tempfile,json,zipfile
 from pathlib import Path
 from scipy.io import wavfile
 parser=argparse.ArgumentParser(description='Rebuild both layers from the original mono Bill-RU-Cuts03.zip')
 parser.add_argument('source',type=Path)
 parser.add_argument('--out',type=Path,default=Path.cwd())
 parser.add_argument('--ids',type=int,nargs='+')
 args=parser.parse_args()
 weights=list(np.load(Path(__file__).with_name('weights35.npz'),allow_pickle=False).values())
 valid=list(range(34,51))+list(range(66,151))
 ids=args.ids or valid
 if not set(ids).issubset(valid):parser.error('Only group B IDs supported')
 dest=Path(tempfile.mkdtemp(prefix='Bill-Rebuilt35-',dir=args.out))
 print('OUTPUT',dest,flush=True)
 for k in ('upper','lower'):(dest/k).mkdir()
 with zipfile.ZipFile(args.source) as z:
  lines=[json.loads(line)for line in z.read('manifest.jsonl').decode('utf-8-sig').splitlines() if line.strip()]
  if len(lines)!=150:raise ValueError('Unexpected cut list')
  for j,i in enumerate(ids,1):
   row=lines[i-1]
   sr,samples=wavfile.read(io.BytesIO(z.read(row['audio'])))
   if sr!=24000 or samples.ndim!=1 or samples.dtype!=np.int16:raise ValueError('Expected PCM16 mono, 24 kHz')
   top,low,f,v=separate(samples.astype(float)/32768,weights)
   lo=np.rint(low*32768);hi=samples.astype(float)-lo
   for k,x in [('upper',hi),('lower',lo)]:
    if not np.all(np.isfinite(x)) or np.max(np.abs(x))>=32768:raise ValueError('Invalid peak')
    wavfile.write(dest/k/f'{i:03d}.wav',sr,x.astype('<i2'))
   print(f'[{j}/{len(ids)}] #{i}',flush=True)
 print('DONE',dest)
if __name__=='__main__':process()
