"""Usage: python replay29.py Bill-Stereo28-3l058btk.zip
Recompute the three mono renders from the 15 supplied stereo WAVs.
Run from an extracted folder. Requires numpy, scipy.
"""
import sys, tempfile, zipfile, io, json, csv
from pathlib import Path
import numpy as np
from scipy import signal as s, ndimage as nd
from scipy.fft import rfft, irfft, next_fast_len
import scipy.io.wavfile as wav

lags=[[1025, 1093, 1937, 2006, 3041, 3109, 4172, 4241, 5112, 5181], [1456, 1525, 2607, 2676, 3828, 3896, 4673, 4742]]
signs=np.array([1.0, 1.0, -1.0, -1.0, 1.0, 1.0, -1.0, -1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0])
def rms(x):return np.sqrt(np.mean(x*x))

def db(x):return 20*np.log10(1e-12+rms(x))

def raw(i):
 v=next(x for x in items if x['id']==i)
 sr,y=wav.read(io.BytesIO(z.read(v['wav'])))
 assert sr==48000 and y.shape==((v['end']-v['start'])*48,2)
 return y

def read(i):return raw(i).astype(float)/32768

def apply(x,h):
 a=x.mean(1)
 b=sum(s.fftconvolve(k,t)[:len(a)] for k,t in zip(h,x.T))
 return a-b

def pred(X,taps=18,init=2):
 n=taps+init-1
 a=np.pad(X,((0,0),(n,0),(0,0)))
 return np.lib.stride_tricks.sliding_window_view(a,taps,axis=1)[:,:X.shape[1]].reshape(X.shape[0],X.shape[1],taps*2)

