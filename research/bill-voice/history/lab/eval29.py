from fir29 import *
from env29 import *
B=np.load('covfir.npy')
def getscore(a,y,off=0):
 u=white(np.c_[y,y])[0]
 u=u/np.linalg.norm(u)
 L,R=white(a)
 vals=[]
 for b,lags in [(L,[1025,1093,1937,2006,3041,3109,4172,4241,5112,5181]),(R,[1456,1525,2607,2676,3828,3896,4673,4742])]:
  b=b/np.linalg.norm(b)
  n=next_fast_len(len(b)+5500)
  c=irfft(rfft(b,n).conj()*rfft(u,n),n)
  vals.extend([np.max(abs(c[l+off-2:l+off+3]))for l in lags])
 return np.median(vals)
def db(x):return 10*np.log10(1e-14+np.mean(x*x))
def score(a,y):
 m=a.mean(1);v,u=env(np.stack([m,y]))
 loud=v>np.percentile(v,65)
 gaps=(v<np.percentile(v,25))&(nd.maximum_filter1d(v,41,origin=20)>np.percentile(v,65))
 return [getscore(a,y)*1000,getscore(a,y,off=125)*1000,db(m-y)-db(m),np.median((u-v)[loud]),np.median((u-v)[gaps]) if gaps.sum() else 0]
if __name__=='__main__':
 h=fit(B[:6].mean(0))
 for j in [51,54,57,58,60,62,64,65]:
  a=read(j);x=a.mean(1);y=apply(a,h)
  print(j, np.round([score(a,q) for q in (x,y,y*2-x)],2).tolist())
