from lab import *
import shutil,base64,re
out=Path('/mnt/data')
src=Path('t46/player.html').read_text()
a=src.split('<main>')[0].replace('Билл • 46','Билл • 50')
core=src[src.index('function decode('):src.index('function select(')].replace('decode(mode)','curr.slice')
files={'ref':'ref','prev':'old','new':'K','dry':12,'oldsrc':1,'solo':'G0'}
data=encoded({k:read(v) for k,v in files.items()})
spans={'ref':[.17,.97,2.638,3.98,5.115,7.85],'prev':[0,.865,2.423,3.62,4.732,7.331708333333333],'new':[0,.934,2.654,3.89,5.01,7.943125],'dry':[0,.957,2.72,3.959,5.075,7.6],'oldsrc':[0,.709,2.185,3.30,4.45,6.4],'solo':[0,.934,2.654,3.89,5.01,7.943125]}
for k,v in files.items():
 if k!='ref':spans[k][-1]=len(read(v))/S
old=Path('t47/ui.txt').read_text()
head=old[:old.index('<article><h2>')].replace('/&nbsp; 47','/&nbsp; 50').replace('42029 · №130','42017 · №130').replace('Остальные версии и голос без многоголосия','Ещё две контрольные записи')
body="""<article><h2>Что изменил новый дубль</h2>
<p>Из 20 генераций выбран цельный дубль №12. Послушай «так что я всех разом и уничтожу». В старом дубле голос к концу опускается, в новом Билл срывается на крик. В версии 50 на последнем слове сохранена исходная высота ведущего голоса.</p>
<details><summary>Посмотреть спектрограммы финала</summary>
<div id="scroll"><img id="pic" src="data:image/png;base64,__PIC__" alt="Спектрограммы финала в двух исходных дублях Qwen, версии 50 и оригинале. Голубые точки показывают шаг гармоник."></div>
<p>По горизонтали показано время от начала «так что» в каждой записи. Шкала яркости общая. Окно 40 мс, шаг 5 мс. Голубые точки показывают оценку шага гармоник в звонких фрагментах. В оригинале есть звуки сцены, а в обработанной версии слышны несколько голосов, поэтому отдельные точки могут приходиться на другой слой.</p></details>
<details><summary>Обработка и контрольные записи</summary>
<p>«Дубль №12» и «Дубль №1» дают сравнение двух исходных генераций Qwen A при выровненной громкости. У них разные сиды и пунктуация. В старом тексте было «и уничтожу!», в новом «и... уничтожу!». Изменения подачи могут зависеть от обоих факторов.</p>
<p>Ведущий голос скорректирован по высоте и длительности отдельных звуков. На участке до крика частоты формант подняты примерно на 5%. Два дополнительных слоя смещены на +0,76 и −3 полутона. На согласных и в самом конце их уровень снижен. Также применены эквализация, компрессия, лёгкое насыщение и короткая реверберация. В обработанную запись не подмешивался звук из серии.</p>
<p>Коррекция привязана к этой реплике. Записи в плеере выровнены примерно до −22,5 LUFS. Всё воспроизводится локально.</p></details></article>
<p id="err" role="alert"></p></main>
<script>
const data=__DATA__, $=x=>document.getElementById(x),sr=24000;
const names={ref:['Оригинал','Из серии'],prev:['Версия 49','Сид 42029'],new:['Версия 50','Сид 42017'],dry:['Дубль №12','Без эффектов'],oldsrc:['Дубль №1','Основа версии 49'],solo:['Ведущий голос','До сведения']};
const descr={ref:'Фрагмент из серии. В финале на голос накладываются звуки сцены.',prev:'Предыдущая версия. Пауза перед «уничтожу» добавлена при монтаже.',new:'Дубль №12 с многоголосием. Высота крика сохранилась из исходной генерации.',dry:'Чистый выход Qwen A. Уже здесь слышен скачок высоты на «уничтожу».',oldsrc:'Генерация с сидом 42029. Последнее слово произнесено заметно ниже.',solo:'Дубль №12 после правки ритма, высоты и акцентов. Дополнительные голоса отключены.'};
"""
tail=old[old.index('let ctx,src'):].replace("mode='nB',other='nB'","mode='new',other='new'").replace("['ref','46B','nA','nB']","['ref','prev','new','dry']").replace("['dry','44','45','46A','46C','nlead']","['oldsrc','solo']")
tail=re.sub('const spans=k=>.*','const spans=k=>('+json.dumps(spans)+')[k];',tail).replace('a=i?ends[i-1]:0','a=i?ends[i-1]:ends[0]').replace('__COMMON__',core)
fig,axes=plt.subplots(4,1,figsize=(10,7.6),layout='constrained',facecolor='#111925')
for ax,(k,label) in zip(axes,[('oldsrc','Дубль №1   /   42029'),('dry','Дубль №12   /   42017'),('new','Версия 50'),('ref','Оригинал из серии')]):
 s,e=spans[k][-2:]
 x=gain(read(files[k]))[round(s*S):round(e*S)]
 f,t,z=signal.stft(x,S,nperseg=960,noverlap=840,nfft=2400)
 ax.imshow(db(abs(z[:300])**2),extent=[0,t[-1],0,3],aspect='auto',origin='lower',cmap='inferno',vmin=-75,vmax=-26,interpolation='bilinear')
 t,h,u,w,e=marks(x)
 ax.scatter(t[u],h[u]/1000,s=2.2,c='#70f7f4',linewidth=0)
 ax.set_xlim(0,3.0);ax.set_xticks(np.arange(0,3.1,.25));ax.set_yticks([.5,1,2,3])
 ax.set_title(label,loc='left',color='#d4e5f7',fontsize=12,fontweight='bold')
 ax.set_facecolor('#111925');ax.set_ylabel('кГц',color='#bdd3ed')
 ax.grid(alpha=.12);ax.tick_params(colors='#bdd3ed',labelsize=9)
 for j in ax.spines.values():j.set_visible(False)
axes[-1].set_xlabel('Время от начала фрагмента, с',color='#bdd3ed')
fig.savefig(T/'chart.png',dpi=123)
img=base64.b64encode((T/'chart.png').read_bytes()).decode()
head=head.replace('</style>', '''#part{height:46px;padding:0 12px;line-height:1.35}summary{display:block;color:var(--mint)}summary:before{content:'+';display:inline-block;width:20px}details[open] summary:before{content:'−'}@media(max-width:500px){#part{font-size:14px;padding:0 4px}} </style>''')
exec(Path('t50/patch.txt').read_text())
html=a+head+body.replace('__PIC__',img)+tail
(out/'Bill-Compare50.html').write_text(fill(html,data))
shutil.copyfile(T/'K.wav',out/'Bill-50.wav')
for k,v in files.items():
 x=gain(read(v));print(k,len(x)/S,round(loudness(x),3),round(abs(x).max(),3));assert spans[k][-1]<=len(x)/S+1.e-6
