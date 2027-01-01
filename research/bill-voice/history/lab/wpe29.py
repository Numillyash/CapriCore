from env29 import *
from scipy.fft import rfft,irfft
import pickle
def feats(i,w=1536,hop=384):
 x=read(i)
 f,t,Z=s.stft(x.T.astype('f'),48000,nperseg=w,noverlap=w-hop)
 return Z.transpose(1,2,0)
def pred(X,taps=18,init=2):
 n=taps+init-1
 a=np.pad(X,((0,0),(n,0),(0,0)))
 return np.lib.stride_tricks.sliding_window_view(a,taps,axis=1)[:,:X.shape[1]].reshape(X.shape[0],X.shape[1],taps*2)
def part(xx,reg=.012,taps=18,init=2,it=3):
 U=np.concatenate([pred(x,taps,init) for x in xx],axis=1)
 X=np.concatenate(xx,axis=1)
 D=X.mean(2)
 P=np.abs(D)**2
 floor=.0015*P.max(1,keepdims=True)+1e-14
 for j in range(it):
  wt=1/(floor+nd.uniform_filter1d(P,3,axis=1))
  V=U.conj().transpose(0,2,1)*wt[:,None,:]
  R=V@U;rhs=V@D[:,:,None]
  R+=np.eye(2*taps)[None,:,:]*(R.trace(axis1=1,axis2=2).real[:,None,None]*reg/(2*taps)+1e-5)
  H=np.linalg.solve(R,rhs)
  P=abs(D-(U@H)[:,:,0])**2
 return H
def learn(xx,**kw):
 return np.concatenate([part([x[q:q+24] for x in xx],**kw) for q in range(0,len(xx[0]),24)])
def estimate(x,H,init=2,w=1536,hop=384):
 d=x.mean(2)
 e=(pred(x,H.shape[1]//2,init)@H)[:,:,0]
 y=s.istft(d-e,48000,nperseg=w,noverlap=w-hop)[1]
 return y
def build():
 F=[feats(i) for i in num]
 for name,g in [('a',slice(0,6)),('b',slice(6,13))]:
  H=learn(F[g])
  np.save('wpe'+name,H)
def applyw(i,H):
 return estimate(feats(i),H)[:len(read(i))]
if __name__=='__main__':build()
