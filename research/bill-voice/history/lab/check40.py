from scout import *
import multiprocessing as mp
def mini(o):
 x=o[-1];w=2400
 X=np.lib.stride_tricks.sliding_window_view(x,w)[::480]
 S=abs(rfft(X*np.hanning(w).astype('f'),6144))
 res=[]
 for l in [1200,2400,3600,5300]:
  j=round(l*6144/24000);p=S[:,j:round(j*1.48)]
  for width in [6,12,24]:
   d=np.log(p+.001*S.max());d-=nd.gaussian_filter1d(d,width,axis=1);d-=d.mean(0)
   f=np.arange(0,200,2)
   u=2**(f[:,None]/1200)*(j+np.arange(p.shape[1]))-j
   # log frequency resample
   a=1200*np.log2(1+np.arange(p.shape[1])/j)
   grid=np.arange(0,a.max()-2,2)
   v=np.interp(grid,a,np.arange(p.shape[1]));k=v.astype(int);h=(v-k).astype('f')
   y=d[:,k]*(1-h)+d[:,k+1]*h
   c=irfft((abs(rfft(y,n=768))**2).sum(0))[:100]
   res.append(c/c[0])
 return np.array(res)
if __name__=='__main__':
 with mp.Pool(5) as pool:np.save('near40',pool.map(mini,list(ex())))
