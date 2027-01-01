from dyn30 import *
def gccs(x,w=1152,hop=144,n=2400):
 m,d=mx(white(x).T)[2:].astype('f')
 a=np.lib.stride_tricks.sliding_window_view(np.pad(m,(n,0)),n+w)[::hop]
 b=np.lib.stride_tricks.sliding_window_view(np.stack([m,d]),w,axis=1)[:,::hop]*np.hanning(w).astype('f')
 L=next_fast_len(n+w)
 U=rfft(a,L);V=rfft(b,L)
 z=U*V.conj()
 sh=abs(z).mean(0)
 z/=nd.gaussian_filter1d(sh,20,axis=1)+.09*np.mean(sh,axis=1,keepdims=True)+1e-8
 return irfft(z,L)[:,:,n::-1]
def data(i):
 import s29; s29.z=zipfile.ZipFile(s29.z.filename)
 a,b=gccs(read(i));j=(np.arange(len(a)),b[:,515:1160].argmin(1)+515)
 y=b[j]<-.063
 return np.stack([a[j],b[j],j[1],y])
if __name__=='__main__':
 import multiprocessing as mp
 with mp.Pool(3) as pool:r=pool.map(data,num)
 import pickle
 pickle.dump(r,open("rel30","wb"))
 for i,(a,b,c,y) in zip(num,r):
  ok=y>0
  print(i,ok.mean().round(2),np.percentile(a[ok]/b[ok],[10,25,50,75,90]).round(2),np.percentile(c[ok]/48,[10,50,90]).round(2))
