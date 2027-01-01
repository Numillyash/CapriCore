from recho import *
import types,sys,importlib.util,contextlib
from fractions import Fraction
from pathlib import Path
T=types.SimpleNamespace
mod=importlib.util.spec_from_file_location('ctrl','/mnt/data/Bill-Stereo28.py')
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
import tempfile,io,wave
assert sum(len(v) for v in ctrl.EP.values())==15
x=v[:,0].copy()
y=np.stack([x,np.roll(-x,2006)],axis=1)
res=ctrl.xcorr(y)
print([res[k][1][28] for k in ('L_to_R','R_to_L','mid','side')])
assert res['L_to_R'][1][28]<-.6
assert res['mid'][1][28]<0<res['side'][1][28]
with tempfile.TemporaryDirectory() as test:
 ctrl.ROOT=Path(test);ctrl.FILES=Path(test)
 ctrl.EP={'E':[[1,10,1400]]};ctrl.plan=lambda ep:[(10,1400,1),(980,1933,0)]
 (Path(test)/'E.mka').touch()
 ctrl.main()
 with zipfile.ZipFile(next(Path(test).glob('Bill-Stereo*.zip'))) as z:
  r=json.loads(z.read('stats.json'))['episodes']['E'];assert len(r['items'])==2 and 'error' not in r and len(z.namelist())==2
  with wave.open(io.BytesIO(z.read('E_001.wav'))) as f:
   assert f.getframerate()==48000 and f.getnchannels()==2 and f.readframes(f.getnframes())==v[480:1400*48].tobytes()
 print('ZIP ok')
