from result28 import *
from review28 import items,iz
def rows(ep):
 for e in ep:
  for i in d[e]['items']:
   other=[v for v in items if v['id'].startswith(e) and i['start']<v['to_ms'] and i['end']>v['from_ms']]
   yield e,i,other
if __name__=='__main__':
 for e in ep:
  l,t,m,s=pack([e]);h=np.array([bool(v) for _,i,v in rows([e])])
  print(e,[(t[i],v[0]['id'],v[0]['tag']) for i,(_,a,v) in enumerate(rows([e])) if not a['id'] and v])
  a=(l==0)&~h
  b=a&(s[:,8]>-65)
  print(sum(a),sum((m[:,0]>.025)&a),sum((m[:,0]>.025)&(m[:,1]>.025)&a),sum(b),sum(b&(m[:,4]<-.015)&(s[:,4]>0)))
  if e=='S01E19':
   for j in np.flatnonzero((l==0)&(m[:,0]>.025)):
    print(int(t[j]),[x[2][:35] for x in json.loads(iz.read(e+'.json'))['subtitles'][0]['cues'] if x[0]<t[j]*1000+3200 and x[1]>t[j]*1000])
