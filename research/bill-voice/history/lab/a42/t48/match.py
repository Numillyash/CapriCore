from finaltest import *
def spectrum(x):
 f,t,z=signal.stft(x,S,nperseg=768,noverlap=648,nfft=1536)
 h=abs(z.T)**2
 v=h[:,13:315].sum(1)
 V=h[:,300:610].sum(1)
 u=nd.gaussian_filter(h,(2,11))
 env=db(u+v[:,None]*2e-6+1e-10)
 return f,t,z,v,V,env
anchors=np.array([[0,.19],[.128,.33],[.234,.485],[.34,.565],[.53,.715],[.755,.95],[.81,1.04],[1.058,1.268],[1.29,1.443],[1.57,1.738],[1.86,2.033],[2.012,2.143],[2.20,2.355],[2.46,2.653],[2.664,2.932],[2.9,3.167],[3.25,3.58],[3.37,3.696],[3.60,3.918],[3.74,4.048],[3.95,4.156],[4.13,4.331],[4.38,4.537],[4.59,4.721],[4.82,5.035],[5.04,5.204],[5.29,5.431],[5.54,5.73],[5.72,5.94],[5.86,6.11],[6.077,6.288],[6.19,6.39],[6.34,6.489],[6.58,6.596],[6.7,6.76],[6.89,6.95],[7.08,7.218],[7.20,7.43],[7.33,7.58]])
def conform(x,bias=.5):
 f,t,z,v,V,env=spectrum(x)
 _,tr,_,v2,V2,env2=spectrum(gain(inp('ref')))
 path=np.interp(t,*anchors.T)
 # spectrum shape only, with constrained shifts, no pitch/phase copied
 U=np.interp(path,tr,np.arange(len(tr)))
 j=U.astype(int)
 d=(U-j)[:,None]
 r=(1-d)*env2[j]+d*env2[j+1]
 D=r-env
 D-=np.median(D[:,35:228],axis=1,keepdims=True)
 conf=np.interp(path,tr,v2/(v2+V2+v2.max()*.006))*v/(v+V+v.max()*.006)
 soft=nd.gaussian_filter1d(conf,2)
 soft*=np.interp(t,[0,6.45,6.69,7.334],[.96,1,.2,.08])
 freq=np.interp(f,[0,300,550,3400,4000,5200,11000],[0,.54,1,1,.75,.19,0])
 eqdb=nd.gaussian_filter(np.clip(D,-10,10),(3,3))*soft[:,None]*freq[None,:]
 z*=10**(bias*eqdb.T/20)
 y=signal.istft(z,S,nperseg=768,noverlap=648,nfft=1536)[1][:len(x)]
 return y*np.clip((exp(x,65)+.16*rms(x))/(exp(y,65)+.16*rms(x)),.72,1.53)
if __name__=='__main__':
 for k in ['low','mid','high']:
  for j,m in enumerate([.7,1.05]):
   x=sig(k+'orig');y=conform(x,m)
   write48(k+str(j),y)
