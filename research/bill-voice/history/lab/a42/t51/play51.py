from build import *
import shutil,base64,re
out=Path('/mnt/data')
src=Path('t46/player.html').read_text()
a=src.split('<main>')[0].replace('Билл • 46','Билл • 51')
core=src[src.index('function decode('):src.index('function select(')].replace('decode(mode)','curr.slice')
files={'ref':read('ref'),'prev':read('K'),'new':vv('g'),'dry':read(12)}
data=encoded(files)
spans={'ref':[.205,1.138,2.638,5.115,6.792,7.85],'prev':[0,.987,2.676,5.01,6.64,7.943125],'new':[0,.982,2.544,4.948,6.645,7.95825],'dry':[0,.996,2.72,5.075,6.57,7.6]}
for k,v in files.items():
 if k!='ref':spans[k][-1]=len(v)/S
old=Path('t47/ui.txt').read_text()
head=old[:old.index('<article><h2>')].replace('/&nbsp; 47','/&nbsp; 51').replace('42029 · №130','42017 · №130')
head=re.sub('<details>.*?</details>','',head)
head=re.sub('<footer>.*?</footer>','<footer>Пробел — запуск и пауза. Клавиши 1–4 переключают записи с сохранением примерной позиции. A — переход к оригиналу и обратно.</footer>',head)
head=head.replace('И при этом здесь все…','И при этом здесь все, кто для меня опасен').replace('Кто для меня опасен</option>','Так что я всех разом и…</option>').replace('Так что я всех разом и уничтожу!</option>','Уничтожу!</option>')
body="""<article><h2>Где меняется интонация</h2>
<p>Послушай «здесь все, кто для меня опасен». В версии 50 на «все» голос поднимается почти так же высоко, как на ударном слоге «опасен». В версии 51 голос сначала опускается, а потом резко идёт вверх. Обе версии собраны из одного дубля Qwen.</p>
<details><summary>Посмотреть высоту голоса по слогам</summary>
<div id="scroll"><img id="pic" src="data:image/png;base64,__PIC__" alt="Оценка высоты на трёх гласных в оригинале и двух версиях синтеза."></div>
<p>Для каждой гласной показана медиана оценки шага гармоник в звонких фрагментах. В многоголосой записи алгоритм иногда захватывает соседний голос. Точки показывают направление интонации, точное значение высоты голоса актёра по ним определить нельзя.</p></details>
<details><summary>Что ещё изменилось</summary>
<p>В версии 51 чуть короче звучит конец «руки», дольше тянется «и» перед последним словом, пауза после «и» увеличена с 85 до 168 мс в ведущей дорожке. Эхо и дополнительные голоса частично заполняют её. На крике сохранена исходная высота, добавлена лёгкая хрипотца.</p>
<p>В синтезе нет фрагментов звуковой дорожки из серии. Громкость записей выровнена примерно до −22,5 LUFS. Все записи встроены в плеер.</p></details></article>
<p id="err" role="alert"></p></main>
<script>
const data=__DATA__, $=x=>document.getElementById(x),sr=24000;
const names={ref:['Оригинал','1 · Из серии'],prev:['Версия 50','2 · Было'],new:['Версия 51','3 · Акценты'],dry:['Дубль №12','4 · Без эффектов']};
const descr={ref:'Оригинальная дорожка из серии. На последнем слове слышен фон сцены.',prev:'Версия 50 с более высоким ударением на «все» и короткой паузой перед криком.',new:'В центре фразы сильнее выделено «для меня опасен». Перед криком стало больше паузы.',dry:'Qwen A, сид 42017. Исходная генерация для обеих версий с выровненной громкостью.'};
"""
tail=old[old.index('let ctx,src'):].replace("mode='nB',other='nB'","mode='new',other='new'").replace("['ref','46B','nA','nB']","['ref','prev','new','dry']").replace("['dry','44','45','46A','46C','nlead']","[]")
tail=re.sub('const spans=k=>.*','const spans=k=>('+json.dumps(spans)+')[k];',tail).replace('a=i?ends[i-1]:0','a=i?ends[i-1]:ends[0]').replace('__COMMON__',core).replace("if(e.code==='KeyA')","if('1234'.includes(e.key))select(Object.keys(data)[Number(e.key)-1]);if(e.code==='KeyA')")
fig,ax=plt.subplots(figsize=(8,3.8),layout='constrained',facecolor='#111925')
L=[('ref','Оригинал','#ffca76',[(3.91,4.036),(4.44,4.58),(4.708,4.798)]),('prev','Версия 50','#bdabff',[(3.75,3.87),(4.31,4.46),(4.656,4.765)]),('new','Версия 51','#83e3d1',[(3.756,3.87),(4.302,4.42),(4.60,4.71)])]
for i,(k,label,color,segs) in enumerate(L):
 t,h,u,w,e=marks(files[k])
 vals=[int(np.median(h[(t>=s)&(t<b)&u])) for s,b in segs]
 print(k,vals,flush=True)
 bx=np.arange(3)+.235*(i-1)
 ax.vlines(bx,280,vals,color=color,alpha=.64,linewidth=3)
 ax.scatter(bx,vals,s=60,c=color,label=label)
 for xx,v in zip(bx,vals):ax.text(xx,v+7,str(v),color=color,ha='center',fontsize=11)
ax.set_xticks(np.arange(3),['все','ме-НЯ','о-ПА-сен'])
ax.tick_params(colors='#bdd3ed',labelsize=11);ax.set_ylim(280,510);ax.set_xlim(-.55,2.55)
ax.set_yticks([300,350,400,450]);ax.set_ylabel('Гц',color='#bdd3ed')
ax.set_facecolor('#111925');ax.grid(axis='y',alpha=.14);ax.legend(loc='upper left',ncol=3,frameon=False,labelcolor='#e0edff',fontsize=11)
for j in ax.spines.values():j.set_visible(False)
fig.savefig('t51/chart.png',dpi=145)
img=base64.b64encode(Path('t51/chart.png').read_bytes()).decode()
head=head.replace('</style>', '''#part{height:46px;padding:0 12px;line-height:1.35}summary{display:block;color:var(--mint)}summary:before{content:'+';display:inline-block;width:20px}details[open] summary:before{content:'−'}@media(max-width:500px){#part,.selectWrap #segName{font-size:13px}} </style>''')
exec(Path('t50/patch.txt').read_text())
html=a+head+body.replace('__PIC__',img)+tail
(out/'Bill-Compare51.html').write_text(fill(html,data))
shutil.copyfile(dst/'g.wav',out/'Bill-51.wav')
for k,v in files.items():
 x=gain(v);print(k,len(x)/S,round(loudness(x),3),round(abs(x).max(),3));assert spans[k][-1]<=len(x)/S+1.e-6
