from scout import *
import multiprocessing as mp
def find(o):
 x=o[-1];w=2400
 X=np.lib.stride_tricks.sliding_window_view(x,w)[::192]
 S=abs(rfft(X*np.hanning(w).astype('f'),6144))
 out=[]
 for l in [1700,2500,3600,5200]:
  v=l*2**(np.arange(360)*2/1200)*6144/24000
  k=v.astype(int);h=(v-k).astype('f')
  y=S[:,k]*(1-h)+S[:,k+1]*h
  d=np.log(y+.001*S.max());d-=nd.gaussian_filter1d(d,5.5,axis=1);d-=d.mean(0)
  b=rfft(d,n=720)
  def dt(j):return irfft((b[j:]*b[:len(b)-j].conj()).sum(0))[np.arange(-60,61)]
  m=np.array([dt(j)for j in range(10)])
  out.append(m/m[0,60])
 return np.array(out)
if __name__=='__main__':
 with mp.Pool(5) as pool:np.save('narrow',pool.map(find,list(ex())))
