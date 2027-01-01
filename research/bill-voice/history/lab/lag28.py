from dep import *
import warnings
warnings.filterwarnings('ignore')
def picked():
 for i in [*range(1,34),*range(51,66),35,42,94]:yield str(i),raw(i)
 for n in ('new-A','new-D','new-E'):yield n,read(q,n+'.wav')
 for i in [6,35,42,16,94,10]:
  x=read(q,f'{i}-new.wav')
  yield 'dry'+str(i),x
  y=shift(x,.41);d=np.pad(y,(408,0))[:len(x)]
  for g in [.25,.5,1,2,4]:yield str(g)+'_'+str(i),x+d*g
def whiten(x):
 f,t,z=s.stft(x.astype('f'),24000,nperseg=768,noverlap=672)
 a=abs(z)
 u=z/(nd.gaussian_filter(a,(4,2))+.003*a.max())
 u*=np.clip((f-500)/500,0,1)[:,None]*np.clip((9400-f)/1300,0,1)[:,None]
 return s.istft(u,24000,nperseg=768,noverlap=672)[1][:len(x)]
def warp(x,w=480,hop=144,det=41):
 # relative alignment from -8 to 42 ms. compare low to high after compressing low.
 y=whiten(x);y/=np.std(y)
 r=2**(det/1200)
 a=np.arange(w)-w//2
 k=a*r+300+w//2
 i=k.astype(int);d=(k-i).astype('f')
 T=np.lib.stride_tricks.sliding_window_view(y,w+1320)[::hop]
 v=T[:,i]*(1-d)+T[:,i+1]*d
 h=np.hanning(w).astype('f');vv=v*h
 res=irfft(rfft(vv,2048).conj()*rfft(T,2048))[:,:1320]
 b=irfft(rfft(h,2048).conj()*rfft(T*T,2048))[:,:1320]
 g=(v*vv).sum(1)[:,None]
 rr=res/np.sqrt((g+5)*(np.abs(b)+5))
 return rr
def job(arg):
 n,x=arg
 y=warp(x)
 return np.stack([y.mean(0),abs(y).mean(0),np.maximum(y-.20,0).mean(0),np.maximum(-y-.2,0).mean(0),(abs(y)**4).mean(0)])
if __name__=='__main__':
 import multiprocessing as mp
 xs=list(picked())
 with mp.Pool(5) as pool:out=pool.map(job,xs)
 np.savez('lag28',n=[n for n,x in xs],out=out)
