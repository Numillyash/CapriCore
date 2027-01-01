from mix import *
import sys
def measures(x,cut=6.54):
 x=gain(x[:int(cut*S)])
 z,t0,h0,v0,mask=frames(x)
 gr=z[mask,70:390];delta=db(gr)-db(nd.gaussian_filter1d(gr,16,axis=-1))
 con=np.median(np.percentile(delta,85,axis=1)-np.percentile(delta,15,axis=1))
 f,t,z=easy(x); e=z[:,20:520].sum(1)
 mask=(e>np.percentile(e,95)*.05)&(z[:,510:].sum(1)<e*.35)
 z=z[mask];z/=z[:,20:520].sum(1,keepdims=True)
 c=db(np.stack([z[:,a//10:b//10].sum(axis=1) for a,b in zip(edges,edges[1:])]).mean(1))
 v=ratio(x)*1000
 a=v[68:86].mean()-.5*(v[43:57].mean()+v[100:114].mean())
 b=v[292:309].mean()-.5*(v[264:279].mean()+v[325:340].mean())
 return c,np.array([con,a,b])
if __name__=='__main__':
 print(edges[:-1])
 for k in ['ref','old','12']+sys.argv[1:]:
  x=read(k); y=x[int(.2*S):] if k=='ref' else x
  c,metric=measures(y,6.35 if k=='ref' else 6.54 if k!='old' else 6.05)
  if k=='ref':ref=c
  print(k,metric.round(2),'%.2f'%abs(c-ref).mean(),(c-ref).round(1))