def estimate(x,H,init=2,w=1536,hop=384):
 d=x.mean(2)
 e=(pred(x,H.shape[1]//2,init)@H)[:,:,0]
 y=s.istft(d-e,48000,nperseg=w,noverlap=w-hop)[1]
 return y

def shape(raw,base):
 # Mid energy, delayed energy and residual lateral energy.
 f,t,z=s.stft(np.stack([base,.5*(raw[:,0]-raw[:,1])]).astype('f'),48000,nperseg=1536,noverlap=1344)
 mag=nd.gaussian_filter(np.abs(z)**2,(0,1.35,1.0))
 v,b=mag
 p=nd.uniform_filter1d(v,18,axis=1,origin=8,mode='nearest')
 p=np.pad(p,[(0,0),(6,0)],mode='edge')[:,:v.shape[1]]
 floor=v.max()*1e-7
 # target conservation in strong direct bins
 a=np.minimum(p/(v+floor),10.)
 r=np.minimum(b/(v+floor),5.)
 strength=np.minimum(.62,(a/(a+2.5))*(.22+.60*r/(r+.32))+.10*r/(r+.65))
 strength*=np.clip((f-100)/310,0,1)[:,None]
 strength=nd.gaussian_filter(strength,(1.8,1.4))
 return s.istft(z[0]*(1-strength),48000,nperseg=1536,noverlap=1344)[1][:len(raw)].astype(float)

def process(x,fw,w):
 m=x.mean(1)
 y=.28*m+.24*fw+.48*w
 b=shape(x,y)
 return [m,y,b]

def run(x,g):
 h,H=[models[t+g]for t in ['fir','wpe']]
 Z=s.stft(x.T.astype('f'),48000,nperseg=1536,noverlap=1152)[2].transpose(1,2,0)
 return process(x,apply(x,h),estimate(Z,H)[:len(x)])

def env(x):
 t=240
 u=s.sosfilt(s.butter(4,[1000,7800],fs=48000,btype='bandpass',output='sos'),x,axis=-1)
 y=np.sqrt((u[:,:u.shape[1]//t*t].reshape(len(x),-1,t)**2).mean(-1))
 return 20*np.log10(y+1.e-6)

def measure(x,yy):
 y=np.stack(yy)
 f,t,z=s.stft(np.vstack((x.T,y)).astype('f'),48000,nperseg=1536,noverlap=1344)
 mag=np.sqrt(np.mean(abs(z[:2])**2,axis=0))
 w=(np.clip((f-200)/350,0,1)*np.clip((9300-f)/1300,0,1)).astype('f')[:,None]
 zz=z*(w/(nd.gaussian_filter(mag,(4,4))+.005*mag.max()+1e-10))
 V=s.istft(zz,48000,nperseg=1536,noverlap=1344)[1][:,:len(x)]
 nfft=next_fast_len(len(x)+6500)
 b=rfft(V/np.linalg.norm(V,axis=1,keepdims=True),nfft)
 res=np.concatenate([irfft(b[j].conj()*b[2:],nfft)[:,np.array(match)[:,None]+np.arange(-65,66)]for j,match in enumerate(lags)],axis=1)
 peak=res[:,:,64:67].mean(2);control=res[:,:,[12,25,38,92,105,118]].mean(2)
 energy=env(y);v=energy[0]
 loud=v>np.percentile(v,65)
 gaps=(v<np.percentile(v,25))&(nd.maximum_filter1d(v,41,origin=20)>np.percentile(v,65))
 delta=energy-v
 return np.stack([(peak*signs).mean(1)*1000,(control*signs).mean(1)*1000,np.mean(abs(peak),1)*1000,np.median(delta[:,loud],1),np.median(delta[:,gaps],1) if gaps.sum() else [np.nan]*len(y),[db(vv-y[0])-db(y[0]) for vv in y]]).T

def white(a):
 f,t,z=s.stft(a.T,48000,nperseg=1536,noverlap=1344)
 mag=np.sqrt(np.mean(abs(z)**2,axis=0))
 w=(np.clip((f-200)/350,0,1)*np.clip((9300-f)/1300,0,1)).astype('f')[:,None]
 zz=z*(w/(nd.gaussian_filter(mag,(4,4))+.005*mag.max()+1e-10))
 return s.istft(zz,48000,nperseg=1536,noverlap=1344)[1][:,:len(a)]

def corr(a):
 l,r=white(a)
 n=next_fast_len(len(a)+12500)
 ll,rr=rfft(l,n),rfft(r,n)
 def cc(x,y):return irfft(x.conj()*y,n)[:12000]
 X=np.stack([cc(x,y) for x,y in [(ll,ll),(rr,rr),(ll+rr,ll+rr),(ll-rr,ll-rr),(ll,rr),(rr,ll)]])
 X[:4]/=X[:4,0:1].copy()
 X[4:]/=np.linalg.norm(l)*np.linalg.norm(r)
 return X


if __name__=='__main__':
 if len(sys.argv)!=2: raise SystemExit(__doc__)
 root=Path(__file__).resolve().parent
 models=np.load(root/'filters.npz',allow_pickle=False)
 out=Path(tempfile.mkdtemp(prefix='Stereo29-',dir=Path.cwd()))
 print('Output', out)
 with zipfile.ZipFile(sys.argv[1]) as z, (out/'measure.csv').open('w',newline='',encoding='utf-8-sig') as file:
  d=json.loads(z.read('stats.json'))
  items=[dict(ep=e,**i) for e,v in d['episodes'].items() for i in v['items']]
  writer=csv.writer(file,delimiter=';')
  writer.writerow(['id','version','lag_abs_x1000','loud_dB','quiet_after_loud_dB','removed_dB','LR_2006','RL_2006'])
  for i in range(51,66):
   x=read(i)
   group='a' if i>56 else 'b'
   y=run(x,group)
   y.append(shape(x,y[0]))
   r=measure(x,y)
   c=corr(x)
   for label,signal,stats in zip(('mid','soft','strong','mask'),y,r):
    if label!='mid':
     pcm=np.clip(np.rint(signal*32768),-32768,32767).astype('<i2')
     wav.write(out/f'{i:03d}-{label}.wav',48000,pcm)
    writer.writerow([i,label,*stats[2:5],stats[5] if label!='mid' else '',*c[4:,2006]])
   print(i,'OK')
