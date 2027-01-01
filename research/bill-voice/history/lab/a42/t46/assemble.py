from render import *
from utility import *
p=Path('t46')
D=Path('/mnt/data')
def get(k):
    return {v:sf.read(p/'wav'/f'{k}-{v}.wav')[0] for v in ['dry','44','45','46A','46B','46C','wet']}
def join(xs):
    a=[]
    for i,x in enumerate(xs):
        n=int(.007*S);x=x.copy()
        x[:n]*=np.linspace(0,1,n);x[-n:]*=np.linspace(1,0,n)
        if i:a.append(np.zeros(round(S*(.16 if i==1 else .08))))
        a.append(x)
    return np.concatenate(a)
ks=['stress','pause','turn']
q=[get(k) for k in ks]
scales=[rms(t['dry']) for t in q]
out={v:join([t[v]*.045/a for a,t in zip(scales,q)]) for v in q[0]}
for v,x in out.items():
    print(v,round(len(x)/S,2),round(loudness(gain(x)),2),flush=True)
    sf.write(p/('Qwen-'+v+'.wav'),gain(x),S,subtype='PCM_24')
shutil.copyfile(p/'Qwen-46B.wav',D/'Bill-46B.wav')
meta=json.load(open('Bill-Turbo39/data.json'))['items']
text=json.load(open('plan.json'))['text']
groups=[dict(name='Qwen A · 10 секунд',by='Qwen A · 42029',text=' '.join(text[k] for k in ks),note='Три дубля подряд. Чтобы сравнить эффект на тех же словах, нажми A во время речи.',audio=encoded(out))]
ten=get('10');ten['ref']=sf.read('Bill-Bench40/q/10-target.wav')[0]
groups.append(dict(name='№10 · Помни, реальность…',by='Qwen 1.7B RU · 2106',text=meta['10']['text'],note='Цельный синтез из опыта 24, ещё без адаптера A. Кнопка «Из серии» включает оригинал с тем же текстом.',audio=encoded(ten)))
el=get('110');el['ref']=sf.read('Bill-Turbo39/a/110.wav')[0]
groups.append(dict(name='№110 · Есть лишь одна проблемка…',by='Дубляж · 8,29 с',text=meta['110']['text'],note='Проверка на непрерывной записи. За основу взята версия с частично снятым эффектом. Это голос из серии с остаточным фоном. Сравнение с оригиналом синхронное.',audio=encoded(el)))
(D/'Bill-Compare46.html').write_text(fill((p/'player.html').read_text(),groups))
