from lag28 import *
a=np.load('lag28.npz');n=a['n'];b=a['out']
groups=[np.arange(33),np.arange(33,48),np.arange(51,54),*[np.arange(54+i,len(n),6) for i in range(6)]]
for g in groups:
 rr=b[g].mean(0)
 print(n[g[0]],np.round(rr[2].reshape(-1,60).mean(1)*1000,2),'max', np.argmax(rr[2][440:])+140)
