"""Recompute the core acoustic tests from the original Cuts03 ZIP. No training or network."""
import numpy as np,parselmouth as pm,soundfile as sf,scipy.ndimage as nd,scipy.signal as s
import sys,io,csv,json,zipfile
from pathlib import Path
from scipy.fft import rfft,irfft
def xcorr(args):
 n,i,x=args

 X=np.lib.stride_tricks.sliding_window_view(x,1536)[::192]
 f0=560*2**(np.arange(1450)/400)
 idx=f0*4096/24000;j=idx.astype(int);d=(idx-j).astype('f')
 S=abs(rfft(np.float32(X*np.hanning(1536)),4096))
 A=S[:,j]*(1-d)+S[:,j+1]*d
 A=np.log1p(A/(np.max(A)*.005+1e-8))
 A=A-nd.gaussian_filter1d(A,19,axis=1)
 A-=A.mean(0)
 # autocorrelation with zero pad for +-1600c
 b=rfft(A,n=2048,axis=1)
 from scipy.fft import fft,ifft
 B=fft(b,n=len(X)+25,axis=0)
 R=irfft(ifft(abs(B)**2,axis=0)[:21],axis=1)
 out=R[:,np.arange(-510,511)]/max(R[0,0],1e-12)
 return n,i,out

def long(args):
 n,i,x=args

 X=np.lib.stride_tricks.sliding_window_view(x,2304)[::384]
 f0=1200*2**(np.arange(1090)/400)
 idx=f0*4096/24000;j=idx.astype(int);d=(idx-j).astype('f')
 S=abs(rfft(np.float32(X*np.hanning(2304)),4096))
 A=S[:,j]*(1-d)+S[:,j+1]*d
 A=np.log1p(A/(np.max(A)*.0015+1e-8))
 A=A-nd.gaussian_filter1d(A,8,axis=1)
 A-=A.mean(0)
 # autocorrelation with zero pad for +-1600c
 b=rfft(A,n=2048,axis=1)
 from scipy.fft import fft,ifft
 B=fft(b,n=len(X)+25,axis=0)
 R=irfft(ifft(abs(B)**2,axis=0)[:21],axis=1)
 out=R[:,np.arange(-510,511)]/max(R[0,0],1e-12)
 return n,i,out

def high(args):
 n,i,x=args

 X=np.lib.stride_tricks.sliding_window_view(x,1536)[::192]
 f0=1800*2**(np.arange(860)/400)
 idx=f0*4096/24000;j=idx.astype(int);d=(idx-j).astype('f')
 S=abs(rfft(np.float32(X*np.hanning(1536)),4096))
 A=S[:,j]*(1-d)+S[:,j+1]*d
 A=np.log1p(A/(np.max(A)*.0015+1e-8))
 A=A-nd.gaussian_filter1d(A,19,axis=1)
 A-=A.mean(0)
 # autocorrelation with zero pad for +-1600c
 b=rfft(A,n=2048,axis=1)
 from scipy.fft import fft,ifft
 B=fft(b,n=len(X)+25,axis=0)
 R=irfft(ifft(abs(B)**2,axis=0)[:21],axis=1)
 out=R[:,np.arange(-510,511)]/max(R[0,0],1e-12)
 return n,i,out

