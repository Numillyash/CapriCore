from scout import *
import multiprocessing as mp
def trace40(x,w=1536,hop=144):
 X=np.lib.stride_tricks.sliding_window_view(x,w)[::hop]
 S=abs(rfft(X*np.hanning(w).astype('f'),4096))
 v=2600*2**(np.arange(955)*2/1200)*4096/24000
 k=v.astype(int);h=(v-k).astype('f')
 y=S[:,k]*(1-h)+S[:,k+1]*h
 d=np.log(y+.0015*S.max());d-=nd.gaussian_filter1d(d,6.5,axis=1);d-=d.mean(0)
 b=rfft(d,n=1080)
 def dt(j):return irfft((b[j:]*b[:len(b)-j].conj()).sum(0))[np.arange(-60,61)]
 m=np.array([dt(j)for j in range(1+round(.096*24000/hop))])
 return m/m[0,60]
def work(o):
 return np.stack([trace40(o[-1],w) for w in [1080,1536,2400]])
if __name__=='__main__':
 with mp.Pool(5) as pool:
  np.save('follow',pool.map(work,list(ex()),chunksize=2))
