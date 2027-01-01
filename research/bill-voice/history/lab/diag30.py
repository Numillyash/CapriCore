from env29 import *
def cohtest(V):
 U=np.array([[.5,.5],[.5,-.5]])
 B=U@V@U.T
 T=2*(len(B)-1);freq=np.arange(len(B))*48000/T
 sel=(freq>200)&(freq<8000)
 ms=B[:,0,1]/np.sqrt(abs(B[:,0,0]*B[:,1,1])+1e-10)
 H=B[:,0,1]/(B[:,1,1].real+.04)
 print('ms coh',np.percentile(abs(ms[sel]),[10,50,90]).round(2),'fraction',round(np.mean(abs(ms[sel])**2),3))
 h=irfft(H);p=s.find_peaks(abs(h),distance=12)[0];p=p[np.argsort(-abs(h[p]))[:18]];print(' '.join('%i:%+.1f'%(i if i<T/2 else i-T,1000*h[i])for i in p))
 return H
if __name__=='__main__':
 V=np.load('covfir.npy')
 a,b,c,d=[cohtest(g.mean(0)) for g in [V[:6],V[6:13],V[-2:],V]]
 for h in [b,c]:
  sel=slice(300,10600);print('a vs',np.vdot(a[sel],h[sel]).real/np.linalg.norm(a[sel])/np.linalg.norm(h[sel]))
