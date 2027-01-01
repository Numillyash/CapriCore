from test53 import *
from utility import *
import json,re
from pathlib import Path
src=Path('t52/export.py').read_text()
exec(src[src.index('rows=['):src.index('cases=[]')])
atten={'tak':5,'door':8,'why':7,'hush':9,'94':2}
cases=[];clips=[]
notes=['Сравни три «так» и переход к «Ты невероятно настойчив». Высота и ритм ведущего голоса те же, что в версии 52.',
'В «из всех дверей» убавлены оба голоса и отражения. Ударения на «всех» и «эту» сохранены.',
'В центре внимания «вдруг замолчал» и тихий переход к «догадайся». Паузы оставлены как в версии 52.',
'Самое сильное ослабление дублей. Особенно хорошо слышно на последних двух слогах «шёпот».',
'Контрольная реплика до обучения LoRA. Здесь только слегка убавлены два дополнительных голоса.']
for j,(k,title,phrase,source,note,raw,wet,ref) in enumerate(rows):
 def read53(prefix):
  return sf.read('t53/'+prefix+k+'.wav')[0]
 sounds={'mix':read53('f'),'old':old(k),'voice':get('lead'+k)}
 if ref:sounds['ref']=get('srcref' if k=='tak' else 'ref94')
 marks={}
 for name,x in sounds.items():
  ends=[0]+(ref if name=='ref' else wet)+[len(x)/S]
  assert np.all(np.diff(ends)>0) and np.isfinite(x).all()
  marks[name]=ends
  assert abs(loudness(x)+22.5)<.2 and abs(x).max()<.96
 assert len(sounds['mix'])==len(sounds['old'])==len(sounds['voice'])
 more={'less':read53('e'),'more':read53('n')}
 if j==0:
  part=[trim(sounds['ref'],.31,1.77),trim(sounds['old'],0,1.46),trim(sounds['mix'],0,1.46)]
  mini=np.r_[gain(part[0]),silence(.17),gain(part[1]),silence(.17),gain(part[2])]
  more['mini']=mini
  sf.write('t53/quick.wav',mini,24000,subtype='PCM_24')
 cases.append(dict(title=title,text=phrase,source=source,note=notes[j],cut=atten[k],audio=encoded(sounds),extra=encoded(more),points=marks))
 x=sounds['mix'].copy()
 x[:120]*=np.linspace(0,1,120);x[-290:]*=np.linspace(1,0,290)
 clips.extend([x,silence(.31)])
