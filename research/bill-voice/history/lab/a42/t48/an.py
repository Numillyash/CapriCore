from mix47 import *
from scipy.fft import rfft
p=Path('t48')
def sig(k):
 if (p/(k+'.wav')).exists():return sf.read(p/(k+'.wav'))[0]
 if k=='y':return np.load(P/'new.npz')['y']
 return inp(k)
def audio(x):return gain(x)
def exp(x,w=30):
 return np.maximum(1e-8,nd.uniform_filter1d(x*x,int(w*24)))**.5
def easy(x):
 f,t,z=signal.stft(x,S,nperseg=960,noverlap=840,nfft=2400)
 return f,t,abs(z.T)**2
edges=[150,330,480,620,740,900,1100,1300,1500,1700,2000,2350,2700,3000,3250,3550,3900,4300,5000,6000,7500,9500]
def met(k):
 x=sig(k)
 if k=='ref':x=clip(x,.23,6.65)
 f,t,z=easy(x); e=z[:,22:520].sum(1)
 mask=(e>np.percentile(e,95)*.05)&(z[:,510:].sum(1)<e*.35)
 z=z[mask]
 z=z/(z[:,20:520].sum(1,keepdims=True)+1e-15)
 b=np.array([z[:,a//10:b//10].sum(axis=1) for a,b in zip(edges,edges[1:])]).T
 centroid=(z[:,:500]*f[None,:500]).sum(1)/(z[:,:500].sum(1)+1e-10)
 return db(b.mean(0)),np.round(np.percentile(centroid,[25,50,75])).astype(int)
def hear(k):
 v,cen=met(k)
 print(k,cen,(v-met('ref')[0]).round(1))
if __name__=='__main__':
 print(edges[:-1]);print(met('ref')[0].round(1))
 for k in ['ref','dry','y','nlead','nA','nB']:
  hear(k)
