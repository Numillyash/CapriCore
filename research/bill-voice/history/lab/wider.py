from scout import *
import multiprocessing as mp
def tracewide(x,l=1100,w=1728):
 X=np.lib.stride_tricks.sliding_window_view(x,w)[::192]
 S=abs(rfft(X*np.hanning(w).astype('f'),4096))
 v=l*2**(np.arange(510)*3/1200)*4096/24000
 k=v.astype(int);h=(v-k).astype('f')
 y=S[:,k]*(1-h)+S[:,k+1]*h
 d=np.log(y+.0015*S.max());d-=nd.gaussian_filter1d(d,11 if l<2200 else 6,axis=1);d-=d.mean(0)
 b=rfft(d,n=900)
 def dt(j):return irfft((b[j:]*b[:len(b)-j].conj()).sum(0))[np.arange(-300,301)]
 m=np.array([dt(j)for j in range(16)])
 return m/m[0,300]
def run(z):return [tracewide(z[-1],i) for i in [900,1750,3300]]
if __name__=='__main__':
 with mp.Pool(5) as pool:np.save('wide',pool.map(run,list(ex())))
