from scout import *
import multiprocessing as mp
def job3(z):
 n,i,x=z
 x=(x/(np.std(x)+1e-10)).astype('f')
 T=6144
 y=np.lib.stride_tricks.sliding_window_view(x,T)[::1536]
 S=abs(rfft(y*np.hanning(T).astype('f')));L=np.log(S+.00015*S.max());F=np.arange(S.shape[1])*24000/T
 out=[]
 for l,r in [(150,900),(900,1900),(1900,3100),(3100,5000),(5000,6900),(6900,8800),(8800,10400)]:
  w=nd.gaussian_filter1d(((F>l)&(F<=r)).astype('f'),12)
  out.append(irfft((L-nd.gaussian_filter1d(L,16,axis=1)).mean(0)*w)[:1800]*12000/(r-l))
 return np.array(out)
if __name__=='__main__':
 with mp.Pool(5) as pool:np.save('eq27d',pool.map(job3,ex()))
