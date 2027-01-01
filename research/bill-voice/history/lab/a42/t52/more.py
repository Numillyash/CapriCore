from p52 import *
for n in [42,94,35]:
 for j in ('target','new'):
  y,s=sf.read('Bill-Bench40/q/'+str(n)+'-'+j+'.wav')
  print(n,j,len(y)/s,s)
  if s!=S:y=signal.resample_poly(y,S,s)
  save(('src' if j=='new' else 'ref')+str(n),y)
  t,h,u,w,e=marks(y)
  print(' '.join(('%3d'%np.median(h[v]) if np.sum(v)>2 else '---') for v in [(t>=a)&(t<a+.1)&u for a in np.arange(0,len(y)/S,.1)]))
vis(['ref94','src94','ref42','src42','ref35','src35'],'next')
