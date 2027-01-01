from freq29 import *
def cov(xs,T=65536):
 A=[]
 for y in xs:
  # combine 0.68 s segments with 0.17s hop and per-band whitening over each segment
  k=T//2
  win=np.hanning(k)
  a=np.pad(y.T,((0,0),(k//2,k//2)))
  v=np.lib.stride_tricks.sliding_window_view(a,k,axis=-1)[:,::k//4]
  u=rfft(v*win,n=T)
  p=(abs(u)**2).mean(0)
  sm=nd.gaussian_filter1d(p,110,axis=1)
  wt=1/(sm+.00003*sm.max())
  V=np.einsum('itf,jtf->fij',u*np.sqrt(wt),u.conj()*np.sqrt(wt))/u.shape[1]
  A.append(V)
 return np.array(A)
def fit(A,reg=.16,tau=.0015,delay=600,end=11520,niter=65):
 v=A/A[:,0,0].real.mean()
 H=(len(v)-1)*2
 m=np.array([.5,.5])
 p=v@m; V=v+reg*np.eye(2)[None,:,:]
 # minimize E|| M - B_L*L - B_R*R ||^2
 # Col b stores conjugate transfer function, y= b^H x
 L=np.linalg.eigvalsh(V).max()
 h=np.zeros((2,H));a=h.copy()
 for j in range(niter):
  b=rfft(a).T.conj()
  g=irfft((np.einsum('fij,fj->fi',V,b)-p).T.conj())
  x=a-g/L
  x[:,:delay]=0;x[:,end:]=0
  th=tau/L
  x=np.sign(x)*np.maximum(abs(x)-th,0)
  a=x+(j/(j+3))*(x-h)
  h=x
 return h[:,:end]
def apply(x,h):
 a=x.mean(1)
 b=sum(s.fftconvolve(k,t)[:len(a)] for k,t in zip(h,x.T))
 return a-b
def test(h,x):
 y=apply(x,h)
 return y
def peakpos(y):
 p=s.find_peaks(abs(y),distance=18)[0]
 p=p[np.argsort(-abs(y[p]))[:20]]
 return ' '.join('%i:%+.1f'%(i,1000*y[i]) for i in p)
if __name__=='__main__':
 a=cov([read(i) for i in num])
 np.save('covfir',a)
 for b in [a[:6],a[6:13],a[13:]]:
  h=fit(b.mean(0))
  print('sumsq',np.linalg.norm(h),np.count_nonzero(h))
  for r in h:print(peakpos(r))
