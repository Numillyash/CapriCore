from report import *
import matplotlib.pyplot as plt
b=np.load('near40.npy')
fig,axs=plt.subplots(3,4,figsize=(12,7),layout='constrained')
for k in range(12):
 ax=axs[k%3,k//3]
 for g in groups[:2]+[groups[4],np.arange(214,226)]:
  y=b[g,k].mean(0)
  ax.plot(np.arange(100)*2,y,label=str(g[0]))
 ax.grid(alpha=.3);ax.set_ylim(-.12,.09);ax.set_xlim(16,120)
fig.savefig('near.png')