final=np.concatenate(clips[:-1])
dst=Path('/mnt/data')
sf.write(dst/'Bill-53.wav',final,S,subtype='PCM_24')
print(len(final)/S,loudness(final),abs(final).max())
html=Path('t52/template.html').read_text()
html=html.replace('Билл • Пять реплик','Билл • Сведение 53').replace('&nbsp; 52</b>','&nbsp; 53</b>')
html=html.replace('С эффектами</button><button data-mode="voice">Ведущий голос</button><button data-mode="raw">Чистый Qwen','Версия 53</button><button data-mode="old">Версия 52</button><button data-mode="voice">Ведущий голос')
html=html.replace('</style>',"""#quick{margin:14px 0 0;text-align:left;background:#1a3033;border-color:#345d5f;color:var(--mint);padding:9px 13px;font-size:14px;width:100%;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
#quick small{font-size:13px}#quick[aria-pressed=true]{border-color:var(--mint)}#quick em{color:var(--gold);font-style:normal}
#db{font-variant-numeric:tabular-nums;color:var(--gold)}.control{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;margin-top:18px;border-top:1px solid #354153;padding-top:16px}
#levels{display:flex;gap:5px}#levels button{padding:7px 12px;font-size:14px}#levels [aria-pressed=true]{color:var(--mint);border-color:var(--mint);background:#193433}
#note{margin-top:12px;padding-top:0;border:none}#track{height:63px}h1{min-height:0}footer{margin-bottom:20px}#quick:focus-visible{outline:2px solid var(--mint)}
@media(max-width:670px){#levels{width:100%}#levels button{flex:1;padding:8px 3px}#quick{justify-content:center}#track{height:48px}#modes button{font-size:14px}}
</style>""")
html=html.replace('<aside id="refmsg">','''<button id="quick" aria-pressed="false"><span>▶ Сравнить «Так-так-так» за 5 секунд</span><small><span>Из серии</span> → <span>52</span> → <span>53</span></small></button><aside id="refmsg">''')
html=html.replace('<p id="note">','''<div class="control"><small>Дубли относительно 52 &nbsp; <b id="db"></b></small><div id="levels"><button data-l="less">Тише</button><button data-l="mix">Как в WAV</button><button data-l="more">Громче</button></div></div><p id="note">''')
html=re.sub('<footer>.*?</footer>','''<footer>1 — версия 53, 2 — версия 52, 3 — ведущий голос, 4 — оригинал, если он есть. Пробел — пуск и пауза. Стрелки переключают реплики. Записи выровнены примерно до −22,5 LUFS.<br><br>Кнопки «Тише» и «Громче» меняют только уровень двух дублей и их отражений в версии 53. Для каждой фразы настройка хранится до закрытия страницы. В коротком сравнении звучит вариант из WAV.</footer>''',html)
html=html.replace("['mix','voice','raw','ref']","['mix','old','voice','ref']")
html=html.replace("function pcm(){let id=idx+mode;if(!mem[id]){let str=atob(data[idx].audio[mode])","""const level=data.map(()=> 'mix');
function pcm(){let k=mode==='mix'?level[idx]:mode;let id=idx+k;if(!mem[id]){let str=atob(data[idx].audio[k]||data[idx].extra[k])""")
html=html.replace('function paint(){','''function indicator(t){
 let isMini=mode==='mini';$('quick').setAttribute('aria-pressed',isMini);
 $('quick').firstElementChild.textContent=isMini?'■ Завершить сравнение':'▶ Сравнить «Так-так-так» за 5 секунд';
 Array.from($('quick').querySelectorAll('small span')).forEach((el,i)=>el.style.color=isMini&&Math.min(2,Math.floor(t/1.63))===i?'#ffcb78':'');
}
function paint(){''').replace("u.clearRect","indicator(t);u.clearRect")
html=html.replace("mode=r.audio[m]?m:'mix'","mode=(r.audio[m]||(m==='mini'&&idx===0))?m:'mix'")
html=html.replace("$('source').textContent=r.source;", """$('quick').hidden=idx!==0;
 let reduction=r.cut+({less:3,mix:0,more:-2})[level[idx]];
 $('db').textContent=mode==='mix'?(reduction?'−'+reduction+' дБ':'0 дБ'):mode==='old'?'0 дБ':'—';
 for (let b of document.querySelectorAll('[data-l]'))b.setAttribute('aria-pressed',mode==='mix'&&b.dataset.l===level[idx]);
 $('source').textContent=r.source;""")
html=html.replace("let a=r.points[mode],b=r.points[m]","if(mode==='mini'){load(idx,m);if(active)play();return}let a=r.points[mode],b=r.points[m]")
html=html.replace("$('prev').onclick", """$('quick').onclick=()=>{let on=mode==='mini';cut();auto(false);$('loop').checked=false;load(0,on?'mix':'mini');if(!on)play()};
for(let b of document.querySelectorAll('[data-l]'))b.onclick=()=>{level[idx]=b.dataset.l;if(mode!=='mix'){select('mix');return}let active=!!src;cut();auto(false);load(idx,'mix',pos);if(active)play()};
$('prev').onclick""")
html=html.replace("else{auto(false);if($('loop').checked)play();else paint()}","else{auto(false);if($('loop').checked)play();else if(mode==='mini')load(0,'mix');else paint()}")
(dst/'Bill-Compare53.html').write_text(fill(html,cases))
