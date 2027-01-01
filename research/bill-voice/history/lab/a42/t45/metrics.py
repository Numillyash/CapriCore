from peaks import *
from scipy.fft import rfft,irfft
from scipy.signal import find_peaks
Q=sorted(map(str,Path('t44/x5').glob('*.wav')))
sel=[s for s in Q if s.endswith('42029.wav')]
R=[s for s in B if s!=ori]
TA=[(.43,.62),(.865,1.015),(1.30,1.465)]
TQ=[(.095,.256),(.385,.50),(.62,.764)]
def clip(x,a,b):return x[int(a*S):int(b*S)]
def frames(x):
 t,h,v=pitch(x)
 a=np.lib.stride_tricks.sliding_window_view(x,960)[::120]
 t0=(np.arange(len(a))*.005+.02)
 ii=np.abs(t0[:,None]-t).argmin(1)
 h,v=h[ii],v[ii]
 z=abs(rfft(a*np.hanning(960),2400))**2
 e=z[:,22:460].sum(1)
 mask=(e>np.percentile(e,95)*.025)&(h>190)&(v>.49)
 return z,t0,h,v,mask
def ltas(x,times=None):
 z,t,h,v,mask=frames(x)
 if times is not None:mask=np.logical_or.reduce([(t>=a)&(t<b) for a,b in times])
 z=z[mask];z=z/(z[:,25:400].sum(axis=1,keepdims=True)+1e-14)
 return z.mean(0)
edges=[250,550,800,1100,1400,1750,2150,2500,2850,3150,3550,3900,4300,4900,5700,6500,7500,9000]
def db(z):return 10*np.log10(1e-15+np.maximum(0,z))
def bands(z):
 return db(np.array([z[a//10:b//10].sum() for a,b in zip(edges,edges[1:])]))
def summary(x,times=None):
 z,t,h,v,mask=frames(x)
 if times is not None:mask=np.logical_or.reduce([(t>=a)&(t<b) for a,b in times])
 e=z[mask,70:390]
 # residual contrast around harmonic lines
 delta=db(e)-db(nd.gaussian_filter1d(e,16,axis=-1))
 return np.array([np.sum(mask),np.median(h[mask]),np.median(v[mask]),np.median(np.percentile(delta,85,axis=1)-np.percentile(delta,15,axis=1)),np.median(delta),peak(x)[0]])
def envdb(z,w=16):return db(nd.gaussian_filter1d(z,w))
def centers(z,w=16):
 v=envdb(z,w)
 pk=find_peaks(v[:500],prominence=.9)[0]
 return [(int(k*10),round(v[k],1).item()) for k in pk if k>30]
if __name__=='__main__':
 print(edges[:-1])
 for name,fs,t in [('B',R,None),('q',Q,None),('sel',sel,None),('ori',[ori],None),('fx',[fx],None),('dry',[dry],None),('ori',[ori],TA),('fx',[fx],TQ)]:
  b=np.array([bands(ltas(read(s),t)) for s in fs])
  print(name,np.round(np.median(b,axis=0),1),np.median([summary(read(f),t) for f in fs],axis=0).round(3))
  if len(fs)==1:print(centers(ltas(read(fs[0]),t)))
 for s,t in [(ori,TA),(fx,TQ),(dry,TQ)]:
  for tt in t:
   print(s,tt,centers(ltas(read(s),[tt]),15))
