from scout import *
import multiprocessing as mp
def fine(o):
 x=o[-1];w=1536
 # temporal interpolation via correlated log spectrum sampled at 2ms
 X=np.lib.stride_tricks.sliding_window_view(x,w)[::48]
 S=abs(rfft(X*np.hanning(w).astype('f'),3072))
 v=2600*2**(np.arange(955)*2/1200)*3072/24000
 k=v.astype(int);h=(v-k).astype('f')
 y=S[:,k]*(1-h)+S[:,k+1]*h
 d=np.log(y+.0015*S.max());d-=nd.gaussian_filter1d(d,6.5,axis=1);d-=d.mean(0)
 b=rfft(d,n=1080,axis=1)
 def dt(j):return irfft((b[j::4]*b[:len(b)-j:4].conj()).sum(0))[np.arange(-60,61)]
 # phase consistent window indices
 m=np.array([dt(j)for j in range(21)])
 return m/m[0,60]
if __name__=='__main__':
 with mp.Pool(4) as pool:
  np.save('fine',pool.map(fine,[(n,i,x) for n,i,x in ex() if n!='RU' or i-1 in idx],chunksize=2))
