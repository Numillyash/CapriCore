from proto import *
from subprocess import check_output
import pickle
def rms(x):return np.sqrt(np.mean(x*x))
def shift(x,st):
 out=check_output(['ffmpeg','-loglevel','error','-f','f32le','-ar','24000','-ac','1','-i','-','-af','rubberband=pitch=%.10f:pitchq=quality:formant=shifted'%(2**(st/12)),'-f','f32le','-'],input=np.pad(x,(7200,12000)).astype('<f').tobytes())
 y=np.frombuffer(out,'<f')[7200:7200+len(x)].astype(float)
 return y*rms(x)/rms(y)
def c300(x):
 X=np.lib.stride_tricks.sliding_window_view(x,1536)[::192]
 idx=560*2**(np.arange(1450)/400)*4096/24000;j=idx.astype(int);d=(idx-j).astype('f')
 S=abs(rfft(np.float32(X*np.hanning(1536)),4096))
 A=S[:,j]*(1-d)+S[:,j+1]*d
 A=np.log1p(A/(np.max(A)*.005+1e-8))
 A=A-nd.gaussian_filter1d(A,19,axis=1);A-=A.mean(0)
 def dot(j):return (A[:,:-j]*A[:,j:]).sum()
 return float((dot(100)-.5*(dot(80)+dot(120)))/(A*A).sum())
def clean(x,amt=1,dirs=(-3,.75),a=(.18,.24)):
 f,t,X=s.stft(x.astype('f'),24000,nperseg=1536,noverlap=1344,nfft=2048)
 P=abs(X);E=nd.gaussian_filter(P,(.65,.7))
 z=np.arange(len(f))
 def at(m,st):
  u=z*2**(-st/12);k=np.minimum(len(z)-2,u.astype(int));v=np.clip(u-k,0,1).astype('f')[:,None]
  return m[k]*(1-v)+m[k+1]*v
 def est(m):
  y=np.zeros_like(m)
  for gain,st in zip(a,dirs):
   # only attenuate pairs separated by enough bins
   confidence=np.clip((f*abs(1-2**(-st/12))-16)/55,0,1).astype('f')[:,None]
   y+=(confidence*gain*at(m,st))**2
  return y
 b=E.max()*.0015
 m=E.copy()
 for _ in range(3):
  v=est(m)
  mask=(E**2+b**2)/(E**2+amt*v+b**2)
  m=E*np.sqrt(mask)
 mask=nd.gaussian_filter(mask,(.75,1.0))
 out=s.istft(X*mask,24000,nperseg=1536,noverlap=1344,nfft=2048)[1]
 return out[:len(x)].astype(float)
def sisdr(x,y):
 h=x*(x@y)/(x@x)
 return 20*np.log10(rms(h)/rms(y-h))
if __name__=='__main__':
 print('ref8',c300(read(q,'new-E.wav')))
 l=[]
 for i in [6,35,42,16,94,10]:
  x=read(q,f'{i}-new.wav')
  l.append([x,shift(x,-3),shift(x,.75)])
 pickle.dump(l,open('testset','wb'))
 for mix in [[1,.14,.21],[1,.55,.65],[1,.85,1],[1,0,0]]:
  a=[]
  for x,lo,hi in l:
   y=x+mix[1]*lo+mix[2]*hi
   a.append([sisdr(x,h) if h is not x else 99 for h in [y,clean(y),clean(y,4),clean(y,1,(3,-.75))]])
  print(mix,np.round(a,2))
 for i in [8,42,94,118,82,143,50,35,6]:
  x=raw(i)
  print(i,round(c300(x),3),[(round(c300(y),3),round(sisdr(x,y),2)) for y in [clean(x),clean(x,4),clean(x,1,(3,-.75))]])
