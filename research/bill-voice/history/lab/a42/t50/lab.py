from a import *
import matplotlib.pyplot as plt
T=Path('t50')
def read(k):return inp('ref') if k=='ref' else sf.read('t49/l.wav' if k=='old' else T/(str(k)+'.wav'))[0]
def write(k,y):
 assert np.isfinite(y).all()
 z=gain(y)
 assert abs(z).max()<.96
 sf.write(T/(k+'.wav'),z,S,subtype='PCM_24')
def vis(ids,out):
 fig,axes=plt.subplots(len(ids),1,figsize=(15,len(ids)*2.34),layout='constrained')
 for ax,k in zip(axes,ids):
  x=gain(read(k));f,t,y=signal.stft(x,S,nperseg=870,noverlap=750,nfft=1200)
  ax.imshow(db(abs(y[:261])**2),extent=[0,t[-1],0,5200],aspect='auto',origin='lower',cmap='inferno',vmin=-72,vmax=-26,interpolation='bilinear')
  t,h,u,w,e=marks(x);ax.scatter(t[u],h[u],s=1,c='cyan')
  ax.set_xlim(0,8.3);ax.set_xticks(np.arange(0,8.3,.25));ax.tick_params(labelsize=8);ax.set_ylabel(str(k));ax.grid(alpha=.14)
 fig.savefig(T/(out+'.png'),dpi=95);plt.close(fig)
def profiles(keys):
 for key in keys:
  x=read(key)
  tt,h,u,w,e=marks(x);e-=np.percentile(e,95)
  print(key)
  for a in range(8):
   row=[]
   for b in range(10):
    i=(tt>=a+.1*b)&(tt<a+.1*(b+1))
    if not i.any(): break
    row.append(('%3d'%np.median(h[i&u]) if np.sum(i&u)>2 else '---')+'/%02d'%min(99,max(0,-np.percentile(e[i],80))))
   print(a,' '.join(row))
if __name__=='__main__':
 vis(['ref',12,2,'old'],'analysis')
 profiles(['ref',12])
