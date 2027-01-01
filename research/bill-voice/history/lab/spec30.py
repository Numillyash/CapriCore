from run30 import *
import matplotlib.pyplot as plt
out=pickle.load(open("out30","rb"))
fig,axes=plt.subplots(3,1,figsize=(12,7),layout='constrained')
for ax,i in zip(axes,[51,62,64]):
 a,b,f,q=out[i-51]
 hz,t,z=s.stft(a,48000,nperseg=1872,noverlap=1776,nfft=4096)
 ax.imshow(20*np.log10(abs(z[0:145])+1e-10),aspect='auto',origin='lower',extent=(0,t[-1],0,1700),cmap='magma',vmin=-75,vmax=-35)
 ax.scatter(np.arange(len(f))*.004,f,s=2,c=q,cmap='winter',vmin=0,vmax=.65)
 print(i,np.percentile(q,[10,30,50,70,90]))
fig.savefig('trace30.png')
