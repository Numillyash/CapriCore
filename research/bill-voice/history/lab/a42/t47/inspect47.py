from track import *
from ratios import ratio
from utility import *
from lag import lag
from t46.render import voices,rms,band,power
P=Path('t47')
def inp(name):
 f='t46/ref130.flac' if name=='ref' else (P/'in'/(name+'.wav') if (P/'in'/(name+'.wav')).exists() else P/(name+'.wav'))
 x,s=sf.read(f);assert s==24000 and x.ndim==1 and np.isfinite(x).all()
 return x
def marks(x):
 t,h,w,e=tracking(x);u=(w>=3.15)&(e>=np.percentile(e,95)-19)
 return t,h,u,w,e
def details(x):
 t,h,u,w,e=marks(x);v=ratio(x)*1000
 a=v[68:86].mean()-.5*(v[43:57].mean()+v[100:114].mean())
 r=lag(x);f=ltas(x);z,t0,h0,v0,mask=frames(x)
 gr=z[mask,70:390];delta=db(gr)-db(nd.gaussian_filter1d(gr,16,axis=-1))
 con=np.median(np.percentile(delta,85,axis=1)-np.percentile(delta,15,axis=1))
 return np.r_[len(x)/S,loudness(x),np.max(abs(x)),a,r[0,0],(r[0,3]-r[1,3]),con,np.percentile(h[u],[15,50,85]),db(f[315:390].sum()),db(f[430:490].sum())]
def inspect():
 fig,axes=plt.subplots(3,1,figsize=(15,8.5),layout='constrained')
 for ax,n in zip(axes,['ref','dry','46B']):
  x=gain(inp(n));f,t,y=st(x)
  ax.imshow(y,extent=[0,t[-1],0,12000],aspect='auto',origin='lower',cmap='inferno',vmin=-75,vmax=-26)
  t,h,u,w,e=marks(x);ax.scatter(t[u],h[u],s=1,c='cyan')
  ax.set_ylim(0,6000);ax.set_xticks(np.arange(0,len(x)/S,.25));ax.tick_params(labelsize=8);ax.set_ylabel(n)
 fig.savefig(P/'vis.png',dpi=97)
if __name__=='__main__':
 inspect()
 for n in ['ref','dry','44','45','46A','46B','46C','wet']:
  x=inp(n)
  print(n,details(x).round(3),flush=True)
 x=inp('dry');o=voices(x)
 for k in ['44','45','46A','46B','46C','wet']:
  print('delta',k,round(np.corrcoef(inp(k),o[k])[0,1],6),flush=True)
