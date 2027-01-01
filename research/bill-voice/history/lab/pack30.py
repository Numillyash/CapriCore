from check30 import *
from proto import man
from PIL import Image
import base64,matplotlib,csv
def b64(b):return base64.b64encode(b).decode()
def spec(y):
 f,t,z=s.stft(y.astype('f'),48000,nperseg=1920,noverlap=1776)
 db=20*np.log10(abs(z[f<=6000])+1e-8)
 a=np.clip((db[::-1]+84)*255/50,0,255)
 im=Image.fromarray(a.astype('uint8')).resize((min(1300,len(t)),154))
 im.putpalette(matplotlib.colormaps['magma'](np.arange(256),bytes=True)[:,:3].flatten().tolist())
 buf=io.BytesIO();im.save(buf,format="PNG")
 return b64(buf.getvalue())
enh=pickle.load(open("enh30","rb"))
dest=Path("deliver30")
dest.mkdir(exist_ok=True)
def build(j):
 import s29
 s29.z=zipfile.ZipFile(s29.z.filename)
 i=j+51
 a,b,f,q,c=out[j]
 u,v,_,_,d=enh[j]
 voice=u+d*(v-u)
 yy=[prev[j][0],prev[j][2],a,voice,c]
 x=read(i)
 st=measure(x,yy)
 st=np.column_stack([st[:,2:5],[score(y,f,q)for y in yy]])
 pcm=np.rint(np.stack(yy,axis=1)*32768)
 assert np.abs(pcm).max()<32767
 pcm=pcm.astype('<i2')
 for k,n in enumerate(['space','voice','max'],2):
  wav.write(dest/f'{i:03d}-{n}.wav',48000,pcm[:,k])
 figs=[spec(v) for v in yy]
 return dict(id=int(i),ep='S02E15' if i<64 else 'S02E17',text=man[i-1]['text'],data=b64(pcm.tobytes()),fig=figs,stats=st.round(5).tolist())
if __name__=='__main__':
 import multiprocessing as mp
 with mp.Pool(3) as pool:rows=pool.map(build,range(15))
 Path('entries30.json').write_text(json.dumps(rows,ensure_ascii=False,allow_nan=False).replace('</','<\\/'))
 r=np.array([v['stats'] for v in rows])
 print('median',np.median(r,axis=0).round(2))
 print('quiet rel loud',np.median(r[:,:,2]-r[:,:,1],axis=0).round(2))
 print('inter',np.median(r[:,:,3]-r[:,:1,3],0).round(3))
 print('old vs new',np.median(r[:,:,3]-r[:,1:2,3],0).round(3))
 print('gain',r[:,:,1].min())
 with (dest/'levels.csv').open('w',encoding='utf-8-sig',newline='')as f:
  w=csv.writer(f,delimiter=';');w.writerow(['id','version','lag_abs_x1000','loud_dB','quiet_after_loud_dB','between_dB'])
  for i,arr in enumerate(r,51):
   for name,z in zip(['mid','29strong','space','voice','max'],arr):w.writerow([i,name,*z])
