from dep import shift
from scout import *
import multiprocessing as mp
def sig(x):
 w=2304
 X=np.lib.stride_tricks.sliding_window_view(x,w)[::384]
 f0=1200*2**(np.arange(1090)/400)
 idx=f0*4096/24000;j=idx.astype(int);d=(idx-j).astype('f')
 S=abs(rfft(np.float32(X*np.hanning(w)),4096))
 A=S[:,j]*(1-d)+S[:,j+1]*d
 A=np.log1p(A/(np.max(A)*.0015+1e-8));A=A-nd.gaussian_filter1d(A,8,axis=1);A-=A.mean(0)
 b=irfft((abs(rfft(A,n=2048,axis=1))**2).sum(0))
 return b[:200]/b[0]
def cal(j):
 x=j
 V=[sig(x)]
 for k in [.25,.5,.75,1,1.5,2,-3]:
  u=shift(x,k)
  for gain in [.15,.45]:V.append(sig(x+gain*u))
 return V
if __name__=='__main__':
 with mp.Pool(5) as pool:
  b=pool.map(cal,[raw(j+1) for j in idx],chunksize=1)
  np.save('cal',b)
  np.save('alllong',pool.map(sig,[x for _,i,x in ex()]))
