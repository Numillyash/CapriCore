from lag28 import *
from follow27 import trace40
def debill(x,alpha=.32,delay=17,ct=41,w=1536):
 # soft gain for the higher delayed spectral copy, preserve unrelated bins
 hop=72
 y=np.asarray(x,dtype='f')
 f,t,X=s.stft(y,24000,nperseg=w,noverlap=w-hop,nfft=2048)
 P=abs(X);E=nd.gaussian_filter(P,(.65,.8))
 floor=E.max()*.0012
 j=np.arange(len(f))/2**(ct/1200)
 k=np.minimum(j.astype(int),len(f)-2);d=np.clip(j-k,0,1).astype('f')[:,None]
 conf=np.clip((np.abs(f-f/2**(ct/1200))-11)/31,0,1).astype('f')[:,None]
 def estimate(A):
  pred=(1-d)*A[k,:]+d*A[k+1,:]
  pred=nd.shift(pred,(0,delay/3),order=1,mode='constant',prefilter=False)
  return pred
 A=E
 for _ in range(3):
  B=estimate(A)
  mask=(E**2+floor**2)/(E**2+floor**2+(alpha*B*conf)**2)
  A=E*np.sqrt(mask)
 mask=nd.gaussian_filter(mask,(.65,.95))
 return s.istft(X*mask,24000,nperseg=w,noverlap=w-hop,nfft=2048)[1][:len(x)].astype(float)
def stats(x):
 a=trace40(x)
 return np.array([a[3,80],a[3,40],a[3,80]-a[3,40]])
def job(v):
 n,x=v
 y=np.pad(shift(x,.41),(408,0))[:len(x)]
 out=[]
 for g in [0,.15,.25,.4,.6]:
  a=x+g*y
  out.append([sisdr(x,a) if g else 0,*[sisdr(x,debill(a,*u))for u in [(.20,),(.32,),(.48,),(.32,-17),(.32,17,-41)]]])
 return out
if __name__=='__main__':
 import multiprocessing as mp
 xs=[(str(i)+n,read(q,f'{i}-{n}.wav')) for n in ['new','old']for i in [6,35,42,16,94,10]]
 with mp.Pool(5) as pool:a=np.array(pool.map(job,xs,chunksize=1))
 print('data',a.mean(0).round(2))
 print('better counts',(a>a[:,:,:1]).sum(0))
 for i,x in [(str(i),raw(i))for i in [2,6,8,16,22,29,51]]+[('E',read(q,'new-E.wav'))]:
  print(i,*[stats(y).round(3) for y in [x,debill(x,.2),debill(x,.32),debill(x,.48)]])