def metric(x):
 sr=24000; u=pm.Sound(x,sr)
 p=u.to_pitch(time_step=.01,pitch_floor=85,pitch_ceiling=560);v=p.selected_array['frequency'];t=p.xs()
 q=u.to_pitch_cc(time_step=.01,pitch_floor=85,pitch_ceiling=560)
 vv=q.selected_array['frequency'];v2=vv[np.argmin(abs(q.xs()[:,None]-t),axis=0)]
 valid=(v>0)&(v2>0)&(abs(v-v2)<.06*v)
 h=u.to_harmonicity_cc(time_step=.01,minimum_pitch=85);hh=h.values.flatten()
 w=960;yy=np.lib.stride_tricks.sliding_window_view(x,w)[::240]
 db=10*np.log10(1e-12+np.mean(yy*yy,axis=1));gate=db>db.max()-25
 spec=abs(rfft(np.float32(yy[gate]*np.hanning(w)),axis=1))**2;f=np.arange(spec.shape[1])*25
 sp=spec.mean(0)
 def band(l,r):return sp[(f>=l)&(f<r)].sum()
 def ratio(x,y):return 10*np.log10((1e-12+x)/(1e-12+y))
 def pct(y,p):return float(np.percentile(y,p)) if len(y) else None
 msk=np.diff(np.r_[False,~gate,False].astype(int))
 gaps=[(i,j) for i,j in zip(np.where(msk==1)[0],np.where(msk==-1)[0]) if i>0 and j<len(gate) and j-i>=12]
 # smoothed envelope, not formants
 peaks=[]
 for l,r in [(250,950),(950,2200),(2200,4000)]:
  e=nd.gaussian_filter1d(10*np.log10(sp+1e-9),4)
  ids=s.find_peaks(e,prominence=1)[0];ids=ids[(f[ids]>=l)&(f[ids]<r)]
  peaks.append(int(f[ids[e[ids].argmax()]]) if len(ids) else None)
 return [len(x)/sr,*[pct(v[valid],k) for k in (10,50,90)],valid.mean()*100,pct(hh[hh>-100],50),ratio(x.max()**2 if x.max()>-x.min() else x.min()**2,np.mean(x*x)),pct(db[gate],95)-pct(db[gate],5),ratio(band(3000,8000),band(300,3000)),ratio(band(70,250),band(250,3000)),len(gaps),sum(j-i for i,j in gaps)*.01,*peaks,int((abs(x)>=.9999).sum())],sp,[t.tolist(),np.where(valid,v,0).tolist()]

def check(x):
 # stricter test: six peaks, all at first and second partials
 w=2304;n=8192
 u=np.lib.stride_tricks.sliding_window_view(x,w)[::480]
 S=abs(rfft(np.float32(u*np.hanning(w)),n,axis=1))[:,:1400]
 L=20*np.log10(1e-8+S)
 ok=(nd.maximum_filter1d(L,7,axis=1)==L)&(L>L.max(1,keepdims=True)-22)&(L>L.max()-40)
 ok=nd.maximum_filter1d(ok,3,axis=1)
 fs=np.arange(235,510,1)
 def peaks(off):
  q=np.round(fs[:,None]*2**(off/12)*np.arange(1,3)*n/24000).astype(int)
  return ok[:,q].all(axis=-1)
 a=peaks(0); b=peaks(.75); c=peaks(3.0);d=peaks(3.75)
 return [len(a),*[(v.any(1)).sum() for v in [a&c,a&c&d,a&b&d,a&peaks(2.5)&peaks(3.25),a&peaks(3.5)&peaks(4.25)]]]


def contrast(R):
 return R[0,610]-.5*(R[0,590]+R[0,630])
if __name__=='__main__':
 import tempfile
 out=Path(tempfile.mkdtemp(prefix='Acoustics23-',dir=Path.cwd()))
 print('Output',out,flush=True)
 with zipfile.ZipFile(sys.argv[1]) as z,open(out/'audit.csv','w',encoding='utf-8-sig',newline='') as f:
  w=csv.writer(f,delimiter=';')
  w.writerow('id episode C300 C300high R78 seconds p10 median p90 agreement HNR crest dynamic high_mid low_mid quiet_count quiet_s peak1 peak2 peak3 fullscale windows pairs triples mirror lower upper'.split())
  for i,t in enumerate(z.read('manifest.jsonl').decode().splitlines(),1):
   row=json.loads(t);x,sr=sf.read(io.BytesIO(z.read(row['audio'])))
   if sr!=24000 or x.ndim!=1: raise ValueError(row['audio'])
   args=(0,i,x)
   w.writerow([i,row['episode'],contrast(xcorr(args)[2]),contrast(high(args)[2]),long(args)[2][0,536],*metric(x)[0],*check(x)])
   if i%5==0:print(i,'clips done',flush=True)
