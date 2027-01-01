from bench29 import *
import matplotlib.pyplot as plt
plt.rcParams.update({'text.color':'#ecf2f4','axes.facecolor':'#101b25','figure.facecolor':'#101b25','xtick.color':'#b8c5cb','ytick.color':'#b8c5cb','axes.labelcolor':'#cbd7dd','axes.spines.top':False,'axes.spines.right':False,'axes.spines.left':False,'axes.spines.bottom':False,'font.size':12})
fig,axs=plt.subplots(2,1,figsize=(11,4.7),dpi=125,layout='constrained')
X=np.load("full29.npy")
for j,ax in enumerate(axs):
 a=np.median(X[:,j+4],0)
 ax.plot(np.arange(5500)/48,a[:5500],lw=.65,color='#7393ab')
 v=np.array(lags[j])
 ax.scatter(v/48,a[v],c='#ffb96a' if not j else '#57dbcc',s=24)
 ax.set(xlim=(15,112),ylim=(-.064,.066),xticks=np.arange(20,111,10))
 ax.set_ylabel('Корреляция')
 ax.axhline(0,color='#b5c2c7',lw=.5)
 ax.set_title(['Левый канал раньше правого','Правый канал раньше левого'][j],loc='left',size=13)
 for k in v[1::2]:
  ax.text(k/48,a[k]+(.009 if a[k]>0 else -.013),('%.2f'%(k/48)).replace('.',','),ha='center',size=10)
axs[1].set_xlabel('Задержка, мс')
fig.savefig('lags29.png')
