from scout import *
import multiprocessing as mp
from scipy.fft import next_fast_len
def echos(z):
 n,i,x=z
 x=(x/(np.std(x)+1e-10)).astype('f')
 N=len(x)
 T=768
 f,t,Z=s.stft(x,24000,nperseg=T,noverlap=T-96,nfft=T)
 E=abs(Z)
 weight=(np.clip((f-200)/350,0,1)*np.clip((9300-f)/1300,0,1)).astype('f')[:,None]
 X=Z/(nd.gaussian_filter(E,(4,4))+.005*E.max())*weight
 y=s.istft(X,24000,nperseg=T,noverlap=T-96)[1][:N]
 p=abs(rfft(y,next_fast_len(N+12500)))**2
 corr=irfft(p,n=next_fast_len(N+12500))[:12000]
 # local correlation
 Y=np.lib.stride_tricks.sliding_window_view(y,3840)[::384]*np.hanning(3840).astype('f')
 C=irfft(abs(rfft(Y))**2)[:,:1540];C/=C[:,:1]+.01*np.median(C[:,0])
 # spectral flux, cross-channel time-lag average
 tr=np.log(1+E/(E.max()*.003));tr=tr[(f>550)&(f<7000)]
 v=tr-nd.gaussian_filter1d(tr,2,axis=0);v-=v.mean(1,keepdims=True)
 u=tr-nd.gaussian_filter1d(tr,14,axis=1);u-=u.mean(1,keepdims=True)
 def autoc(v):
  a=irfft((abs(rfft(v,next_fast_len(2*len(t)),axis=1))**2).sum(0),n=next_fast_len(2*len(t)))[:131]
  return a/a[0]
 spk=(E[(f>600)&(f<3900)]**2).sum(0)
 return corr/corr[0],C,autoc(v),autoc(u),spk[20::4][:len(C)]
if __name__=='__main__':
 with mp.Pool(5) as pool:a=list(pool.map(echos,ex()))
 import pickle
 pickle.dump(a,open('e27','wb'))
