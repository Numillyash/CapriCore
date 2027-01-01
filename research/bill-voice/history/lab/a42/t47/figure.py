from mix47 import *
plt.rcParams.update({'text.color':'#eef3fc','axes.labelcolor':'#cbd5e1','axes.edgecolor':'#273445','xtick.color':'#bfc9dc','ytick.color':'#bfc9dc','font.size':11,'axes.facecolor':'#0d131e','figure.facecolor':'#111923'})
fig=plt.figure(figsize=(11.5,9.3))
gs=fig.add_gridspec(4,1,height_ratios=[1,1,1,1.3],hspace=.62,left=.085,right=.958,top=.92,bottom=.08)
fig.text(.085,.97,'№130   /   «Круг работает…»',fontsize=18,weight='bold',va='center')
u=fig.add_subplot(gs[3,0])
for i,(k,name,c,sl) in enumerate([('ref','Оригинал','#76e0d1',refs),('46B','46Б','#fcbe68',segs),('nB','47Б','#c1adff',warp(segs))]):
 ax=fig.add_subplot(gs[i,0]);x=gain(inp(k))
 f,t,z=st(x)
 ax.imshow(z,extent=(0,t[-1],0,12),origin='lower',aspect='auto',cmap='inferno',interpolation='bilinear',vmin=-75,vmax=-26)
 ax.set_ylim(0,5);ax.set_xlim(0,8.35);ax.set_ylabel('кГц');ax.set_yticks([1,2,3,4,5]);ax.set_xticks(np.arange(0,8.1,.5))
 ax.set_title(name,loc='left',color=c,fontsize=12,weight='bold')
 ax.set_title(('%.2f с'% (len(x)/S)).replace('.',','),loc='right',color=c,fontsize=11)
 for j in [2,6]:
  a,b=sl[j];ax.axvspan(a,b,color=c,lw=1,alpha=.16);ax.text((a+b)/2,4.35,['руки','разом'][j==6],ha='center',color='white',fontsize=9,bbox=dict(facecolor='#141c29',alpha=.9,edgecolor='none',pad=1.5))
 v=sub(x,sl)
 u.plot(np.arange(8),v,color=c,lw=2,marker=['o','s','D'][i],mfc='none' if i==0 else c,ms=10 if i==0 else 5,label=name)
u.set_title('Медиана шага гармоник в восьми фрагментах',loc='left',weight='bold',fontsize=12,pad=12)
u.set_xticks(np.arange(8),['Круг…','только если','взяться\nза руки','И при этом…','кто для меня\nопасен','так что я…','разом','и уничтожу'])
u.set_ylim(215,478);u.set_yticks(np.arange(250,451,50));u.grid(alpha=.12);u.set_ylabel('Гц');u.legend(loc='lower left',ncol=3,frameon=False,fontsize=10)
fig.savefig(P/'spectra.png',dpi=123)
from PIL import Image
im=Image.open(P/'spectra.png')
im.resize((820,663)).save(P/'check.png')
