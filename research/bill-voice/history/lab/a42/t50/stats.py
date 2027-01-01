from lab import *
def desc(k,a,b):
 x=read(k);tt,h,u,w,e=marks(x);e-=np.percentile(e,95)
 f,t,z=easy(x)
 print(k)
 for s in np.arange(a,b,.02):
  i=np.argmin(abs(tt-s));m=z[np.argmin(abs(t-s))]
  print('%.2f %3d/%2d %d %d'%(s,h[i] if u[i] else 0,e[i],10*np.argmax(m[:510]),int(db((m[500:].sum()+1e-10)/(m[:500].sum()+1e-10)))),end=' | ')
 print()
if __name__=='__main__':
 for k,a,b in [(12,6.32,7.53),(10,1.44,1.93),(12,4.92,5.25),(12,2.52,2.83)]:desc(k,a,b)
 print('edges',edges)
 for k in ['ref','old',12,10,9,2]:
  x=read(k)
  if k=='ref':x=x[4400:159600]
  f,t,z=easy(x); e=z[:,20:520].sum(1)
  mask=(e>np.percentile(e,95)*.05)&(z[:,510:].sum(1)<e*.35)
  z=z[mask];z/=z[:,20:520].sum(1,keepdims=True)
  c=db(np.stack([z[:,a//10:b//10].sum(axis=1) for a,b in zip(edges,edges[1:])]).mean(1))
  if k=='ref':ref=c
  print(k,(c-ref).round(1))
