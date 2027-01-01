from recho import *
import matplotlib.pyplot as plt
fig,axs=plt.subplots(3,1,figsize=(14,7),layout='constrained')
for ax,g in zip(axs,groups[:3]):
 p=P[g,1];d=(p-nd.gaussian_filter1d(p,9,axis=1))*8.686
 ax.plot(np.arange(d.shape[1])*5,d.mean(0));ax.set_xlim(0,10000);ax.set_xticks(np.arange(0,10001,500));ax.grid(alpha=.2)
 print(g[0],peaks(-d.mean(0),12,30,1900,5,d=12))
fig.savefig('eq.png')
