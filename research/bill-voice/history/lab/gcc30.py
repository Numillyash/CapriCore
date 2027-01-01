from env29 import *
import matplotlib.pyplot as plt
def cc(x):
 m,d=mx(white(x).T)[2:].astype('f')
 w=2304;step=384;n=6200
 m=np.pad(m,(n,0))
 a=np.lib.stride_tricks.sliding_window_view(m,n+w)[::step]
 b=np.lib.stride_tricks.sliding_window_view(d,w)[::step]*np.hanning(w).astype('f')
 L=next_fast_len(n+w)
 v=irfft(rfft(a,L)*rfft(b,L).conj(),L)[:,n::-1]
 E=np.pad((a**2).cumsum(1),[(0,0),(1,0)])
 return v/np.sqrt(np.outer((b*b).sum(1)+.0001,np.ones(n+1))*(np.maximum(0,(E[:,w:]-E[:,:-w])[:,::-1])+.0001))
if __name__=='__main__':
 fig,axs=plt.subplots(3,1,figsize=(11,6),layout='constrained')
 for i,ax in zip([51,62,64],axs):
  v=cc(read(i))
  print(i,np.percentile(abs(v).max(1),[25,50,80,95]),np.percentile(abs(v[:,5000:]).max(1),[25,50,80,95]))
  ax.imshow(abs(v[:,:2860].T).reshape(286,10,-1).max(1),aspect='auto',origin='lower',extent=(0,len(v)*.008,0,59.58),cmap='inferno',vmin=.04,vmax=.28)
 fig.savefig('gcc30.png')
