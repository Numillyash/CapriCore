import numpy as np
from scipy import ndimage as nd
from scipy.fft import rfft,irfft
def lattice(x):
 a=np.lib.stride_tricks.sliding_window_view(x.astype('f'),1536)[::144]
 p=abs(rfft(a*np.hanning(1536).astype('f'),4096))
 z=700*2**(np.arange(1450)*3/1200)*4096/24000
 j=z.astype(int);d=(z-j).astype('f')
 peak=p.max()
 if not np.isfinite(peak) or peak<=0:return None
 M=np.log(np.maximum(p[:,j]*(1-d)+p[:,j+1]*d+.002*peak,1e-30))
 M-=nd.gaussian_filter1d(M,10,axis=1)
 M-=M.mean(0)
 b=rfft(M,1800)
 r=np.stack([irfft(np.sum(b[k:]*b[:len(b)-k].conj(),axis=0),1800)[np.arange(-148,149)] for k in range(11)])
 if not np.isfinite(r).all() or r[0,148]<=1e-12:return None
 return r/r[0,148]
