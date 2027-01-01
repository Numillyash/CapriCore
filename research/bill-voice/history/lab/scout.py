from look import *
import warnings
warnings.filterwarnings('ignore',category=wav.WavFileWarning)
def ex():
 for i in range(1,151):yield 'RU',i,raw(i)
 p=zipfile.ZipFile(glob.glob('in27/*/Bill-Pairs*')[0])
 for ep,st,en in json.loads(p.read('pairs.json'))['clips']:
  i=next(n for n,v in enumerate(man,1) if v['episode']==ep and v['start_ms']==st)
  for lang in ['rus','eng']:
   sr,x=wav.read(io.BytesIO(p.read(f'{ep}_{st}_{lang}.wav')));assert sr==48000
   x=s.resample_poly(x.astype(float)/32768,1,2,axis=0)
   for k,v in [('mid',x.mean(1)),('side',np.diff(x,axis=1).ravel()/2)]:
    yield lang+k,i,v[20400:-20400]
    if k=='mid':yield lang+'edge',i,np.r_[v[:19000],v[-19000:]]
 for n in ('new-A','new-D','new-E','old-E'):yield n,8,read(q,n+'.wav')
 for i in [6,35,42,16,94,10]:
  for n in ['old','new']:yield n,i,read(q,f'{i}-{n}.wav')
def job(args):
 n,i,x=args
 x=(x/(np.std(x)+1e-10)).astype('f')
 def scan(w,hop):
  X=np.lib.stride_tricks.sliding_window_view(x,w)[::hop]*np.hanning(w).astype('f')
  S=abs(rfft(X,axis=1));M=S.max();p=S.mean(0)
  lg=np.log(S+.00015*M)
  f=np.arange(len(p))*24000/w;weight=np.minimum(np.clip((f-100)/300,0,1),np.clip((10500-f)/1200,0,1)).astype('f')
  def avg(y):return y.mean(0)
  ceps=irfft(lg*weight,axis=1)
  band=lg-nd.gaussian_filter1d(lg,4,axis=1)
  A=band*weight
  a=abs(rfft(A,n=w,axis=1))**2
  ac=irfft(a.mean(0)); ac/=ac[0]
  td=irfft((S**.6)*weight,axis=1);td/=td[:,:1]+1e-9
  return np.stack([avg(ceps),np.std(ceps,0),avg(td),np.mean(abs(td),axis=0),ac])[:,:w//2],np.stack([p,lg.mean(0),lg.std(0)])
 out1,p1=scan(4800,960);out2,p2=scan(1536,480)
 return n,i,out1,p1,out2,p2
if __name__=='__main__':
 import multiprocessing as mp
 xs=list(ex())
 with mp.Pool(5) as pool:out=pool.map(job,xs)
 np.savez('scout.npz',**dict(zip(['typ','id','r','s','r2','s2'],map(np.array,zip(*out)))))
