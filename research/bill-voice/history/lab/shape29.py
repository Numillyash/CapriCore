from bench29 import *
def shape(raw,base):
 # Mid energy, delayed energy and residual lateral energy.
 f,t,z=s.stft(np.stack([base,.5*(raw[:,0]-raw[:,1])]).astype('f'),48000,nperseg=1536,noverlap=1344)
 mag=nd.gaussian_filter(np.abs(z)**2,(0,1.35,1.0))
 v,b=mag
 p=nd.uniform_filter1d(v,18,axis=1,origin=8,mode='nearest')
 p=np.pad(p,[(0,0),(6,0)],mode='edge')[:,:v.shape[1]]
 floor=v.max()*1e-7
 # target conservation in strong direct bins
 a=np.minimum(p/(v+floor),10.)
 r=np.minimum(b/(v+floor),5.)
 strength=np.minimum(.62,(a/(a+2.5))*(.22+.60*r/(r+.32))+.10*r/(r+.65))
 strength*=np.clip((f-100)/310,0,1)[:,None]
 strength=nd.gaussian_filter(strength,(1.8,1.4))
 return s.istft(z[0]*(1-strength),48000,nperseg=1536,noverlap=1344)[1][:len(raw)].astype(float)
def process(x,fw,w):
 m=x.mean(1)
 y=.28*m+.24*fw+.48*w
 b=shape(x,y)
 return [m,y,b]
if __name__=='__main__':
 orig=pickle.load(open('ys29','rb'))
 yy=[process(read(i),a[1],a[2]) for i,a in zip(num,orig)]
 pickle.dump(yy,open('out29','wb'))
 stat=np.stack([measure(read(i),y)for i,y in zip(num,yy)])
 np.save('res29',stat)
 print('median',np.nanmedian(stat,0).round(2))
 print('abs',stat[:,:,2].round(1))
 print('signed',stat[:,:,0].round(1))
 print('tails',stat[:,:,4].round(1))
 print('delta each',stat[:,:,3].round(1))
