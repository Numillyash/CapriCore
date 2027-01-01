from eval import *
import base64,io,soundfile as sf,zipfile,html
from pathlib import Path
w=get('features43');ws=get('fx/small')
peaks=get('peaks');wp=get('peaks43')
out=Path('/mnt/data')
def wave(path):
 y,s=sf.read(path)
 y*=min(.965/max(abs(y)),.07/np.sqrt(np.mean(y*y)))
 buf=io.BytesIO()
 sf.write(buf,y,s,format='WAV',subtype='PCM_16')
 return 'data:audio/wav;base64,'+base64.b64encode(buf.getvalue()).decode()
allrows={}
for k,m in rows.items():
 allrows[k]=dict(wav=wave(k+'.wav'),sec=m['seconds'],hz=m['medianHz'],sim=m['sim'][0],ref=m['sim'][3],p=peaks[k][0],txt=b[k]['text'],base=a[k]['text'],gaps=m['pause'])
for k,m in w.items():
 allrows[k.replace('qwen-A','fx')]=dict(wav=wave('fx/'+k+'.wav'),sec=m['seconds'],hz=m['medianHz'],sim=float(profiles[0]@m['emb']),ref=float(profiles[4]@m['emb']),p=wp[k][0],txt=ws[k]['text'],base='',gaps=m['pause'])
