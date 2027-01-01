from smcheck import *
import matplotlib.pyplot as plt
fig,axs=plt.subplots(2,3,figsize=(11,5),layout='constrained')
for j in [0,1]:
 for k in range(3):
  for g in [groups[0],groups[1],groups[4],np.arange(214,226)]:
   a=nd.gaussian_filter1d(y[g,1,k,j].mean(0),2)
   axs[j,k].plot(np.arange(1,181),a/(1.e-10+a.max()),label=str(g[0]))
  axs[j,k].legend(fontsize=8);axs[j,k].grid(alpha=.3)
fig.savefig('check27.png')
