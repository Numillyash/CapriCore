from scout import *
import matplotlib.pyplot as plt
def show(X,path='sh',dur=2):
 fig,axes=plt.subplots(len(X),1,figsize=(14,2.4*len(X)),dpi=100,layout='constrained')
 for (i,x),ax in zip(X,axes):
  x=x[:int(24000*dur)]
  f,t,z=s.stft(x/np.std(x),24000,nperseg=1536,noverlap=1488,nfft=3072)
  ax.imshow(20*np.log10(abs(z[:640])+1e-10),aspect='auto',origin='lower',extent=(0,t[-1],0,5000),cmap='magma',vmin=-49,vmax=-6);ax.set_ylabel(str(i))
 fig.savefig(path+'.png');plt.close()
if __name__=='__main__':show([(i,raw(i)) for i in [8,2,54,64,42]])
