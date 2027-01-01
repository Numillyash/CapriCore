import runpy, numpy as np,soundfile as sf,json,zipfile,sys
from scipy import ndimage as nd
from scipy.fft import rfft
from pathlib import Path
src=runpy.run_path('/mnt/data/Bill-Casting49.py')
run=src['run']
run.__globals__.update(np=np,sf=sf,nd=nd,rfft=rfft)
x,s=sf.read('t47/in/dry.wav',dtype='float32')
y,s=sf.read('t46/ref130.flac',dtype='float32')
def piece(t,a,b):return t[round(s*a):round(s*b)]
g={'whole':x,'first':piece(x,0,2.11),'middle':piece(x,2.11,4.435),'end':piece(x,4.435,6.4)}
r={'whole':piece(y,.2,7.88),'first':piece(y,.2,2.64),'middle':piece(y,2.65,5.08),'end':piece(y,5.1,7.88)}
class Mock:
 def __init__(self):self.it=src['plan']()
 def seed(self,a):self.val=a
 def synth(self,txt):
  group,a,t=next(self.it)
  assert t==txt and self.val==a
  return (g if self.val!=42053 else r)[group],s
mock=Mock()
out=run(Path('t49/test'),(mock,mock),False)
with zipfile.ZipFile(out) as z:
 q=json.loads(z.read('run.json'))
 print(q['ranking'])
 assert len(z.namelist())==21 and q['control_matches_46']
 assert all('cost' in v for v in q['rows'])
 for row in q['rows'][:6]: print(row['key'],row['hz'],row['cost'])
x,s=sf.read('/mnt/data/Bill-49.wav')
print(s,len(x),abs(x).max())
assert s==24000 and abs(x).max()<.97 and np.isfinite(x).all()
