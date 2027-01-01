from scout import *
import multiprocessing as mp
def harm(args):
 n,i,x=args
 x=(x/(np.std(x)+1e-10)).astype('f')
 W=1248
 S=abs(rfft(np.lib.stride_tricks.sliding_window_view(x,W)[::336]*np.hanning(W).astype('f'),4096))
 hz=np.arange(135,511,1)
 f=np.arange(2049)*24000/4096
 L=(np.maximum(S-.004*S.max(),0))**.64
 E=nd.gaussian_filter1d(L,12,axis=1)
 B=(L-.68*E)/(E+.04*L.max())
 # score first 6 expected harmonics, penalties for 0.5x
 h=np.arange(.5,6.1,.5);fr=hz[:,None]*h[None,:]
 weights=np.where(h%1==0,1,-.72)
 score=(B[:,(fr*4096/24000).round().astype(int)]*weights).sum(-1)
 g=hz[score.argmax(1)]
 ok=score.max(1)>6
 mask=ok&(g>=185)&(g<=485)
 vals=(np.arange(1,9)*g[:,None]*4096/24000).round().astype(int)
 tr=np.arange(len(g))[:,None]
 # refine pitch
 rr=vals[:,:,None]+np.arange(-5,6)
 v=S[tr[:,:,None],rr];k=rr[:,:,0]+v.argmax(2)
 a=S[tr,k-1];b=S[tr,k];c=S[tr,k+1]
 pos=(k+np.clip(.5*(a-c)/(a-2*b+c+1e-10),-1,1))*24000/4096
 delta=(pos-g[:,None]*np.arange(1,9))
 wt=np.sqrt(b)*(abs(delta)<24)
 g=g+(wt*delta).sum(1)/((wt*np.arange(1,9)).sum(1)+1e-10)
 ok=mask
 G=g[ok]
 # folded spectra over harmonics
 off=np.arange(-250,251,2)
 curves=[]
 for unit in ['Hz','ct']:
  tracks=[]
  for h in range(1,14):
   sf=G[:,None]*h
   loc=sf+off if unit=='Hz' else sf*2**(off/1200)
   k=(loc*4096/24000).round().astype(int)
   v=L[ok][np.arange(len(G))[:,None],abs(k)]
   tracks.append(v.sum(0)/max(1,len(G)))
  curves.append(tracks)
 return np.array(curves),np.array([np.median(G) if len(G) else 0,ok.mean()])
if __name__=='__main__':
 with mp.Pool(5) as pool:
  a,m=zip(*pool.map(harm,list(ex())))
 np.savez('harm',a=a,m=m)
