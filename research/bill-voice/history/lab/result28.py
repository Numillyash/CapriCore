import json,glob,zipfile,numpy as np
from pathlib import Path
src=zipfile.ZipFile('upload/Bill-Control27-uypeca9p.zip')
d=json.loads(src.read('stats.json'))['episodes']
def met(x):
 if x is None:return [np.nan]*11
 v=x['detune'];a=x['lags'];b=np.array(x['hz4']);c=a['1003']
 return [v['d40'],v['pos'],v['neg'],a['271'][10],c[10],c[10]-np.mean(c[:5]+c[-5:]),b[21]-.5*(b[17]+b[25]),b[32]-.5*(b[28]+b[36]),x['db'],x.get('periodic',0),x.get('pitch_proxy',0)]
def pack(eps):
 rows=[x for e in eps for x in d[e]['items']]
 labels=np.array([v['id'] for v in rows]);st=np.array([v['start'] for v in rows])/1000
 M,S=[np.array([met(i[k]) for i in rows]) for k in ['mid','side']]
 return labels,st,M,S
ep=list(d)
if __name__=='__main__':
 for e in ep:
  l,t,m,s=pack([e]);print(e)
  for tp in [l>0,l==0]:
   for k,h in [('m',m),('s',s),('ms',m-s)]:
    sel=tp&(m[:,8]>-65 if k=='m'else s[:,8]>-65)
    a=h[sel];print(k,len(a),np.round(np.median(a,0)[:9],4),sum(a[:,0]>.025),sum(a[:,4]<-.015))
  if e=='S01E19':
   for j in np.flatnonzero(((l==0)&(m[:,0]>.025))|((l>0)&(m[:,0]<.025))|(l==8)):print(l[j],t[j],np.round(m[j,[0,1,2,8,9,10]],3),s[j,0])
  if e in ep[1:3]:
   for j in np.flatnonzero(l>0):print(l[j],np.round(m[j,[4,5,6,7,8]],3),np.round(s[j,[4,5,6,7,8]],3))
