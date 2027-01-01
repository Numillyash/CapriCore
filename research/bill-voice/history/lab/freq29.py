from full29 import *
def stat(a,T=32768,mode=1):
 win=np.hanning(T).astype('f')
 U=rfft(np.lib.stride_tricks.sliding_window_view(a.T,T,axis=-1)[:,::T//4]*win)
 p=(abs(U)**2).mean(0)
 if mode==1:
  sm=nd.gaussian_filter1d(p,80,axis=1)
  wt=1/(sm+.00002*sm.max())
 elif mode==0:wt=1
 elif mode==2:wt=1/(p+.00002*p.max())
 V=np.einsum('itf,jtf->fij',U*np.sqrt(wt),U.conj()*np.sqrt(wt))/U.shape[1]
 return V
def coh(x):return np.abs(x[:,0,1])/np.sqrt(np.abs(x[:,0,0]*x[:,1,1])+1e-14)
def get(r):
 t=np.trace(r,axis1=-2,axis2=-1).real;lr=r[:,0,1];return np.stack([r[:,0,0].real,r[:,1,1].real,t+2*lr.real,t-2*lr.real,lr.conj(),lr])
if __name__=='__main__':
 for mode in [1,2]:
  V=np.stack([stat(read(i).astype('f'),mode=mode)for i in num])
  np.save('cov'+str(mode),V)
  f=np.arange(V.shape[1])*48000/32768
  for g in [V[:6],V[6:13],V[-2:]]:
   v=g.mean(0)
   H=coh(v)
   for lo,hi in [(100,500),(500,1500),(1500,3000),(3000,5000),(5000,8000),(8000,12500)]:
    sel=(f>=lo)&(f<hi)
    print(lo,'coh',np.round(np.percentile(H[sel],[25,50,75]),2),'coh0',round(float((v[sel,0,1]/np.sqrt(abs(v[sel,0,0]*v[sel,1,1])+1e-9)).real.mean()),2),end=' / ')
   print()
