from full29 import *
def mx(x):
 l,r=x.T;u=np.stack([l,r,.5*(l+r),.5*(l-r)])
 return u
def env(x):
 t=240
 u=s.sosfilt(s.butter(4,[1000,7800],fs=48000,btype='bandpass',output='sos'),x,axis=-1)
 y=np.sqrt((u[:,:u.shape[1]//t*t].reshape(len(x),-1,t)**2).mean(-1))
 return 20*np.log10(y+1.e-6)
def ev(x):
 e=env(x);h=e[2]
 a=np.maximum(e,e.max(1,keepdims=True)-35)
 p=np.diff(nd.gaussian_filter1d(a,1,axis=-1))
 def comp(b,i,j):
  A=b[i]-b[i].mean();B=b[j]-b[j].mean()
  return s.correlate(B,A)[len(A)-1+np.arange(-32,33)]/np.linalg.norm(A)/np.linalg.norm(B)
 return np.stack([comp(b,i,j) for b in [a,p] for i,j in [(0,1),(2,3)]])
if __name__=='__main__':
 E=np.stack([ev(mx(read(i))) for i in num])
 for v in E.transpose(1,0,2):
  print((v.argmax(1)-32)*5,(v.mean(0).argmax()-32)*5,v.mean(0)[29:47].round(2))
 import matplotlib.pyplot as plt
 fig,axes=plt.subplots(3,1,figsize=(11,6),layout='constrained')
 for i,ax in zip([51,58,62],axes):
  e=env(mx(read(i)))
  for v,k in zip(e[2:],['M','S']):ax.plot(np.arange(len(v))*.005,nd.gaussian_filter1d(v,1),label=k)
  ax.legend();ax.grid(alpha=.3);ax.set_ylabel(str(i))
 fig.savefig('env.png')
