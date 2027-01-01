from report import *
u=np.load('follow.npy')
def getcurve(a):
 return np.concatenate([a[...,1:,::-1][...,::-1,:],a],axis=-2)
def maximum(x,lo=25,hi=55):
 ix,j=np.unravel_index(x[:,60+lo//2:60+hi//2].argmax(),(x.shape[0],hi//2-lo//2))
 return ((ix-16)*6,(j+lo//2)*2,round(float(x[ix,60+lo//2+j]),3))
if __name__=='__main__':
 for g in groups[:6]+groups[6:]+[[210],[212]]:
  v=getcurve(u[g].mean(0))
  print(ty[g[0]],ids[g[0]],*[maximum(x) for x in v])
  if g[0] in [0,50,33]:print(np.round(v[1,10:26,80]*1000).astype(int))
 d=u[:,1,4,80]-u[:,1,4,40]
 for g in groups[:5]+[np.arange(214,226)]:
  print(g[0],np.round(np.percentile(d[g],[0,10,50,90,100]),4),sum(d[g]>.01),sum(d[g]>.015))
 print('weak',np.where(d[:33]<.015)[0]+1)
