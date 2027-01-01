from bench29 import *
from proto import man
from PIL import Image
import base64,matplotlib
def b64(b):return base64.b64encode(b).decode()
def spec(y):
 f,t,z=s.stft(y,48000,nperseg=1920,noverlap=1776)
 db=20*np.log10(abs(z[f<=6000])+1e-8)
 a=np.clip((db[::-1]+84)*255/50,0,255)
 im=Image.fromarray(a.astype('uint8')).resize((min(1600,len(t)),165))
 im.putpalette(matplotlib.colormaps['magma'](np.arange(256),bytes=True)[:,:3].flatten().tolist())
 buf=io.BytesIO();im.save(buf,format="PNG")
 return b64(buf.getvalue())
yy=pickle.load(open('out29','rb'));planes=pickle.load(open('plane29','rb'))
R=np.load('res29.npy');B=np.load('base29.npy')
out=[]
for j,i in enumerate(num):
 x=raw(i)
 m,a,b=yy[j];modes=[m,planes[j],a,b]
 u=np.column_stack([x]+[np.rint(v*32768) for v in modes[1:]]).astype('<i2')
 metrics=np.stack([R[j,0],B[j,1],R[j,1],R[j,2]])[:,2:5].round(4).tolist()
 out.append(dict(id=int(i),ep='S02E15' if i<64 else 'S02E17',text=man[i-1]['text'],data=b64(u.tobytes()),fig=[spec(v) for v in modes],stats=metrics))
Path('entries29.json').write_text(json.dumps(out,ensure_ascii=False,allow_nan=False).replace('</','<\\/'))
