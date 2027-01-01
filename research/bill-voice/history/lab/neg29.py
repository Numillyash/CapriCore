from shape29 import *
from proto import q
def run(x,g):
 h,H=[np.load(t+g+'.npy')for t in ['fir','wpe']]
 Z=s.stft(x.T.astype('f'),48000,nperseg=1536,noverlap=1152)[2].transpose(1,2,0)
 return process(x,apply(x,h),estimate(Z,H)[:len(x)])
if __name__=='__main__':
 zz=[]
 for n in q.namelist():
  if not n.endswith(('-old.wav','-new.wav')):continue
  rate,v=wav.read(io.BytesIO(q.read(n)))
  if v.dtype==np.int16:v=v.astype(float)/32768.
  v=s.resample_poly(v.squeeze(),48000,rate)
  x=np.stack([v,v],1)
  t=run(x,'a')
  zz.append(measure(x,t))
 np.save('neg29',zz);print(np.nanmedian(zz,0),len(zz))
