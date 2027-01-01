from report import *
import matplotlib.pyplot as plt
H=np.load('harm.npz');a=H['a'];mm=H['m']
fig,axes=plt.subplots(2,5,figsize=(14,6),layout='constrained')
for t,g in enumerate([groups[j] for j in [0,1,2,4,6]]):
 print(g[0],np.median(mm[g],0))
 for j in range(2):
  v=a[g,j].mean(0);v/=v.max(1)[:,None]
  ax=axes[j,t];ax.imshow(v,aspect='auto',origin='lower',extent=(-250,250,.5,13.5),vmin=.13,vmax=.95,cmap='magma')
  ax.set_title(str(g[0])+' '+['Hz','ct'][j])
fig.savefig('hh.png')
