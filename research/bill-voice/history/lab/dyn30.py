from gcc30 import *
def gcc(x,w=1152,hop=144,n=2400):
 m,d=mx(white(x).T)[2:].astype('f')
 a=np.lib.stride_tricks.sliding_window_view(np.pad(m,(n,0)),n+w)[::hop]
 b=np.lib.stride_tricks.sliding_window_view(d,w)[::hop]*np.hanning(w).astype('f')
 L=next_fast_len(n+w)
 freq=np.arange(L//2+1)*48000/L
 U=rfft(a,L);V=rfft(b,L)
 z=U*V.conj()
 z/=nd.gaussian_filter1d(abs(z),20,axis=1)+.09*np.mean(abs(z),axis=1,keepdims=True)+1e-8
 return irfft(z,L)[:,n::-1]
if __name__=='__main__':
 fig,axs=plt.subplots(3,1,figsize=(14,8),layout='constrained')
 for i,ax in zip([51,62,64],axs):
  v=gcc(read(i))
  p=np.abs(v[:,:1680]).reshape(len(v),420,4).max(2)
  ax.imshow(p.T,aspect='auto',origin='lower',extent=(0,len(v)*.003,0,35),cmap='inferno',vmin=.021,vmax=.092)
  np.save('g'+str(i),v)
 fig.savefig('dyn30.png')
