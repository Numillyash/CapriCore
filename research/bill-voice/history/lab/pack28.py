from suppress28 import *
from review28 import items,clip
from pathlib import Path
import base64
from PIL import Image
import matplotlib.pyplot as plt
def aud(x):
 b=io.BytesIO()
 wav.write(b,24000,(x*32767).round().astype('<i2'))
 return base64.b64encode(b.getvalue()).decode()
def spec(x):
 f,t,z=s.stft(x,24000,nperseg=1536,noverlap=1416,nfft=1536)
 mat=np.clip((20*np.log10(abs(z[:512])+1e-10)+77)/54,0,1)
 im=Image.fromarray(np.uint8(255*mat[::-1])).resize((min(1060,len(t)),144))
 im.putpalette(plt.get_cmap('magma')(np.arange(256),bytes=True)[:,:3].tobytes())
 b=io.BytesIO();im.save(b,format='PNG');return base64.b64encode(b.getvalue()).decode()
def pack(n,tx,x,orig=None):
 a=debill(x,.20);y=debill(x,.32)
 variants=[('Вход',x),('Мягко',a),('Сильнее',y),('Убрано мягким',x-a),('Убрано сильным',x-y)]
 if orig is not None:variants.append(('Чистый контроль',orig))
 g=min(.075/rms(x),.90/max(abs(z).max() for _,z in variants))
 out=[]
 for label,z in variants:
  boost=min(.055/rms(z)/g,.91/max(abs(z))/g) if label.startswith('Убрано') else 1
  val=stats(z)
  out.append(dict(label=label,a=aud(z*g*boost),s=spec(z*g*boost),db=round(float(20*np.log10(boost)),1),d=round(float(val[2]),5)))
 print(n,[v['d'] for v in out[:3]])
 return dict(n=n,tx=tx,items=out)
if __name__=='__main__':
 R=[pack('№8 · E',man[7]['text'],read(q,'new-E.wav'))]
 for i in [6,16,2,22,29,8]:
  R.append(pack('№'+str(i),man[i-1]['text'],raw(i)))
 v=next(v for v in items if v['id']=='S01E19_433')
 R.append(pack('19:24',v['ru'],clip(v)[1].astype(float)/32768))
 x=read(q,'42-new.wav')
 R.append(pack('Контроль',man[41]['text'],x+.25*np.pad(shift(x,.41),(408,0))[:len(x)],x))
 R.append(pack('Без дубля',man[41]['text'],x))
 Path('p28').write_text(json.dumps(R,ensure_ascii=False,separators=(',',':')))
