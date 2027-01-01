from full29 import *
import matplotlib.pyplot as plt
def specplot(data,path,left=0,right=2.2,mx=5400):
 fig,axes=plt.subplots(len(data),1,figsize=(12,2*len(data)),dpi=100,layout='constrained')
 for (i,x),ax in zip(data,axes):
  x=x[int(48000*left):int(48000*right)]
  f,t,z=s.stft(x,48000,nperseg=2496,noverlap=2352,nfft=4096)
  ax.imshow(20*np.log10(abs(z[f<mx])+1e-10),aspect='auto',origin='lower',extent=(left,t[-1]+left,0,mx),cmap='magma',vmin=-82,vmax=-36);ax.set_ylabel(str(i))
 fig.savefig(path+'.png');plt.close()
if __name__=='__main__':
 l,r=read(51).T
 specplot([('L',l),('R',r),('Mid',(l+r)*.5),('Side',(l-r)*.5)],'lr29')
