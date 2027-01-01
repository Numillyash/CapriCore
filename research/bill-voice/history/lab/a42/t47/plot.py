from guide import *
fig,ax=plt.subplots(2,1,figsize=(15,5.7),layout='constrained')
for n,a in zip(['ref','dry'],ax):
 x=inp(n);t,h,u,w,e,p=calc(x)
 f,q,y=st(gain(x))
 a.imshow(y,extent=[0,q[-1],0,12000],aspect='auto',origin='lower',cmap='inferno',vmin=-72,vmax=-26)
 a.scatter(t[u],h[u],s=3,c='cyan');a.scatter(t[p>0],p[p>0],s=2,c='lime')
 a.set_ylim(0,1250);a.set_xticks(np.arange(0,len(x)/S,.2));a.tick_params(labelsize=8);a.set_ylabel(n)
 for word,i,b,_ in json.load(open(P/(n+'.json'))):
  a.text(i,1160,word,color='white',fontsize=8)
fig.savefig(P/'freq.png')
