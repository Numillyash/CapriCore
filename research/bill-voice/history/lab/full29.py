from s29 import *
from scipy.fft import fft,ifft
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
def pp(y,b=0,e=11500,n=10):
 k=s.find_peaks(abs(y),distance=15)[0];k=k[(k>=b)&(k<=e)];k=k[np.argsort(-abs(y[k]))[:n]]
 return ' '.join('%d:%.1f'%(j,1000*y[j])for j in k)
if __name__=='__main__':
 import importlib.util
 mod=importlib.util.spec_from_file_location('ctrl','/mnt/data/Bill-Stereo28.py');ctrl=importlib.util.module_from_spec(mod);mod.loader.exec_module(ctrl)
 for k in ['np','s','rfft','irfft','next_fast_len','nd']:setattr(ctrl,k,globals()[k])
 for j in np.flatnonzero(mask):
  p=ctrl.xcorr(raw(ids[j]));assert p==items[j]['metrics']
 print('verified')
 X=np.stack([corr(read(i)) for i in num])
 np.save('full29',X)
 for k,y in zip(K,np.median(X,0)):
  print(k,pp(y,4,500,6),pp(y,501,n=12))
 print('consistent')
 for k,y in zip(K,np.transpose(X,(1,0,2))):
  print(k,pp(y.mean(0)/(.003+y.std(0)),128,n=8))
