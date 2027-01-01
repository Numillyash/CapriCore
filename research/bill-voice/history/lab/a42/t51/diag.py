from third import *
def show(keys):
 fig,axes=plt.subplots(3,1,figsize=(17,8),layout='constrained')
 for j,(aa,bb) in enumerate([(0,2.85),(2.6,5.25),(5.0,7.90)]):
  ax=axes[j]
  for i,key in enumerate(keys):
   x=gain(read(key))
   tt,h,u,w,e=marks(x);e-=np.percentile(e,95)
   c=['#af420d','#024ab8','#05935a'][i]
   ax.scatter(tt[u],h[u],s=5,color=c,label=key)
   ax.plot(tt,140+np.maximum(-18,nd.gaussian_filter1d(e,4))*6,lw=1,color=c)
  ax.legend(loc='lower left',ncol=3,fontsize=8)
  ax.set_xticks(np.arange(aa,bb,.10));ax.tick_params(labelsize=8);ax.set_yticks([100,200,250,300,350,400,450,500]);ax.set_xlim(aa,bb);ax.set_ylim(-20,550);ax.grid(alpha=.21)
 fig.savefig('t51/prof.png',dpi=97)
if __name__=='__main__':show(['ref','G0'])