allrows['reference']=dict(wav=wave('Bill-Turbo39/a/34.wav'),sec=d['a34']['seconds'],hz=d['a34']['medianHz'],sim=float(profiles[0]@em('a34')),ref=1,p=peaks['a34'][0],txt=plan['text']['34'],base='',gaps=[])
template="""<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Билл • голос 42 / 43</title>
<style>
*{box-sizing:border-box}html{background:#10141c;color:#f4f4f6;font:16px/1.53 system-ui}body{max-width:1070px;margin:auto;padding:36px 4% 72px}header,.tag{font:bold 12px monospace;letter-spacing:1.6px;color:#ffdb78}h1{font-size:clamp(34px,5.1vw,56px);line-height:1.07;letter-spacing:-.04em;margin:19px 0}h2{font-size:25px;margin-top:30px;line-height:1.25}h3{margin:0 0 6px;font-size:17px}p{color:#c3ceda;max-width:850px;margin:12px 0}strong{color:#fff}b{color:#92e0d9}section,article{background:#1b2331;border-radius:20px;padding:22px;margin-top:22px}button,select{border:1px solid #495869;background:#222d3e;color:white;font:inherit;font-weight:540;border-radius:10px;padding:9px 13px;cursor:pointer;max-width:100%}button.active{background:#ffdf87;color:#161510;border-color:#ffdf87}select{font-size:15px;min-width:110px}label,small{font-size:13px;color:#aebdcb}button:hover,select:hover{border-color:white}.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-block:12px}audio{display:block;width:100%;margin:16px 0;height:44px}#line{font-size:21px;color:#fff;line-height:1.35;margin:16px 0 21px}#detail{color:#b4c6db;font-size:15px}#detail p{margin:6px 0}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:13px}article{margin:0;padding:17px}.bar{height:6px;background:#354256;border-radius:8px;margin:10px 0;overflow:hidden}.bar i{display:block;height:100%;background:#83d8ca}summary{cursor:pointer;color:#ffda8a;font-weight:630}details{margin-top:20px}hr{border:0;border-top:1px solid #354354;margin:27px 0}#title{font-weight:700;color:#ffda8a}#player{background:#1b2331}.note{border-left:3px solid #ffdb78;padding-left:14px}#ab{color:#88e3d8}@media(max-width:500px){section{padding:14px}button,select{font-size:14px;padding:8px 10px}#line{font-size:18px}}
</style></head>
<body><header>БИЛЛ ШИФР &nbsp; / &nbsp; 42 + 43 &nbsp; / &nbsp; ЛОКАЛЬНЫЙ ТЕСТ</header>
<h1>Голос, ритм и второй слой</h1>
<p>Для новых реплик я выбрал <b>Qwen A</b>. Он сохранил разборчивость базового Qwen и чаще приближался к профилю исходных записей. Chatterbox C даёт более высокое сходство по ECAPA, но чаще искажает слова.</p>
<section id="player"><div class="tag">ПЛЕЕР СРАВНЕНИЯ</div>
<div class="row"><label for="phrase">Фраза</label><select id="phrase"><option value="turn">Сначала он смеялся…</option><option value="pause">Погоди…</option><option value="stress">Серьёзно?</option><option value="34">Так-так-так!</option></select><label for="seed">Seed</label><select id="seed"><option>42017</option><option selected>42029</option><option>42053</option></select></div>
<p id="line"></p><div id="variants" class="row"></div>
<div class="row"><span id="title"></span><button id="ab">Переключить до / после</button></div>
<audio id="sound" controls preload="metadata"></audio>
<small>Между Qwen A и версией с эффектом сохраняется позиция. Выбор другой генерации запускает её с начала, если звук уже играл. Громкость копий выровнена.</small>
<div id="detail"></div><details><summary>Расшифровки</summary><p id="asr1"></p><p id="asr2"></p></details></section>
<h2>Что удалось вернуть в опыте №43</h2>
<p>В группе B из предыдущей разметки 23 исходные записи с заметным многоголосием. Их медианный P300 равен <b>0,0502</b>. На 12 синтезах Qwen A исходное значение было <b>−0,0015</b>. После добавления второго слоя оно стало <b>0,0476</b>.</p>
<p>Второй слой опущен на три полутона. Коэффициент 0,095 применяется до дополнительного ослабления на согласных, вдохах и паузах. Рабочая полоса 120–5600 Гц. Преднамеренной задержки нет. Это проверяемая приближённая обработка. Порядок студийных эффектов из сериала неизвестен.</p>
<p>На девяти новых записях медиана P300 выросла с 0,0030 до 0,0468. У всех 12 пар длина одинакова, количество ошибок Whisper Small в каждой паре сохранилось, границы пауз изменились максимум на 5 мс. Среднее сходство ECAPA по новым фразам изменилось с 0,530 до 0,532. Прирост слишком мал, чтобы считать голос более похожим на актёра.</p>
<h2>Три новых текста · девять записей на вариант</h2>
<p>Полоска показывает среднее косинусное сходство с профилем A по шкале от 0 до 1. Ошибки указаны на 69 слов, включая повторы с разными seed. Одинаковое число ошибок может скрывать разные слова.</p>
<div class="stats">CARDS</div>
<h2>Где осталась проблема</h2>
<p class="note">На контрольной фразе №34 у базового Qwen все три раза виден перерыв около 0,30–0,35 с после вступления. У Qwen A такой перерыв сохранился только при 42017. При 42029 пороговых пауз нет, при 42053 перерыв наступил позже. Для сравнения выбери «Так-так-так!» и переключай seed.</p>
<p>В начале «Погоди» Qwen A выдержал паузу после первого слова во всех трёх дублях. Оба распознавателя часто пишут «шопот» вместо «шёпот». Орфография автоматической расшифровки сама по себе не доказывает дефект произношения.</p>
<details><summary>Проверки, ограничения и все 60 генераций</summary>
<p>По 12 файлов на вариант. Во всём наборе по 96 слов на вариант, включая №34. Число ошибок Whisper Base / Small у Qwen без обучения — 9 / 4, Qwen A — 11 / 4, Chatterbox без обучения — 32 / 15, Chatterbox A — 40 / 22, Chatterbox C — 30 / 14. Расшифровки без текстовой подсказки, регистр, пунктуация и различие е/ё при подсчёте игнорировались.</p>
<p>Исходные тексты, три seed и 60 WAV прошли проверку комплектности. Сверены SHA-256 по двум журналам и заголовки всех WAV. Группа B акустической разметки и вариант датасета B — разные понятия. Профиль A рассчитан как нормированное среднее ECAPA-TDNN по 29 исходным фразам обучения. По двум записям вне обучения №3 и №108 разница Qwen A с базой скромнее, 0,489 против 0,482. На №34 против той же записи оригинала среднее 0,341 против 0,356. Результат ограничен тремя новыми текстами.</p>
<p>P300 вычислен тем же способом, что в №33. Он измеряет локальный пик корреляции между спектральными деталями на расстоянии 300 центов относительно соседних смещений. Сам по себе не указывает, какой голос был основным. Для эффекта проверено 12 сочетаний задержки и уровня, затем снижен уровень и исключена добавочная задержка. На выбор влияли результаты всего набора. Проверка характеристики на нём не независима.</p>
<p>Высота оценена через Praat в диапазоне 90–600 Гц. На многоголосии и фоне возможны ошибки на октаву. Границы пауз рассчитаны по RMS в окнах 20 мс с шагом 5 мс, порог на 30 дБ ниже 95-го перцентиля, минимальный провал 120 мс. Сходство ECAPA зависит от содержания, темпа и шума. Ни одна из метрик не измеряет субъективное впечатление.</p></details>
<hr><small>Bill-Results42-7cef5536.zip · все звуковые примеры встроены · автономное воспроизведение</small>
<script>
const data=DATA, texts=TEXTS, names={'qwen-base':'Qwen · база','qwen-A':'Qwen A',fx:'Qwen A + эффект','mtl-base':'Chatterbox · база','mtl-A':'Chatterbox A','mtl-C':'Chatterbox C',reference:'Оригинал №34'};
const el=x=>document.getElementById(x), audio=el('sound');
let now='fx', rev=0;
function fmt(x,n=3){return x.toFixed(n).replace('.',',')}
function change(v,position=false){
 const play=!audio.paused, mark=position?audio.currentTime:0, token=++rev;
 const t=el('phrase').value;
 if(t!=='34'&&v==='reference')v='fx';
 const row=data[v==='reference'?v:v+'-'+t+'-'+el('seed').value];
 now=v;audio.pause();audio.src=row.wav;
 audio.onloadedmetadata=()=>{if(token!==rev)return;if(mark>0&&mark<audio.duration-.02)audio.currentTime=mark;if(play)audio.play().catch(()=>{});};
 el('variants').replaceChildren();el('line').textContent=texts[t];el('title').textContent=names[v];
 for(let k of Object.keys(names)){
 if(k==='reference'&&t!=='34')continue;
 const btn=document.createElement('button');btn.className=v===k?'active':'';btn.textContent=names[k];btn.setAttribute('aria-pressed',String(v===k));
 btn.onclick=()=>change(k,['fx','qwen-A'].includes(k)&&['fx','qwen-A'].includes(now));el('variants').append(btn);}
 el('detail').textContent=fmt(row.sec,2)+' с  ·  '+Math.round(row.hz)+' Гц  ·  ECAPA '+fmt(row.sim)+'  ·  P300 '+fmt(row.p,4)+'  ·  '+(row.gaps.length?'Паузы '+row.gaps.map(([a,b])=>fmt(a,3)+'–'+fmt(b,3)+' с').join(' / '):'Пауз от 120 мс нет');
 el('asr1').textContent=(v==='reference'?'Текст из разметки — ':'Whisper Small — ')+row.txt;el('asr2').textContent=row.base?'Whisper Base — '+row.base:'';
}
el('ab').onclick=()=>change(now==='fx'?'qwen-A':'fx',now==='fx'||now==='qwen-A');
el('phrase').onchange=el('seed').onchange=()=>change(now);change('fx');
</script></body></html>"""
cards=''
for arm,label in zip(arms,['Qwen · база','Qwen A','Chatterbox · база','Chatterbox A','Chatterbox C']):
 rr=[rows[arm+'-'+i] for i in order[3:]]
 score=np.mean([r['sim'][0]for r in rr])
 e1=sum(t['err']for t in rr);e2=sum(t['err2']for t in rr)
 cards+=f'<article><h3>{label}</h3><div class="bar"><i style="width:{score*100:.2f}%"></i></div><b>ECAPA {score:.3f}</b><br>Whisper Base · {e1} / 69<br>Whisper Small · {e2} / 69</article>'.replace('0.','0,').replace('width:5'+'0,','width:50.')
page=template.replace('CARDS',cards).replace('TEXTS',json.dumps(plan['text'],ensure_ascii=False)).replace('DATA',json.dumps(allrows,ensure_ascii=False).replace('</','<\\/'))
(out/'Bill-Analysis42.html').write_text(page,'utf8')
