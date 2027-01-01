"""Offline comparison of dub, cleanup and Qwen codec, no text generation."""
import os,sys,json,tempfile,zipfile,subprocess
from pathlib import Path
root=Path(r'M:\AI\BillDataset')
data=root/'Cuts07-f10ae46b05'
runtime=Path(r'M:\AI\CapriCore-Bill')
tok=runtime/'data/speech/qwen3-tts-0.6b-base/speech_tokenizer'
def compare(rows,codec,out):
 import numpy as np,soundfile as sf
 report=[];demo=[]
 for i,row in enumerate(rows,1):
  group=[]
  for key in ('A','E'):
   path=row['files'][key]
   x,sr=sf.read(path,dtype='float32')
   assert x.ndim==1 and sr==24000
   enc=codec.encode([path])
   codes=enc.audio_codes[0]
   assert codes.ndim==2 and codes.shape[1]==16
   decoded,rate=codec.decode(enc)
   y=np.asarray(decoded[0]).reshape(-1)
   if rate!=sr or abs(len(y)-len(x))>sr*.2:raise ValueError((rate,len(x),len(y)))
   for label,v in [(key,x),(key+'-codec',y)]:
    if not np.isfinite(v).all() or np.max(abs(v))<1e-5:raise ValueError(label)
    name=f'{i}-{label}.wav'
    sf.write(out/name,v,sr,subtype='FLOAT')
    report.append(dict(file=name,id=row['id'],text=row['text'],samples=len(v),frames=int(codes.shape[0])))
    group.append(v/max(1e-6,np.sqrt(np.mean(v*v))))
  scale=.92/max(np.max(abs(v)) for v in group)
  for n,v in enumerate(group):
   demo.extend([v*scale,np.zeros(24000 if n==3 else 9000)])
  print('PASS',i,row['id'],flush=True)
 sf.write(out/'Compare14.wav',np.concatenate(demo),24000)
 (out/'results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
 archive=out/'Bill-Codec14.zip'
 with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as z:
  for f in out.iterdir():
   if f.suffix in ('.wav','.json'):z.write(f,f.name)
 with zipfile.ZipFile(archive) as z:assert not z.testzip() and len(z.namelist())==4*len(rows)+2
 print('DONE',archive)
def main():
 if '--worker' not in sys.argv:
  py=runtime/'.runtime/voice-training-venv/Scripts/python.exe'
  sys.exit(subprocess.call([str(py),'-I','-B','-u',str(Path(__file__).resolve()),'--worker'],env=dict(os.environ,HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1')))
 sys.path.insert(0,str(root/'qwen10-py311-2.6.0+cu124'))
 import torch
 from qwen_tts import Qwen3TTSTokenizer
 rows=json.loads((data/'manifest.json').read_text('utf8'))
 selected=[r for r in rows if r['split']=='holdout']+[r for r in rows if r['split']=='reference']
 assert len(selected)==4
 device='cuda:0' if torch.cuda.is_available() and torch.cuda.mem_get_info()[0]>3*1024**3 else 'cpu'
 print('Codec only',tok,device)
 codec=Qwen3TTSTokenizer.from_pretrained(str(tok),device_map=device)
 with torch.inference_mode():compare(selected,codec,Path(tempfile.mkdtemp(prefix='Codec14-',dir=data)))
if __name__=='__main__':main()
