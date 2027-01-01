from pathlib import Path
import numpy as np,json,soundfile as sf,hashlib
from scipy.signal import resample_poly
from asr42 import WhisperModel,norm,errors
model=WhisperModel('sm',device='cpu',compute_type='int8',cpu_threads=2,local_files_only=True)
plan=json.load(open('plan.json'))
p=Path('t44/check.json')
d=json.loads(p.read_text()) if p.exists() else {}
items=sorted(Path('fx').glob('*.npy'),key=lambda f:('42029' not in f.name,f.name))
for mult in [5,8,3]:
 for f in items:
  k=f.stem
  key=k+'-x'+str(mult)
  if key in d:continue
  t=plan['text'][k.split('-')[2]]
  x,s=sf.read(k+'.wav')
  z=x+.095*mult*np.load(f)
  z*=min(.965/max(abs(z)), np.linalg.norm(x)/np.linalg.norm(z))
  seg,_=model.transcribe(resample_poly(z.astype('float32'),2,3),language='ru',task='transcribe',beam_size=4,temperature=0.,vad_filter=False,condition_on_previous_text=False,max_new_tokens=70)
  text=''.join(v.text for v in seg).strip()
  d[key]=dict(text=text,errors=errors(norm(t),norm(text)),words=len(norm(t)))
  print(len(d),key,d[key]['errors'],text,flush=True)
  tmp=p.with_suffix('.tmp');tmp.write_text(json.dumps(d,ensure_ascii=False));tmp.replace(p)
