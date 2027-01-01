from scout import *
import multiprocessing as mp
def near(z):
 n,i,x=z
 x=(x/(np.std(x)+1e-10)).astype('f')
 mat=[]
 for w in [1680,2880,4320]:
  X=np.lib.stride_tricks.sliding_window_view(x,w)[::480]
  S=abs(rfft(X*np.hanning(w).astype('f'),6144))
  f=np.arange(S.shape[1])*24000/6144
  mask=(S>np.max(S)*.006)&(S==nd.maximum_filter1d(S,7,axis=1))&(S>nd.uniform_filter1d(S,31,axis=1)*1.6)&(f>800)&(f<8200)
  rr=[]
  for a,m in zip(S,mask):
   j=np.flatnonzero(m)
   freq=24000/6144*(j+.5*(a[j-1]-a[j+1])/(a[j-1]+a[j+1]-2*a[j]+1e-10))
   r=freq[1:]/freq[:-1];ect=1200*np.log2(r);df=np.diff(freq)
   rr.append([freq[:-1],ect,df,np.sqrt(a[j[:-1]]*a[j[1:]])])
  F,ct,df,z=np.concatenate(rr,axis=1)
  mat.append([[np.histogram(z1[ok],np.arange(.5,181.5,1),weights=z[ok])[0] for z1 in [ct,df]] for ok in [(F>800)&(F<=1800),(F>1800)&(F<=2800),(F>2800)&(F<=3900),(F>3900)&(F<=5200),(F>5200)&(F<=8000)]])
 return np.array(mat)/len(x)
if __name__=='__main__':
 with mp.Pool(6) as pool:np.save('sm',pool.map(near,list(ex())))
