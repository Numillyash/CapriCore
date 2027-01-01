from asr42 import *
import numpy as np
model=WhisperModel('sm',device='cpu',compute_type='int8',cpu_threads=2,local_files_only=True)
txt=json.load(open('plan.json'))['text']
txt['10']=json.load(open('Bill-Bench40/q/results.json'))['cases'][-1]['text']
txt['110']=json.load(open('Bill-Turbo39/data.json'))['items']['110']['text']
for v in ['46B','46A','46C','45']:
 for k in ['turn','pause','stress','110','10','34']:
  f=Path('t46/wav')/(k+'-'+v+'.wav')
  if not f.exists():continue
  x,s=sf.read(f)
  seg,_=model.transcribe(resample_poly(x.astype('float32'),2,3),language='ru',task='transcribe',beam_size=4,temperature=0.,vad_filter=False,condition_on_previous_text=False,max_new_tokens=90)
  text=''.join(v.text for v in seg).strip()
  print(v,k,errors(norm(txt[k]),norm(text)),text,flush=True)
