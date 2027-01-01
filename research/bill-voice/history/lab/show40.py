from report import *
x=np.load('narrow.npy')
if __name__=='__main__':
 for g in groups[:3]+[groups[4]]+groups[5:]+[np.array([j]) for j in [210,212]]:
  v=x[g].mean(0);w=v[1:4].mean(0)
  print(ty[g[0]],ids[g[0]],'offset',[(r[0,75:85].argmax()+15)*2 for r in v],np.round(v[:,0,80]*1000).astype(int))
  print('  ',np.round(w[:6,80]*1000).astype(int),np.round(w[:6,40]*1000).astype(int))
