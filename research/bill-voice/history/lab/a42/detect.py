import numpy as np,json
import soundfile as sf
from scipy import ndimage as nd
from scipy.fft import rfft,irfft
from pathlib import Path
src=next(Path('older').glob('*/*.py')).read_text()
open('lat.py','w').write('import numpy as np\nfrom scipy import ndimage as nd\nfrom scipy.fft import rfft,irfft\n'+src[src.index('def lattice('):src.index('def measures(')])
from lat import lattice
from eval import *
q={}
for k in d:
 p=Path(k+'.wav') if '-' in k else Path('Bill-Turbo39',k[0],k[1:]+'.wav')
 y,s=sf.read(p)
 assert s==24000
 r=lattice(y)
 def diff(h,w=10):
  return r[:,148+h]-.5*(r[:,148+h-w]+r[:,148+h+w])
 q[k]=[float(diff(100)[0]),float(diff(33)[0]),float(diff(-100)[3]-diff(100)[3])]
Path('peaks.json').write_text(json.dumps(q))
for arm in arms:
 print(arm,np.round(np.median([q[arm+'-'+i] for i in order],axis=0),4))
for a in 'ab':
 for g in ['A1','A2','B']:
  u=[q[a+i] for i,m in meta['items'].items() if m['group']==g]
  print(a,g,len(u),np.round(np.median(u,axis=0),4))
print(q['a34'],q['b34'])
