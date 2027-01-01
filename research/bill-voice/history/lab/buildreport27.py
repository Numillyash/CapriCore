from fview import *
from recho import AC
from pathlib import Path
import matplotlib.pyplot as plt,base64
from PIL import Image
v=np.load('hz.npy')[:,1:,0,60:].mean(1)
d=u[:,1,3,80]-u[:,1,3,40]
sets=[groups[0],np.r_[groups[1],groups[2]],groups[4],np.arange(214,226)]
labs=['S01E19  ·  33 фрагмента','S02E15 и S02E17  ·  15','Группа Б  ·  102','Qwen без эффекта  ·  12']
bg='#101820';fg='#f3f6f7';dim='#b7c8d6';mint='#67e2c5';gold='#ffc070'
plt.rcParams.update({'text.color':fg,'axes.labelcolor':dim,'xtick.color':dim,'ytick.color':dim,'font.family':'DejaVu Sans','font.size':10})
fig,axs=plt.subplots(1,2,figsize=(11,6.45),dpi=140,facecolor=bg)
fig.subplots_adjust(left=.077,right=.965,top=.795,bottom=.455,wspace=.22)
fig.text(.046,.931,'След близкого по высоте дубля',size=20,weight='bold')
fig.text(.046,.876,'Сходство деталей спектра при сдвиге вверх. Цвет показывает корреляцию, время отсчитано от нижней частоты.',size=10,color=dim)
for j,(ax,g) in enumerate(zip(axs,sets)):
 y=getcurve(u[g,1].mean(0))
 ax.imshow(y[8:29,73:101].T,extent=(-51,75,25,81),aspect='auto',origin='lower',interpolation='bilinear',cmap='inferno',vmin=-.015,vmax=.065)
 ax.set_title(labs[j],loc='left',size=12,color=mint if j==0 else fg,pad=10)
 ax.set_yticks([30,40,50,60,70,80]);ax.set_xticks([-48,-24,0,18,36,54,72]);ax.set_xlabel('Сдвиг по времени, мс')
 if not j:ax.set_ylabel('Интервал, центы')
 ax.axvline(0,c=fg,ls=':',alpha=.55)
 ax.scatter([18],[40],s=215,edgecolors=mint,facecolors='none',lw=1.6)
 for sp in ax.spines.values():sp.set_visible(False)
fig.text(.047,.334,'Насколько сильнее верхний слой проявляется с запозданием',size=12,weight='bold')
a=fig.add_axes([.32,.100,.64,.19],facecolor=bg)
for j,g in enumerate(sets):
 a.text(-.034,3-j,labs[j],transform=a.get_yaxis_transform(),ha='right',va='center',color=mint if j==0 else dim,fontsize=10)
 a.scatter(d[g],3-j+np.random.default_rng(j).uniform(-.20,.20,len(g)),s=20,alpha=.84 if j<2 else .5,color=[mint,gold,'#a9b5ce','#ad9fee'][j],edgecolors='none')
a.set_xticks([-.02,0,.025,.05,.075,.1],['−0,02','0','0,025','0,05','0,075','0,10']);a.set_xlim(-.032,.107);a.set_yticks([]);a.grid(axis='x',alpha=.15);a.axvline(.025,color=gold,lw=1,ls='--')
for sp in a.spines.values():sp.set_visible(False)
fig.text(.047,.017,'Точка — одна запись. По горизонтали показана разница корреляций на +18 и −18 мс при интервале 40 центов.',color=dim,fontsize=9)
fig.savefig('poster.png')
def encode(b):return base64.b64encode(b).decode()
def data(i,x,lab):
 audio=io.BytesIO();wav.write(audio,24000,(x*min(.88/abs(x).max(),.08/np.std(x))*32767).astype('<i2'))
 f,t,z=s.stft(x/np.std(x),24000,nperseg=1536,noverlap=1416,nfft=1536)
 mat=np.clip((20*np.log10(abs(z[:512])+1e-10)+56)/50,0,1)
 im=Image.fromarray(np.uint8(255*mat[::-1])).resize((min(1060,len(t)),165))
 im.putpalette(plt.get_cmap('magma')(np.arange(256),bytes=True)[:,:3].tobytes())
 b=io.BytesIO();im.save(b,format='PNG')
 return dict(lab=lab,i=int(ids[i]),ep=c[ids[i]-1]['episode'],tx=man[ids[i]-1]['text'],a=encode(audio.getvalue()),spec=encode(b.getvalue()),d=float(d[i]),p=float(u[i,1,3,80]),r=float(u[i,1,3,40]),y=getcurve(u[i,1])[8:29,73:101].round(5).tolist(),ac11=float(AC[i,271]),ac=float(AC[i,1003]),c=float(c[i]['C300']) if i<150 else None,hz=v[i].round(5).tolist())
arr=[data(j,raw(j+1),'№'+str(j+1)) for j in idx]
for i in [210,211,212]:arr.append(data(i,read(q,str(ty[i])+'.wav'),'№8 · '+str(ty[i])[-1]))
p=Path('ui27').read_text().replace('DATA_JSON',json.dumps(arr,ensure_ascii=False,separators=(',',':'))).replace('POSTER_PNG',encode(Path('poster.png').read_bytes()))
Path('/mnt/data/Bill-Audit27.html').write_text(p)
