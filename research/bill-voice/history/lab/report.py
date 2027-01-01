from look import *
D=np.load('scout.npz');R=D['r'];P=D['s'];ty=D['typ'];ids=D['id']
for name in ['new-D','new','rusmid','engmid','russide','rus­edge'.replace('­','')]:
 groups.append(np.flatnonzero((ty==name)&(np.isin(ids,idx+1) if name.startswith(('rus','eng')) else True)))
if __name__=='__main__':
 for g in groups:
  v=R[g].mean(0)
  print(ty[g[0]],ids[g[0]],len(g),'cep',peaks(abs(v[0]),6,36,1900,1/24,1000),'ACHz',peaks(v[-1],5,5,280,5,1000))
  print('  ',peaks(v[1]-nd.gaussian_filter1d(v[1],12),5,30,1900,1/24,1000),peaks(v[3]-nd.gaussian_filter1d(v[3],12),5,30,1900,1/24,1000))
