from faster_whisper import WhisperModel
import json,re,hashlib,time
from pathlib import Path
import soundfile as sf
from scipy.signal import resample_poly
def norm(s):return re.findall("[а-яa-z0-9]+",s.lower().replace("ё","е"))
def errors(a,b):
 v=list(range(len(b)+1))
 for k,i in enumerate(a,1):
  w=[k]
  for j,r in enumerate(b):w.append(min(w[-1]+1,v[j+1]+1,v[j]+int(i!=r)))
  v=w
 return v[-1]
def main():
 assert hashlib.file_digest(open('sm/model.bin','rb'),'sha256').hexdigest()=='3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671'
 model=WhisperModel('sm',device='cpu',compute_type='int8',cpu_threads=2,local_files_only=True)
 data=json.load(open('plan.json'));p=Path('small.json')
 d=json.load(p.open()) if p.exists() else {}
 for f in sorted(Path('.').glob('*.wav')):
  if f.stem in d:continue
  t=data['text'][f.stem.split('-')[2]]
  x,s=sf.read(f,dtype='float32')
  segments,_=model.transcribe(resample_poly(x,2,3),language='ru',task='transcribe',beam_size=4,temperature=0.,vad_filter=False,condition_on_previous_text=False,max_new_tokens=70)
  text=''.join(v.text for v in segments).strip()
  d[f.stem]=dict(text=text,errors=errors(norm(t),norm(text)),words=len(norm(t)))
  print(len(d),f,text,flush=True)
  p.write_text(json.dumps(d,ensure_ascii=False))
if __name__=='__main__':main()
