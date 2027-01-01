from scout import *
import multiprocessing as mp
from scipy.fft import fft,ifft
def slices(x,w,h):return np.lib.stride_tricks.sliding_window_view(x,w)[::h]
def stjob(args):
 n,i,x=args
 x=(x/(np.std(x)+1e-10)).astype('f')
 # spectral whitening
 f,t,z=s.stft(x,24000,nperseg=768,noverlap=576)
 amp=abs(z)
 y=z/(nd.gaussian_filter(amp,(4,1))+.0009*amp.max())
 y*=np.clip((f-350)/450,0,1)[:,None]*np.clip((9300-f)/1300,0,1)[:,None]
 X=s.istft(y,24000,nperseg=768,noverlap=576)[1]
 X/=np.std(X)
 # inner approx. 25 ms every 31.25 ms. search +/- 26.6 ms
 w=600;delta=660;hop=750;L=2*delta+w;W=2048
 T=slices(X,L,hop);u=np.arange(w)-w//2;win=np.hanning(w).astype('f')
 spec=rfft(T,W).conj()
 p=2**(np.arange(0,421,5)/1200)
 center=L//2+u[None,:]*p[:,None]
 k=np.floor(center).astype(int);d=(center-k).astype('f')
 # interpolation with cubic
 a=-d*(d-1)*(d-2)/6;b=(d+1)*(d-1)*(d-2)/2;cc=-(d+1)*d*(d-2)/2;e=(d+1)*d*(d-1)/6
 aa=[]
 for j in range(0,len(T),14):
  v=T[j:j+14]
  U=(v[:,k-1]*a+v[:,k]*b+v[:,k+1]*cc+v[:,k+2]*e)*win
  cor=irfft(rfft(U,W).conj()*spec[j:j+14,None,:].conj())[:,:,:2*delta+1]/win.sum()
  div=np.sqrt(np.mean(U**2,axis=-1,keepdims=True)/.375+1e-6)
  cor/=div
  r=cor.reshape(len(v),len(p),-1)
  # absolute and positive peak amplitude at each ratio 
  rr=np.concatenate([r[:,:,:delta-24],r[:,:,delta+25:]],axis=2)
  aa.append(np.stack([rr.max(2),-rr.min(2),r.max(2),r.argmax(2)-delta,rr.argmax(2)-delta],axis=1))
 return np.concatenate(aa)
if __name__=='__main__':
 sel=[(n,i,x) for n,i,x in ex() if (n!='RU' or i-1 in idx or i in [35,42,50,82,94,118,143]) and (n not in ['rusedge','engedge','engside'])]
 import pickle
 with mp.Pool(5) as pool:
  result=[]
  for t,r in zip(sel,pool.imap(stjob,sel)):
   result.append(r)
   if len(result) in [10,33,51,55] or len(result)==len(sel):np.savez('stretch.npz',**{str(i):a for i,a in enumerate(result)},labels=[n+'-'+str(i) for n,i,x in sel[:len(result)]])
