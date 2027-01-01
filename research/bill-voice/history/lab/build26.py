from eval26 import *
from pathlib import Path
import base64
import matplotlib.pyplot as plt
from PIL import Image
def audio(x):
 b=io.BytesIO();wav.write(b,24000,(x*32767).round().astype('<i2'));return base64.b64encode(b.getvalue()).decode()
def spec(x):
 f,t,z=s.stft(x,24000,nperseg=1536,noverlap=1392,nfft=1536)
 mat=np.clip((20*np.log10(abs(z[:320])+1e-10)+77)/54,0,1)
 im=Image.fromarray(np.uint8(255*mat[::-1])).resize((min(950,len(t)),140))
 im.putpalette(plt.get_cmap('magma')(np.arange(256),bytes=True)[:,:3].tobytes())
 b=io.BytesIO();im.save(b,format='PNG');return base64.b64encode(b.getvalue()).decode()
def pack(i,mode,x,base=None):
 row=dict(id=i,mode=mode,text=man[i-1]['text'],ep=c[i-1]['episode'],items=[])
 if mode=='Кандидаты':
  variants=[('Запись из Cuts03',x)]
 else:
  p=clean(x);r=clean(x,4)
  variants=[('Вход',x),('Мягко',p),('Сильнее',r),('Удалено · мягко',x-p),('Удалено · сильнее',x-r)]
  if base is not None:variants.append(('Чистый контроль',base))
 g=min(.07/rms(x),.90/max(abs(y).max() for _,y in variants))
 for n,y in variants:
  boost=min(.055/rms(y)/g,.91/max(abs(y))/g) if n.startswith('Удалено') else 1
  row['items'].append(dict(n=n,a=audio(g*y*boost),c=round(c300(y),4),boost=round(float(20*np.log10(boost)),1),spec=spec(y*g*boost) if mode!='Кандидаты' else ''))
 return row
cand=[int(a['id']) for a in c if a['split_09']=='train' and a['group_B']=='0' and int(a['id']) not in ids]
print(cand,sum(float(c[i-1]['seconds']) for i in cand))
out=[pack(i,'Дубляж',raw(i)) for i in [42,94,118,82,143,35]]+[pack(8,'Без пика',read(q,'new-E.wav'))]
for j in [2,3,4,0,1,5]:
 x,l,h=L[j];out.append(pack(ids[j],'Проверка',x+.14*l+.21*h,x))
out+=[pack(i,'Кандидаты',raw(i)) for i in cand]
Path('clips26').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':')))
