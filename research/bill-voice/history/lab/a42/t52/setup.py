from third import *
d=Path("t52")
names={'ref':'Bill-Turbo39/a/34.wav','tak':'t52/qwen/samples/A-34.wav','hush':'qwen-A-pause-42053.wav','why':'qwen-A-turn-42017.wav','door':'qwen-A-stress-42029.wav','keys':'t52/qwen/samples/A-new.wav'}
def get(n):
 x,s=sf.read(names.get(n,d/(n+'.wav')))
 assert s==24000
 return gain(x)
def save(n,x):
 z=gain(x)
 assert np.isfinite(z).all() and abs(z).max()<.96
 sf.write(d/(n+'.wav'),z,24000,subtype='PCM_24')
def vis(ids,out):
 fig,axes=plt.subplots(len(ids),1,figsize=(17,len(ids)*2.22),layout='constrained')
 for ax,k in zip(axes,ids):
  x=get(k);f,t,y=signal.stft(x,S,nperseg=600,noverlap=540,nfft=1200)
  ax.imshow(db(abs(y[:320])**2),extent=[0,t[-1],0,6400],aspect='auto',origin='lower',cmap='inferno',vmin=-72,vmax=-26,interpolation='bilinear')
  t,h,u,w,e=marks(x);ax.scatter(t[u],h[u]*2,s=2,c='cyan')
  ax.set_xlim(0,len(x)/S);ax.set_xticks(np.arange(0,len(x)/S,.10));ax.tick_params(labelsize=8);ax.set_ylabel(str(k));ax.grid(alpha=.21)
 fig.savefig(d/(out+'.png'),dpi=98);plt.close(fig)
if __name__=='__main__':
 for k in names:
  x=get(k);save('src'+k,x)
  t,h,u,w,e=marks(x)
  print(k,len(x)/S, ' '.join(('%3d'%np.median(h[v]) if np.sum(v)>2 else '---') for v in [(t>=a)&(t<a+.1)&u for a in np.arange(0,len(x)/S,.1)]))
 vis(['ref','tak','hush','why','door'],'sources')
