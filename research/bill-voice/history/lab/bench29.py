from wpe29 import *
from fir29 import fit,apply
def rms(x):return np.sqrt(np.mean(x*x))
def db(x):return 20*np.log10(1e-12+rms(x))
lags=[[1025,1093,1937,2006,3041,3109,4172,4241,5112,5181],[1456,1525,2607,2676,3828,3896,4673,4742]]
signs=np.r_[[1,1,-1,-1,1,1,-1,-1,1,1],np.ones(8)]
def measure(x,yy):
 y=np.stack(yy)
 f,t,z=s.stft(np.vstack((x.T,y)).astype('f'),48000,nperseg=1536,noverlap=1344)
 mag=np.sqrt(np.mean(abs(z[:2])**2,axis=0))
 w=(np.clip((f-200)/350,0,1)*np.clip((9300-f)/1300,0,1)).astype('f')[:,None]
 zz=z*(w/(nd.gaussian_filter(mag,(4,4))+.005*mag.max()+1e-10))
 V=s.istft(zz,48000,nperseg=1536,noverlap=1344)[1][:,:len(x)]
 nfft=next_fast_len(len(x)+6500)
 b=rfft(V/np.linalg.norm(V,axis=1,keepdims=True),nfft)
 res=np.concatenate([irfft(b[j].conj()*b[2:],nfft)[:,np.array(match)[:,None]+np.arange(-65,66)]for j,match in enumerate(lags)],axis=1)
 peak=res[:,:,64:67].mean(2);control=res[:,:,[12,25,38,92,105,118]].mean(2)
 energy=env(y);v=energy[0]
 loud=v>np.percentile(v,65)
 gaps=(v<np.percentile(v,25))&(nd.maximum_filter1d(v,41,origin=20)>np.percentile(v,65))
 delta=energy-v
 return np.stack([(peak*signs).mean(1)*1000,(control*signs).mean(1)*1000,np.mean(abs(peak),1)*1000,np.median(delta[:,loud],1),np.median(delta[:,gaps],1) if gaps.sum() else [np.nan]*len(y),[db(vv-y[0])-db(y[0]) for vv in y]]).T
def create(i):
 x=read(i)
 a='a' if i>56 else 'b'
 h=np.load('fir'+a+'.npy');H=np.load('wpe'+a+'.npy')
 m=x.mean(1);fw=apply(x,h);w=applyw(i,H)
 return [m,fw,w,fw+w-m,.45*fw+.55*w]
if __name__=='__main__':
 A=np.load('covfir.npy')
 for name,g in [('a',slice(0,6)),('b',slice(6,13))]:
  np.save('fir'+name,fit(A[g].mean(0)))
 print('models ready')
 yy=[create(i) for i in num]
 pickle.dump(yy,open('ys29','wb'))
 stat=np.stack([measure(read(i),y)for i,y in zip(num,yy)])
 np.save('ben29',stat)
 print('median',np.nanmedian(stat,0).round(2))
 print('held out',np.nanmedian(stat[6:],0).round(2))
 print('each',(stat[:,:,0]).round(1))
 print('tails',stat[:,:,4].round(1))
