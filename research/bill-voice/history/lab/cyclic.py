from scout import *
import multiprocessing as mp
def job2(z):
 n,i,x=z
 x=(x/(np.std(x)+1e-10)).astype('f')
 # analytic envelope spectra
 A=[]
 for lo,hi in [(100,9200),(400,2000),(2000,4500),(4500,8500)]:
  v=s.sosfilt(s.butter(4,[lo,hi],fs=24000,btype='bandpass',output='sos'),x)
  E=s.resample_poly(v**2,1,12)
  t=E/(1.e-4+nd.gaussian_filter1d(E,46))
  y=np.lib.stride_tricks.sliding_window_view(t,2000)[::400]*np.hanning(2000)
  a=(abs(rfft(y,n=4000))**2).mean(0)
  A.append(a/(nd.gaussian_filter1d(a,14)+1e-12))
 return A
if __name__=='__main__':
 with mp.Pool(5) as pool:np.save('cyc',pool.map(job2,list(ex())))
