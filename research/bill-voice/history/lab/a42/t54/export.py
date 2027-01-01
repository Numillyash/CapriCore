from adjust import *
from utility import *
import re
src=Path('t52/export.py').read_text()
exec(src[src.index('rows=['):src.index('cases=[]')])
cases=[];clips=[]
notes=['В версии 54 дубли на 1 дБ громче, чем в 53. «Громче» точно повторяет одноимённую настройку из 53.',
'Сведение сохранено из версии 53. Акценты на «всех» и «эту».',
'Сведение сохранено из версии 53. Ударение на «вдруг», затем пауза перед «догадайся».',
'Сведение сохранено из версии 53. После «Погоди» есть пауза, в конце вопроса голос становится тише.',
'Верхний дубль тише на 6 дБ, нижний на 7 дБ. Меньше эха, реверберации и искажений. Вариант «Выше» приподнимает голос на «они ничего не чувствуют» и усиливает акцент в конце. Он есть только в плеере.']
def read(p):return sf.read(p+'.wav')[0]
for j,(k,title,phrase,source,note,raw,wet,ref) in enumerate(rows):
 def read53(prefix):return read('t53/'+prefix+k)
 new=read('t54/midtak') if not j else read('t54/a1') if j==4 else read53('f')
 sounds={'mix':new,'voice':get('lead'+k)}
 extra={'less':read53('e'),'more':read53('n')}
 levels=['−3 дБ','0 дБ','+2 дБ']
 if ref:
  sounds['old']=read53('f')
  sounds['ref']=get('srcref' if k=='tak' else 'ref94')
  if j==4:
   sounds['alt']=read('t54/alt1')
   extra={'less':adjust(11,1,.37,.09,.08,.72),'more':adjust(6,1,.37,.09,.08,.72)}
   levels=['−9 / −10 дБ','−6 / −7 дБ','−4 / −5 дБ']
   part=[sounds[q] for q in ['ref','old','mix']]
  else:
   levels=['0 дБ','+1 дБ','+2 дБ']
   extra['less']=read53('f')
   part=[trim(sounds['ref'],.31,1.77),trim(sounds['old'],0,1.46),trim(new,0,1.46)]
  mini=np.r_[gain(part[0]),silence(.17),gain(part[1]),silence(.17),gain(part[2])]
  extra['mini']=mini
  write('short'+k,mini)
 marks={}
 for name,x in sounds.items():
  ends=[0]+(ref if name=='ref' else wet)+[len(x)/S]
  assert np.all(np.diff(ends)>0) and np.isfinite(x).all()
  marks[name]=ends
  assert abs(loudness(x)+22.5)<.2 and abs(x).max()<.96
  if name!='ref':assert len(x)==len(new)
 cases.append(dict(title=title,text=phrase,source=source,note=notes[j],levels=levels,audio=encoded(sounds),extra=encoded(extra),points=marks))
 x=new.copy()
 x[:120]*=np.linspace(0,1,120);x[-290:]*=np.linspace(1,0,290)
 clips.extend([x,silence(.31)])
final=np.concatenate(clips[:-1])
dst=Path('/mnt/data')
sf.write(dst/'Bill-54.wav',final,S,subtype='PCM_24')
print(len(final)/S,loudness(final),abs(final).max())
assert abs(loudness(final)+22.5)<.2
prev=read('/mnt/data/Bill-53')
assert np.array_equal(prev[len(clips[0]):-len(clips[-2])],read('/mnt/data/Bill-54')[len(clips[0]):-len(clips[-2])])
oldcode=Path('t53/export.py').read_text()
exec(oldcode[oldcode.index("html=Path("):oldcode.index("(dst/'Bill-Compare53")])
html=html.replace('Сведение 53','Сведение 54').replace('&nbsp; 53</b>','&nbsp; 54</b>').replace('Версия 53</button>','Версия 54</button>').replace('Версия 52</button>','Версия 53</button><button data-mode="alt">Выше</button>').replace('Дубли относительно 52','Дубли к версии 53').replace('<span>52</span> → <span>53</span>', '<span>53</span> → <span>54</span>')
html=html.replace("isMini?'■ Завершить сравнение':'▶ Сравнить «Так-так-так» за 5 секунд'","isMini?'■ Завершить сравнение':idx===4?'▶ Сравнить всю фразу за 11 секунд':'▶ Сравнить «Так-так-так» за 5 секунд'").replace('Math.floor(t/1.63)','idx===4?(t<3.48?0:t<7.08325?1:2):Math.floor(t/1.63)')
html=html.replace("m==='mini'&&idx===0","m==='mini'&&r.extra.mini").replace("$('quick').hidden=idx!==0;","$('quick').hidden=!r.extra.mini;")
html=html[:html.index(' let reduction=')]+""" $('db').textContent=mode==='mix'?r.levels[['less','mix','more'].indexOf(level[idx])]:mode==='old'?'0 дБ':mode==='alt'?r.levels[1]:'—';
 """+html[html.index("for (let b of document.querySelectorAll('[data-l]"):]
html=html.replace("load(0,on?'mix':'mini')","load(idx,on?'mix':'mini')").replace("mode==='mini')load(0,'mix')","mode==='mini')load(idx,'mix')").replace("window.onresize=wave;load(0,'mix')","window.onresize=wave;load(4,'mix')").replace("load(n,mode);","load(n,mode==='mini'?'mix':mode);")
html=re.sub('<footer>.*?</footer>','''<footer>1 — версия 54, 2 — версия 53, 3 — ведущий голос, 4 — оригинал. Пробел — пуск и пауза. Стрелки переключают реплики. В репликах 2–4 обе версии совпадают.<br><br>«Тише» и «Громче» меняют только дубли и их эхо в версии 54. Для пятой указаны два уровня — верхний и нижний дубль. В быстром сравнении всегда звучит основной микс. Громкость записей около −22,5 LUFS.</footer>''',html)
html=html.replace('</style>','''#modes button{padding-inline:10px}#modes [data-mode=alt][aria-pressed=true]{color:var(--gold)} #note{line-height:1.55} @media(max-width:670px){#modes button{min-width:0}#modes [data-mode=ref]{grid-column:span 2}} </style>''')
html=html.replace('window.onresize=wave;', "window.onresize=()=>{wave();let nav=$('lines');if(nav.scrollWidth>nav.clientWidth)nav.scrollLeft=nav.children[idx].offsetLeft-nav.offsetLeft-16};")
(dst/'Bill-Compare54.html').write_text(fill(html,cases))
