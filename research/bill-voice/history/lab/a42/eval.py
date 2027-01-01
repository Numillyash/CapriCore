from pathlib import Path
import numpy as np,json,hashlib,itertools
def get(n):return json.load(open(n+'.json'))
a=get('asr');b=get('small');d=get('features');plan=get('plan');audio={**get('mtl'),**get('qwen')};meta=get('Bill-Turbo39/data')
def em(k):return np.array(d[k]['emb'])
def avg(keys):
 u=np.mean([em(x) for x in keys],axis=0)
 return u/np.linalg.norm(u)
profiles=[avg([v+str(i) for i in meta['splits']['A']]) for v in ['a','b']]+[em('b8'),em('a34'),avg(['a3','a108']),avg(['b3','b108'])]
assert len(d)==125 and len(a)==len(audio)==len(list(Path('.').glob('*.wav')))==60
arms=['qwen-base','qwen-A','mtl-base','mtl-A','mtl-C']
order=[t+'-'+str(n) for t in plan['text'] for n in plan['seeds']]
assert len(set(e['sha'] for k,e in d.items() if '-' in k))==60
rows={}
for arm in arms:
 for i in order:
  k=arm+'-'+i
  assert d[k]['sha']==audio[k]['hash']==a[k]['hash']
  r={kk:vv for kk,vv in d[k].items() if kk not in ('sha','emb')}
  r.update(sim=(np.array(profiles)@em(k)).tolist(),err=a[k]['errors'],err2=b.get(k,{}).get('errors',-1),words=a[k]['words'])
  rows[k]=r
def tab():
 for arm in arms:
  r=[rows[arm+'-'+i] for i in order];x=np.array([v['sim'] for v in r]);vs=np.array([rows[arm.split('-')[0]+'-base-'+i]['sim'] for i in order])
  print(arm,'errors', [(sum(t['err'] for t in r[j:j+3]),sum(t['err2'] for t in r[j:j+3]))for j in range(0,12,3)])
  print('ECAPA',x[:3,[0,3]].mean(0).round(3),x[3:].mean(0).round(3),'wins new',np.sum(x[3:]>vs[3:],axis=0))
  for j,t in enumerate(plan['text']):
   q=r[j*3:j*3+3]
   print(t,np.round(x[j*3:j*3+3,0],3),np.round([m['seconds']for m in q],2),np.round([m['medianHz']for m in q]).astype(int),[len(m['pause']) for m in q])
 print('ref',d['a34']['seconds'],d['a34']['medianHz'])
 Path('summary.json').write_text(json.dumps(rows,ensure_ascii=False))
if __name__=='__main__':tab()
