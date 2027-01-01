from shape29 import *
from proto import man
import csv,inspect
from neg29 import run
from fir29 import cov
from wpe29 import learn,part
dest=Path("deliver29")
dest.mkdir(exist_ok=True)
tasks=[raw, read, apply, pred, estimate, shape, process, run, env, measure,white,corr]
code='''"""Usage: python replay29.py Bill-Stereo28-3l058btk.zip
Recompute the two mono renders from the 15 supplied stereo WAVs.
Run from an extracted folder. Requires numpy, scipy.
"""
import sys, tempfile, zipfile, io, json, csv
from pathlib import Path
import numpy as np
from scipy import signal as s, ndimage as nd
from scipy.fft import rfft, irfft, next_fast_len
import scipy.io.wavfile as wav

'''
code+='lags='+repr(lags)+'\nsigns=np.array('+repr(signs.tolist())+')\n'
for f in [rms,db if callable(db) else None]+tasks:
 if f: code+=inspect.getsource(f)+'\n'
code=code.replace("np.load(t+g+'.npy')","models[t+g]")
code+="""
if __name__=='__main__':
 if len(sys.argv)!=2: raise SystemExit(__doc__)
 root=Path(__file__).resolve().parent
 models=np.load(root/'filters.npz',allow_pickle=False)
 out=Path(tempfile.mkdtemp(prefix='Stereo29-',dir=Path.cwd()))
 print('Output', out)
 with zipfile.ZipFile(sys.argv[1]) as z, (out/'measure.csv').open('w',newline='',encoding='utf-8-sig') as file:
  d=json.loads(z.read('stats.json'))
  items=[dict(ep=e,**i) for e,v in d['episodes'].items() for i in v['items']]
  writer=csv.writer(file,delimiter=';')
  writer.writerow(['id','version','lag_abs_x1000','loud_dB','quiet_after_loud_dB','removed_dB','LR_2006','RL_2006'])
  for i in range(51,66):
   x=read(i)
   group='a' if i>56 else 'b'
   y=run(x,group)
   r=measure(x,y)
   c=corr(x)
   for label,signal,stats in zip(('mid','soft','strong'),y,r):
    if label!='mid':
     pcm=np.clip(np.rint(signal*32768),-32768,32767).astype('<i2')
     wav.write(out/f'{i:03d}-{label}.wav',48000,pcm)
    writer.writerow([i,label,*stats[2:5],stats[5] if label!='mid' else '',*c[4:,2006]])
   print(i,'OK')
"""
(dest/'replay29.py').write_text(code,encoding='utf8')
np.savez_compressed(dest/'filters.npz',**{k:np.load(k+'.npy') for k in ['fira','firb','wpea','wpeb']})
yy=pickle.load(open('out29','rb'))
R=np.load('res29.npy')
X=np.load('full29.npy')
with (dest/'peaks.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f,delimiter=';');w.writerow(['direction','lag_samples','lag_ms','median_r',*[str(i) for i in num]])
 for j,group in enumerate(lags):
  for lag in group:
   v=X[:,4+j,lag]
   w.writerow([K[4+j],lag,lag/48,np.median(v),*v])
for j,i in enumerate(num):
 for name,v in zip(['soft','strong'],yy[j][1:]):
  (dest/name).mkdir(exist_ok=True)
  wav.write(dest/name/f'{i:03d}-{name}.wav',48000,np.rint(v*32768).astype('<i2'))
