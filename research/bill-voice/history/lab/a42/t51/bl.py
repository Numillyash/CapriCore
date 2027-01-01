from third import *
fig,axes=plt.subplots(6,1,figsize=(17,9),layout='constrained')
for j,(aa,bb) in enumerate([(0,2.85),(2.6,5.25),(5.0,7.90)]):
 for i,key in enumerate(['ref',12]):
  ax=axes[j*2+i]
  x=gain(read(key));f,t,y=signal.stft(x,S,nperseg=600,noverlap=540,nfft=1200)
  ax.imshow(db(abs(y[:380])**2),extent=[0,t[-1],0,7600],aspect='auto',origin='lower',cmap='inferno',vmin=-72,vmax=-26,interpolation='bilinear')
  t,h,u,w,e=marks(x);ax.scatter(t[u],h[u],s=1,c='cyan')
  ax.set_xlim(aa,bb);ax.set_xticks(np.arange(aa,bb,.05));ax.tick_params(labelsize=7);ax.set_ylabel(str(key));ax.grid(alpha=.21)
fig.savefig('t51/sp.png',dpi=105)
