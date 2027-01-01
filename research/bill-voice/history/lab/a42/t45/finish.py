from scan2 import *
from track import tracking
import shutil
W=Path('t45/wav');W.mkdir(exist_ok=True)
def write(k,y):
 assert abs(y).max()<.98 and np.all(np.isfinite(y))
 sf.write(W/(k+'.wav'),y,S,subtype='PCM_24')
def make():
 for k in sel:
  x=read(k);i=k.split('-')[2]
  write('old-'+i,x)
  write('full-'+i,process(x))
 write('original',read(ori))
 for m in ['envelope','texture']:write(m,process(read(fx),m))
 write('match',process(read('t45/case.wav')))
 shutil.copyfile(W/'match.wav','/mnt/data/Bill-45B.wav')
 shutil.copyfile(W/'full-34.wav','/mnt/data/Bill-45A.wav')
def stats():
 v={}
 for f in W.glob('*.wav'):
  x=read(f);u=compact(x);v[f.stem]=u.tolist()
  print(f.stem,u[:4].round(2),u[-1],u[16].round(1),peak(x)[0].round(3),flush=True)
 a=np.array([compact(read(k)) for k in R])
 print('ref',np.median(a,axis=0).round(2))
 np.save('t45/ref.npy',a)
 for name in ['old-34','full-34','match']:
  print(name,'err',np.abs(np.array(v[name])-v['original'])[4:18].mean())
 for k,times in [('original',TA),('old-34',TQ),('full-34',TQ),('match',TC)]:
  x=read(W/(k+'.wav'))
  t,h,w,e=tracking(x);b=compact(x,times)
  print(k,'vow',b[-1],b[13:17].round(1),'pitch',[round(np.median(h[(t>=a)&(t<b)&(w>3.1)])) for a,b in times])
 Path('t45/meas.json').write_text(json.dumps(v))
if __name__=='__main__':make();stats()
