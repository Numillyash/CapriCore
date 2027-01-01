from lag import *
from scipy.signal import find_peaks
def peaks(x):
 a=np.lib.stride_tricks.sliding_window_view(x.astype('f'),1440)[::216]
 p=abs(rfft(a*np.hanning(1440).astype('f'),4096))
 z=600*2**(np.arange(1560)*3/1200)*4096/24000
 j=z.astype(int);d=(z-j).astype('f')
 M=np.log(p[:,j]*(1-d)+p[:,j+1]*d+.002*p.max())
 M-=nd.gaussian_filter1d(M,10,axis=1);M-=M.mean(0)
 out=[]
 for i in [0,270,540,810,1080]:
  b=rfft(M[:,i:i+480],720)
  r=irfft(np.sum(abs(b)**2,axis=0),720)[:210];r=r/r[0];out.append(r)
 return np.array(out)
def pr(ns):
 z=np.array([peaks(sf.read(k)[0]) for k in ns])
 for r in z.mean(0):
  v=r-nd.gaussian_filter1d(r,8)
  print([(i*3,round(1000*v[i])) for i in find_peaks(v)[0] if v[i]>.006 and i*3>55])
 return z
if __name__=='__main__':
 z=pr(B);np.save('t46/bands.npy',z)
 print('qwen');pr(list(Path('t44/x5').glob('*.wav')))
