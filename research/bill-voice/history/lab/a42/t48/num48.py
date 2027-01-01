from an import *
for name in ['ref','dry','nB','finA','finB','finC']:
 x=sig(name);t,h,u,w,e=marks(x);times=refs if name=='ref' else segs if name=='dry' else warp(segs)
 print(name,len(x),loudness(x).round(2),np.max(abs(x)).round(2),np.median(h[u]),sub(x,times),met(name)[1])
 print(met(name)[0][[6,13,17,18]].round(2))
