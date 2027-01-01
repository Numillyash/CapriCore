from lag import *
from scipy.signal import find_peaks
def ratio(x):
 a=np.lib.stride_tricks.sliding_window_view(x,1440)[::240]
 p=abs(rfft(a.astype('f')*np.hanning(1440).astype('f'),8192))[:,:2250]
 ref=np.percentile(p,99.9)*.055
 h=np.zeros(541)
 for e in p[p.max(1)>ref*4]:
  ix=find_peaks(e,distance=11,prominence=max(ref,e.max()*.055))[0]
  ix=ix[(ix>440)&(ix<2070)]
  if len(ix)<2:continue
  fr=ix+.5*(e[ix-1]-e[ix+1])/(e[ix-1]-2*e[ix]+e[ix+1]+1e-10)
  d=1200*np.log2(fr)
  r=np.abs(d[:,None]-d[None,:])
  w=np.sqrt(e[ix,None]*e[None,ix])
  h+=np.bincount(np.round(r).astype(int).ravel(),weights=w.ravel(),minlength=len(h))[:len(h)]
 h[0]=0
 return nd.gaussian_filter1d(h/h.sum(),6)
def val(fs):
 v=np.array([ratio(sf.read(k)[0]) for k in fs]).mean(0)*1000
 print([(j,round(v[j],2)) for j in find_peaks(v,prominence=.18)[0] if j<520])
 print('45..126',v[45:126:8].round(2))
 return v
if __name__=='__main__':
 for fs in [B,[k.replace('/a/','/b/') for k in B],list(Path('t44/x5').glob('*.wav')),list(Path('t45/wav').glob('full-*.wav'))]:val(fs)
