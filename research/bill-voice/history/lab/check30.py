from run30 import *
from bench29 import measure
out=pickle.load(open("out30","rb"))
prev=pickle.load(open("out29","rb"))
def score(x,f0,conf):
 f,t,z=s.stft(x.astype('f'),48000,nperseg=2496,noverlap=2304,nfft=4096)
 p=np.abs(z[f<=4700])**2
 f=f[f<=4700]
 g=np.interp(t,np.arange(len(f0))*.004,f0)
 q=np.interp(t,np.arange(len(f0))*.004,conf)
 sel=(q>.68)&(g>200)&(abs(np.gradient(g))<8)
 h=abs(f[:,None]/g-np.maximum(np.rint(f[:,None]/g),1))
 a=p[:,sel];idx=h[:,sel]
 return 10*np.log10((a[idx>.29].sum()+1e-8)/(a[idx<.16].sum()+1e-8))
def runstat(i):
 import s29
 s29.z=zipfile.ZipFile(s29.z.filename)
 a,b,f,q,c=out[i-51]
 yy=[prev[i-51][0],prev[i-51][2],a,b,c]
 v=measure(read(i),yy)
 return np.column_stack([v[:,2:5],[score(y,f,q)for y in yy]])
if __name__=='__main__':
 import multiprocessing as mp
 with mp.Pool(3) as pool:r=np.stack(pool.map(runstat,num))
 np.save('stats30',r)
 print(np.nanmedian(r,axis=0).round(2))
 print('quiet rel loud',np.median(r[:,:,2]-r[:,:,1],axis=0).round(2))
 print('inter',np.median(r[:,:,3]-r[:,:1,3],0).round(2))
 print('max normalized amp',max(abs(y).max()*10**(-r[i,j+2,1]/20)for i,(a,b,f,q,c) in enumerate(out) for j,y in enumerate([a,b,c])))
