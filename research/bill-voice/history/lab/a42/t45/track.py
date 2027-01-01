from metrics import *
def tracking(x):
 a=np.lib.stride_tricks.sliding_window_view(x,960)[::120]
 z=abs(rfft(a*np.hanning(960),4800))
 # sum whitened local peak salience per possible F0
 hh=np.arange(180,541,2)
 w=np.log1p(z/(np.percentile(z[:,:800],99)*.008))
 m=w-nd.gaussian_filter1d(w,17,axis=1)
 scores=np.zeros((len(a),len(hh)))
 for k in range(1,11):
  jj=np.round(hh*k/5).astype(int)
  scores+=m[:,jj]*(jj<=900)/k**.4
 scores=nd.gaussian_filter1d(scores,1,axis=0)
 return np.arange(len(a))*.005+.02,hh[scores.argmax(1)],scores.max(1),db((z[:,45:910]**2).sum(1))
if __name__=='__main__':
 for f in [ori,dry]:
  x=read(f);tt,h,w,e=tracking(x);pt,hh,v=pitch(x)
  print(f)
  for t in np.arange(.05,tt[-1],.05):
   i=np.argmin(abs(tt-t));j=np.argmin(abs(pt-t))
   if e[i]>e.max()-21:print('%.2f %3d/%3d %.1f %d'%(t,h[i],hh[j],w[i],e[i]-e.max()),end=' | ')
  print()
