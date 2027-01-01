from recho import *
import types,sys,importlib.util,contextlib
from fractions import Fraction
from pathlib import Path
T=types.SimpleNamespace
mod=importlib.util.spec_from_file_location('ctrl','/mnt/data/Bill-Control27.py')
ctrl=importlib.util.module_from_spec(mod);mod.loader.exec_module(ctrl)
N=96000
v=np.random.default_rng(42).integers(-32000,32000,(N,2),dtype=np.int16)
def decode(stream):
 for t in range(0,N,1024):
  s=v[t:t+1024]
  yield T(pts=round(t/48),time_base=Fraction(1,1000),samples=len(s),planes=[s.tobytes()])
inp=T(streams=T(audio=[T(metadata={'language':'rus'},rate=48000,channels=2)]),decode=decode)
sys.modules['av']=T(open=lambda path:contextlib.nullcontext(inp),AudioResampler=lambda **k:T(resample=lambda fr:[fr]))
ctrl.deps()
for ep in ctrl.EP:
 l=ctrl.plan(ep)
 print(ep,len(l),sum(i[2]!=0 for i in l))
info={'skips':[]}
l=list(ctrl.segments('',[(21,1000,1),(980,1933,2),(1980,2000,0)],info))
assert len(l)==3
for start,end,i,a in l:assert np.array_equal(a,v[start*48:end*48])
print(info)
res=ctrl.analyze(l[0][-1],21,1000,1)
json.dumps(res,allow_nan=False)
uv=np.load("follow.npy")
fh=np.load("hz.npy")
for j in idx:
 m=ctrl.measure(raw(j+1))
 assert np.max(abs(m["hz4"]-fh[j,1:,0,60:].mean(0)))<1e-6
 assert abs(m["detune"]["d40"]-float(uv[j,1,3,80]-uv[j,1,3,40]))<1e-6
 for d in [271,1003]:assert abs(m['lags'][str(d)][10]-AC[j,d])<1e-6
print('OK')
import tempfile
with tempfile.TemporaryDirectory() as test:
 ctrl.ROOT=Path(test);ctrl.FILES=Path(test)
 ctrl.EP={'E':[[1,10,1400]]};ctrl.plan=lambda ep:[(10,1400,1),(980,1933,0)]
 (Path(test)/'E.mka').touch()
 ctrl.main()
 with zipfile.ZipFile(next(Path(test).glob('Bill-Control*.zip'))) as z:
  assert z.namelist()==['stats.json']
  r=json.loads(z.read('stats.json'))['episodes']['E'];assert len(r['items'])==2 and 'error' not in r
 print('ZIP ok')
