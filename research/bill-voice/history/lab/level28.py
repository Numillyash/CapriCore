from lag28 import *
def level(args):
 n,x=args
 x=x/rms(x)
 X=np.lib.stride_tricks.sliding_window_view(x,1536)[::144]
 S=abs(rfft(X*np.hanning(1536).astype('f'),4096))
 v=1050*2**(np.arange(1800)*2/1200)*4096/24000
 k=v.astype(int);h=(v-k).astype('f')
 y=S[:,k]*(1-h)+S[:,k+1]*h
 B=np.log(y+.0006*S.max())
 v=B-nd.gaussian_filter1d(B,7,axis=1)
 mask=(v==nd.maximum_filter1d(v,9,axis=1))&(v>.22)&(y>S.max()*.003)
 z=np.arange(len(y))[:,None];u=np.arange(y.shape[1])[None,:]
 out=[]
 for dt in (3,-3):
  j,jj= (slice(None,-dt),slice(dt,None)) if dt>0 else (slice(-dt,None),slice(None,dt))
  t,f=np.where(mask[j])
  a=[]
  for start,stop in [(0,700),(700,1300),(1300,1740)]:
   r=(f>=start)&(f<stop);l=t[r];k=f[r];h=np.arange(9,34);I,J=np.where(mask[jj][l[:,None],k[:,None]+h]);A=y[j][l[I],k[I]];B=y[jj][l[I],k[I]+h[J]]
   diff=20*np.log10(B/A)
   a.append(np.histogram2d(h[J]*2,diff,bins=[np.arange(17,69,2),np.arange(-32,33,2)],weights=np.sqrt(A*B))[0])
  out.append(a)
 return np.array(out)/len(x)
if __name__=='__main__':
 import multiprocessing as mp
 xs=list(picked())
 with mp.Pool(5) as pool:a=list(pool.map(level,xs))
 np.save('level28',a)
