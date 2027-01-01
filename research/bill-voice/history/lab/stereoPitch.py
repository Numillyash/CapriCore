from env29 import *
def freqr(i):
 x=mx(s.resample_poly(i,1,2,axis=0)).astype('f')
 a=np.lib.stride_tricks.sliding_window_view(x,1536,axis=1)[:,::144]
 X=abs(rfft(a*np.hanning(1536).astype('f'),4096))
 out=[]
 for l,step,w,sm in [(700,3,830,15),(1800,2,780,9),(3600,2,680,6)]:
  freq=l*2**(np.arange(w)*step/1200)
  k=freq*4096/24000;j=k.astype(int);h=(k-j).astype('f')
  y=X[:,:,j]*(1-h)+X[:,:,j+1]*h
  d=np.log(y+.0015*X.max());d-=nd.gaussian_filter1d(d,sm,axis=2);d-=d.mean(1,keepdims=True)
  d/=np.sqrt((d*d).sum(axis=(1,2),keepdims=True)+1e-8)
  b=rfft(d,n=1152)
  def dt(j):
   return irfft(np.stack([(b[v,j:]*b[u,:len(d[0])-j].conj()).sum(0) for u,v in [(0,1),(1,0),(2,3),(3,2),(2,2),(3,3)]]))[:,np.arange(-260,261)]
  out.append([dt(i)for i in range(16)])
 return np.array(out)
if __name__=='__main__':
 import multiprocessing as mp
 with mp.Pool(4) as pool:out=pool.map(freqr,[read(i) for i in num])
 np.save('stp29',out)
