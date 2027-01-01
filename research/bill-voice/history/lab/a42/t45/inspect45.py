import matplotlib.pyplot as plt
import numpy as np,soundfile as sf
from scipy import signal,ndimage as nd
import parselmouth as pm
from pathlib import Path
ori='Bill-Turbo39/a/34.wav'
dry='qwen-A-34-42029.wav'
fx='t44/x5/'+dry
S=24000
def read(n):
 x,sr=sf.read(n);assert sr==S
 return x
def pitch(x):
 p=pm.Sound(x,S).to_pitch_ac(pitch_floor=100,pitch_ceiling=670,time_step=.005)
 return p.xs(),p.selected_array['frequency'],p.selected_array['strength']
def st(x,n=960,hop=120):
 f,t,z=signal.stft(x,S,nperseg=n,noverlap=n-hop,nfft=2048)
 return f,t,20*np.log10(abs(z)+1e-8)
if __name__=='__main__':
 fig,ax=plt.subplots(4,1,figsize=(17,10),layout='constrained')
 for a,k in zip(ax,[ori,ori,fx,fx]):
  x=read(k);f,t,z=st(x)
  a.imshow(z,extent=(0,t[-1],0,12000),origin='lower',aspect='auto',cmap='inferno',vmin=-82,vmax=-27,interpolation='none')
  a.set_ylim(0,8000 if a in [ax[0],ax[2]] else 2000)
  pt,h,v=pitch(x)
  a.scatter(pt[h>0],h[h>0],c='aqua',s=1)
  a.set_xticks(np.arange(0,t[-1],.2))
 fig.savefig('t45/inspect.png',dpi=97)
