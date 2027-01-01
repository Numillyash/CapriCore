from lag28 import *
a=np.load('level28.npy')
groups=[np.arange(33),np.arange(33,48),np.arange(51,54),*[np.arange(54+i,len(a),6) for i in range(6)]]
for g in groups:
 t=a[g].mean(0);v=(t[0]-t[1])[:,9:15].sum(1)
 for b in [v[1:],v[:1]]:
  x=b.sum(0); print(np.round(x@np.arange(-31,32,2)/x.sum(),1),np.round((x.reshape(-1,4).sum(1)/x.sum())*100).astype(int),end=' ')
 print()
