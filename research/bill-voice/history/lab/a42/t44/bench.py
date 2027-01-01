from pathlib import Path
import numpy as np,json,soundfile as sf,hashlib
from scipy import signal,ndimage as nd
import parselmouth as pm
from fx43 import peak
P=Path('t44')
meta=json.load(open('qwen.json'))
def env(x):
 z=nd.uniform_filter1d(x*x,size=480,mode='constant')
 return 10*np.log10(1e-12+np.maximum(0,z[240:-239:120]))
def gaps(e):
 active=np.flatnonzero(e>=np.percentile(e,95)-30)
 return [(int(a+2)*5,int(b+2)*5) for a,b in zip(active,active[1:]) if b-a>24]
def voiced(x):
 p=pm.Sound(x,24000).to_pitch_ac(time_step=.005,pitch_floor=90,pitch_ceiling=600)
 h=p.selected_array['frequency']
 v=np.flatnonzero((h>0)&(p.selected_array['strength']>.64))
 return [(a[0],a[-1]+1) for a in np.split(np.rint((p.xs()[v]-.01)/.005).astype(int),np.where(np.diff(v)>1)[0]+1) if len(a)>=26]
def rises(e,regions):
 return [int(i+lo) for lo,hi in regions for i in signal.find_peaks(nd.gaussian_filter1d(e[lo:hi],2),distance=9,prominence=5)[0]]
stats={};regions={}
for f in sorted(Path('fx').glob('*.npy')):
 k=f.stem
 src=Path(k+'.wav')
 assert hashlib.sha256(src.read_bytes()).hexdigest()==meta[k]['hash']
 x,s=sf.read(src)
 y=np.load(f)
 assert s==24000 and len(y)==len(x)
 original=sf.read('fx/'+k+'.wav')[0]
 v=voiced(x)
 regions[k]=[list(map(int,r)) for r in v]
 for mult in [0,1,3,5,8,12]:
  z=x+.095*mult*y
  z*=min(.965/max(abs(z)), np.linalg.norm(x)/np.linalg.norm(z))
  assert len(z)==len(x) and abs(z).max()<=.966
  if mult==1:assert max(abs(z-original))<1e-6
  e=env(z)
  stats[k+'-x'+str(mult)]=dict(peaks=rises(e,v),gaps=gaps(e),maxabs=float(abs(z).max()),p300=float(peak(z)[0]),rms=float(np.mean(z**2)**.5),seconds=len(x)/s,reg=len(v))
  if k.endswith('42029') and mult in (1,3,5,8):
   dest=P/('x'+str(mult));dest.mkdir(exist_ok=True)
   sf.write(dest/(k+'.wav'),z,24000,subtype='PCM_24')
P.joinpath('stats.json').write_text(json.dumps(stats))
print('regions',sum(map(len,regions.values())))
for mult in [0,1,3,5,8,12]:
 changes=[];extra=[];ms=[];p300=[];pk=[]
 for k in regions:
  r,t=stats[k+'-x1'],stats[k+'-x'+str(mult)]
  if len(r['gaps'])!=len(t['gaps']):changes.append([k,r['gaps'],t['gaps']])
  else:ms.extend([abs(a-b) for u,v in zip(r['gaps'],t['gaps']) for a,b in zip(u,v)])
  fresh=[p for p in t['peaks'] if not any(abs(p-q)<=4 for q in r['peaks'])]
  if fresh:extra.append((k,fresh))
  p300.append(t['p300']);pk.append(t['maxabs'])
 print(mult,'med',round(np.median(p300),4),'peak',round(max(pk),3),'diff',max(ms),changes,'extra',extra)
