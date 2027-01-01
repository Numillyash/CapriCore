from scout import *
import multiprocessing as mp
def zoom(o):
 x=o[-1];w=2880
 X=np.lib.stride_tricks.sliding_window_view(x,w)[::480]
 S=abs(rfft(X*np.hanning(w).astype('f'),8192))
 res=[]
 for l in [900,1700,2500,3400,4400,5600]:
  j=round(l*8192/24000);p=S[:,j:j+300]
  d=np.sqrt(p+.001*S.max())
  d-=nd.gaussian_filter1d(d,18,axis=1);d-=d.mean(0)
  c=irfft((abs(rfft(d,n=600))**2).sum(0))[:100]
  res.append(c/c[0])
 return np.array(res)
if __name__=='__main__':
 with mp.Pool(5) as pool:np.save('zoom',pool.map(zoom,list(ex())))
