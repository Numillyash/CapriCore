from look import *
b=np.load('stretch.npz')
l=[(u.rsplit('-',1)[0],int(u.rsplit('-',1)[1])) for u in b['labels']];r=[b[str(i)] for i in range(len(l))]
def cond(k,g):return (k[0]=='RU' and k[1]-1 in g) if type(g)!=str else k[0]==g
if __name__=='__main__':
 for g in groups+['rusmid','engmid','russide','new','old','new-D']:
  rr=[x for k,x in zip(l,r) if cond(k,g)]
  if not rr:continue
  t=np.concatenate(rr);print(g if type(g)==str else g[0],len(t))
  for j in [0,2]:
   v=t[:,j];p=v.mean(0);v1=np.maximum(0,v-.25).sum(0)/len(v)
   print(j,peaks(p,4,3,step=5,fac=1000),peaks(v1,4,4,step=5,fac=1000), np.round(p[::15],3))
