from match28 import *
import matplotlib.pyplot as plt
bg='#101820';fg='#f3f6f7';dim='#b7c8d6';mint='#67e2c5';gold='#ffc070'
plt.rcParams.update({'text.color':fg,'axes.labelcolor':dim,'xtick.color':dim,'ytick.color':dim,'font.family':'DejaVu Sans','font.size':10})
fig,axs=plt.subplots(1,2,figsize=(11,4.35),dpi=140,facecolor=bg)
fig.subplots_adjust(left=.085,right=.97,top=.75,bottom=.18,wspace=.31)
fig.text(.032,.907,'Два разных признака обработки',size=18,weight='bold')
for ax in axs:
 ax.set_facecolor(bg);ax.grid(alpha=.12);ax.set_axisbelow(True)
 for sp in ax.spines.values():sp.set_visible(False)
ax=axs[0]
l,t,m,s=pack(ep[:1])
reviewed=np.array([bool(v) for e,i,v in rows(ep[:1])])
for sel,col,sz,name in [((l==0)&~reviewed,dim,18,'Контроль'),((l==0)&reviewed,gold,48,'Архив 02'),(l>0,mint,24,'Билл')]:
 ax.scatter(m[sel,1],m[sel,0],color=col,s=sz,alpha=.84,label=name,edgecolor=bg,linewidth=.4)
ax.axhline(.025,color=gold,lw=1,ls='--');ax.axvline(.025,color=gold,lw=1,ls='--')
ax.set_xlabel('Совпадение на +40 центах через 18 мс');ax.set_ylabel('Разность D40')
ax.set_title('S01E19  /  близкий дубль',fontsize=12,loc='left',pad=8)
ax.annotate('19:24',(.06482,.06572),xytext=(.073,.052),fontsize=9,color=gold,arrowprops=dict(arrowstyle='-',color=gold))
ax.legend(loc='upper left',fontsize=8,frameon=False)
ax=axs[1]
l,t,m,s=pack(ep[1:3])
for sel,col,sz,name in [((l==0)&(s[:,8]>-65),dim,15,'Контроль'),(l>0,mint,33,'Билл')]:
 ax.scatter(m[sel,4],s[sel,4],color=col,s=sz,alpha=.82,label=name,edgecolor=bg,linewidth=.4)
ax.axhline(0,color=gold,lw=1,ls='--');ax.axvline(-.015,color=gold,lw=1,ls='--')
ax.set_xlabel('Корреляция в сумме каналов');ax.set_ylabel('Корреляция в разности каналов')
ax.set_title('S02E15 и S02E17  /  41,79 мс',fontsize=12,loc='left',pad=8)
ax.legend(loc='lower left',fontsize=8,frameon=False)
fig.text(.03,.022,'Каждая точка — один фрагмент. Пунктир показывает ориентиры, выбранные для описания этого набора.',color=dim,fontsize=9)
fig.savefig('chart28.png')
