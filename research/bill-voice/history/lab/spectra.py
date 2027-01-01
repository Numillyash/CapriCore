from scout import *
import multiprocessing as mp
def trace(args):
 n,i,x=args
 x=(x/(np.std(x)+1e-10)).astype('f')
 out=[]
 for w in [1536,3072]:
  X=np.lib.stride_tricks.sliding_window_view(x,w)[::288]
  Z=abs(rfft(X*np.hanning(w).astype('f'),4096))
  for low in [600,1300,2700,4800]:
   fq=low*2**(np.arange(800)/800);loc=fq*4096/24000
   k=loc.astype(int);a=(loc-k).astype('f')
   Y=Z[:,k]*(1-a)+Z[:,k+1]*a
   v=np.log1p(Y/(Y.max()*.005));v-=nd.gaussian_filter1d(v,31,axis=1)
   v-=v.mean(0)
   B=rfft(v,1600)
   def curve(dt):
    y=irfft((B[dt:]*B[:len(B)-dt].conj()).sum(0))
    return y[np.arange(-360,361)]
   val=np.array([curve(dt) for dt in [0,1,2,3,5,8,10]])
   out.append(val/(val[0,360]+1e-9))
 return np.array(out)
if __name__=='__main__':
 with mp.Pool(4) as pool:
  A=pool.map(trace,list(ex()))
 np.save('band',A)
