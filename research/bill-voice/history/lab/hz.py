from scout import *
import multiprocessing as mp
def mh(o):
 X=np.lib.stride_tricks.sliding_window_view(o[-1],2400)[::192]
 S=abs(rfft(X*np.hanning(2400).astype('f'),6000))
 out=[]
 for l,r in [(600,1600),(1600,2600),(2600,4200),(4200,7000)]:
  y=S[:,l//4:r//4]
  d=np.log(y+.0015*S.max());d-=nd.gaussian_filter1d(d,5.,axis=1);d-=d.mean(0)
  b=rfft(d,n=y.shape[1]+60)
  def dt(j):return irfft((b[j:]*b[:len(b)-j].conj()).sum(0))[np.arange(-60,61)]
  m=np.array([dt(j)for j in range(12)])
  out.append(m/m[0,60])
 return np.array(out)
if __name__=='__main__':
 with mp.Pool(5) as pool:np.save('hz',pool.map(mh,list(ex())))
