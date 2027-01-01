import numpy as np, scipy.signal as s, scipy.ndimage as nd
from scipy.fft import rfft, irfft
def pitch(x):
 # 30 ms window, 4 ms frame step, spectral comb and continuity
 a=s.resample_poly(x.astype('f'),1,4)
 frames=np.lib.stride_tricks.sliding_window_view(np.pad(a,180),360)[::48]
 m=abs(rfft(frames*np.hanning(360).astype('f'),2048))[:,:802]
 power=(m[:,:530]**2).sum(1)
 b=m**.75
 b/=nd.gaussian_filter1d(b,22,axis=1)+.04*b.max(axis=1,keepdims=True)+1e-8
 hz=np.arange(100,626,2,dtype='f')
 h=np.arange(.5,8.1,.5)
 p=hz[:,None]*h[None,:]
 w=((2*(h%1==0)-1)*np.exp(-p/3350)).astype('f')
 idx=np.minimum(np.rint(p*2048/12000).astype(int),800)
 sc=np.zeros((len(frames),len(hz)),dtype='f')
 for i in range(len(h)):sc+=b[:,idx[:,i]]*w[:,i]
 sc/=np.maximum((w**2).sum(1)**.5,.1)
 sc=nd.gaussian_filter1d(sc,1,axis=0)
 # track continuous F0 with a bounded cost to reset
 tr=np.minimum(4,np.abs(np.log2(hz[:,None]/hz[None,:]))*29)
 v=np.zeros(len(hz),dtype='f');back=[]
 for a in sc:
  cur=v[:,None]-tr
  ix=cur.argmax(0);back.append(ix)
  v=cur.max(0)+a
 j=v.argmax();path=[]
 for ix in back[::-1]:path.append(j);j=ix[j]
 path=np.array(path[::-1]);f0=hz[path];q=sc[np.arange(len(path)),path]
 confidence=np.clip((q-1.03)/1.21,0,1)*np.clip((10*np.log10((power+1e-9)/(power.max()+1e-9))+39)/16,0,1)
 return nd.gaussian_filter1d(f0,1),nd.gaussian_filter1d(confidence,1.3)
def center(x):
 m,d=x.mean(1),(x[:,0]-x[:,1])*.5
 f,t,Z=s.stft(np.stack([m,d]).astype('f'),48000,nperseg=1536,noverlap=1344)
 a,b=nd.gaussian_filter(abs(Z)**2,(0,1.05,1.15))
 eps=a.max()*1e-8+1e-20
 # estimate decay in several bands and distinguish from onsets
 past=nd.uniform_filter1d(a,23,axis=1,origin=11,mode='nearest')
 past=np.pad(past,((0,0),(4,0)),mode='edge')[:,:a.shape[1]]
 noise=np.percentile(a,12,axis=1,keepdims=True)
 # energy above background, account for earlier Mid & lateral components
 prior=(.31*past+.54*b+1.6*noise)/(a+eps)
 g=np.maximum(.065,(1/(1+prior))**1.06)
 g=nd.gaussian_filter(g,(1.2,1.05))
 g*=np.clip((f-59)/62,0,1)[:,None]
 out=s.istft(Z[0]*g,48000,nperseg=1536,noverlap=1344)[1][:len(x)]
 return out
def comb(y,f0,conf):
 # Warp into pitch-synchronous cycles and combine neighbouring cycles
 t=np.arange(len(y))
 f=np.interp(t,np.arange(len(f0))*192,f0)
 phase=np.cumsum(f/48000)
 p=np.arange(0,phase[-1],1/128)
 a=np.interp(p,phase,y)
 v=np.pad(a,512)
 h=np.array([.026,.061,.118,.181,.228,.181,.118,.061,.026])
 b=sum(u*np.roll(v,128*(j-4)) for j,u in enumerate(h))[512:-512]
 b=np.interp(phase,p,b)
 wet=np.interp(t,np.arange(len(conf))*192,conf)
 # maintain high-frequency unvoiced components
 yb=s.sosfiltfilt(s.butter(4,5700,fs=48000,output='sos'),b-y)
 return y+.97*wet*yb
def clean(x):
 a=center(x)
 f,q=pitch(a)
 b=comb(a,f,q)
 return a,b,f,q
def focus(y,f0,q):
 # adapt width to changing pitch, minimise damage to sibilants
 f,t,z=s.stft(y.astype('f'),48000,nperseg=1872,noverlap=1680,nfft=2048)
 g=np.interp(t,np.arange(len(q))*.004,f0)
 conf=np.interp(t,np.arange(len(q))*.004,q)
 conf*=np.clip((g-135)/68,0,1)
 h=np.maximum(1,np.rint(f[:,None]/g))
 dist=abs(f[:,None]-h*g)
 spread=nd.gaussian_filter1d(abs(np.gradient(g)),1.5)
 width=36+f[:,None]*.0055+np.minimum(spread*h*1.1,68)
 mask=.045+.955*np.exp(-.5*(dist/width)**2)
 use=np.minimum(1,conf*1.24)*np.clip((7900-f[:,None])/3700,0,1)
 mask=1-use*(1-mask)
 return s.istft(z*mask,48000,nperseg=1872,noverlap=1680,nfft=2048)[1][:len(y)]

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

if __name__=="__main__":
 import zipfile,io,sys,tempfile
 import scipy.io.wavfile as wav
 from pathlib import Path
 if len(sys.argv)!=2:raise SystemExit("python replay30.py Bill-Stereo28-3l058btk.zip")
 dest=Path(tempfile.mkdtemp(prefix="Voice30-",dir=Path.cwd()))
 print("Output",dest)
 with zipfile.ZipFile(sys.argv[1]) as source:
  for i in range(51,66):
   file=("S02E15" if i<64 else "S02E17")+f"_{i:03d}.wav"
   rate,raw=wav.read(io.BytesIO(source.read(file)))
   if rate!=48000 or raw.ndim!=2 or raw.shape[1]!=2 or raw.dtype!=np.int16:
    raise ValueError(f"Expected 48 kHz stereo PCM16 in {file}")
   x=raw.astype(float)/32768
   a,b,f,q=clean(x)
   u,v,_,_,d=update(x)
   for label,y in zip(["space","voice","max"],[a,u+d*(v-u),focus(b,f,q)]):
    pcm=np.rint(y*32768).clip(-32768,32767).astype("<i2")
    wav.write(dest/f"{i:03d}-{label}.wav",48000,pcm)
   print(f"{i-50}/15  #{i} OK",flush=True)
