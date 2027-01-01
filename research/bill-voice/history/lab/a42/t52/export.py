from setup import *
from utility import *
import base64, json
from pathlib import Path
out=Path('/mnt/data')
rows=[
('tak','Настойчивый парень','Так-так-так! Ты невероятно настойчив, парень. Снимаю шляпу!','Qwen A · опыт 41 · №34','Три «так» и ударение в «настойчив». Сравни, как голос спускается на слове «парень».',[.368,.681,1.357,2.34,2.8,3.376,3.925],[.425,.786,1.56,2.535,3.036,3.564,4.14],[.757,1.161,1.856,2.909,3.379,3.814,4.338]),
('door','Из всех дверей','Серьёзно? Из всех дверей ты выбрал именно эту!','Qwen A · сид 42029','Выделены «всех» и «эту». На «именно» голос на мгновение становится тише.',[1.012,1.272,1.673,2.044,2.48,2.794],[1.074,1.346,1.777,2.154,2.617,2.96],None),
('why','Догадайся почему','Сначала он смеялся, а потом вдруг замолчал. Догадайся почему.','Qwen A · сид 42017','Ударение на «вдруг», затем пауза перед «Догадайся». К концу голос опускается.',[.675,1.41,2.077,2.392,3.201,3.833],[.735,1.466,2.178,2.543,3.427,4.087],None),
('hush','Этот шёпот','Погоди. Ты ведь слышал этот шёпот?','Qwen A · сид 42053','Пауза после «Погоди» и спад громкости в конце вопроса. В исходном дубле обычная речь.',[.96,1.361,1.783,2.025],[1.01,1.392,1.852,2.098],None),
('94','Наверное','Спокойно, они ничего не чувствуют! Наверное.','Qwen RU 1.7B · опыт 24 · №94','Отдельный контроль. Этот дубль сделан до обучения адаптера A. Сравни главный акцент и короткое «Наверное» после паузы.',[.714,1.126,1.43,2.035],[.771,1.24,1.568,2.374],[.615,1.05,1.476,2.299])]
cases=[]
clips=[]
for k,title,phrase,source,note,raw,wet,ref in rows:
 sounds={'mix':get('m94' if k=='94' else 'r'+k),'voice':get('lead'+k),'raw':get('src'+k)}
 if ref:sounds['ref']=get('srcref' if k=='tak' else 'ref94')
 marks={}
 for name,x in sounds.items():
  ends=[0]+(ref if name=='ref' else raw if name=='raw' else wet)+[len(x)/S]
  assert np.all(np.diff(ends)>0) and np.isfinite(x).all()
  marks[name]=ends
  assert abs(loudness(x)+22.5)<.2 and abs(x).max()<.96
 cases.append(dict(title=title,text=phrase,source=source,note=note,audio=encoded(sounds),points=marks))
 print(title,round(sum(map(len,clips))/S,3),round(len(sounds['mix'])/S,3))
 x=sounds['mix'].copy()
 x[:120]*=np.linspace(0,1,120);x[-290:]*=np.linspace(1,0,290)
 clips.extend([x,silence(.31)])
final=np.concatenate(clips[:-1])
sf.write(out/'Bill-52.wav',final,S,subtype='PCM_24')
print(len(final)/S,loudness(final),abs(final).max())
html=Path('t52/template.html').read_text()
(out/'Bill-Compare52.html').write_text(fill(html,cases))
