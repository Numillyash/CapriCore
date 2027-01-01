from metrics import *
from dsp import timbre
def compact(x,times=None):
 z,t,h,v,mask=frames(x)
 if times is not None:mask=np.logical_or.reduce([(t>=a)&(t<b) for a,b in times])
 z=z[mask];z=z/(z[:,25:400].sum(axis=1,keepdims=True)+1e-14)
 a=z.mean(0)
 e=z[:,70:390]
 delta=db(e)-db(nd.gaussian_filter1d(e,16,axis=-1))
 return np.r_[np.median(h[mask]),np.median(v[mask]),np.median(np.percentile(delta,85,axis=1)-np.percentile(delta,15,axis=1)),np.median(delta),bands(a),np.argmax(envdb(a)[250:365])*10+2500]
def show(n,v,tar):
 cost=np.mean(abs(v[4:18]-tar[4:18]))
 print(n,round(cost,2),v[:4].round(2),v[-1],(v[4:-1]-tar[4:-1]).round(1),flush=True)
if __name__=='__main__':
 org=read(ori);x=read(fx)
 tar=compact(org);vowel=compact(org,TA)
 show('org',tar,tar);show('org.A',vowel,vowel)
 for args in [(0,0,0,0),(.074,0,0,1),(.074,.17,.32,1),(.085,.35,.47,1),(.105,.47,.6,1),(.09,.26,.56,1)]:
  y=timbre(x,*args)
  show(str(args),compact(y),tar);show('A',compact(y,TQ),vowel)
