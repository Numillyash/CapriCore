from pathlib import Path
import base64, numpy as np,soundfile as sf,json,shutil
P=Path('t44')
D=Path('/mnt/data')
def encode(x):return base64.b64encode(x.astype('<f4').tobytes()).decode()
data={}
for f in sorted(Path('fx').glob('*.npy')):
 x,sr=sf.read(f.stem+'.wav')
 y=np.load(f)
 assert abs(x).max()+1.14*abs(y).max()<.94 and (x@y)/np.linalg.norm(x)/np.linalg.norm(y)>-.1
 data[f.stem[7:]]=dict(x=encode(x),y=encode(y),xx=x@x,xy=x@y,yy=y@y)
print(len(data),list(data)[:1])
(D/'Bill-FX44.html').write_text((P/'player.html').read_text().replace('__BANK__',json.dumps(data)).replace('__LINES__',json.dumps(json.load(open('plan.json'))['text'],ensure_ascii=False)))
shutil.copyfile(P/'x5/qwen-A-turn-42029.wav',D/'Bill-42029-x5.wav')
