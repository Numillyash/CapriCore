from mix47 import *
def score(k):
 x=inp(k)
 t=inp('ref')
 d=details(x)
 print(k,d[[3,4,5,6,8,10,11]].round(3),sub(x,refs if k=='ref' else segs if k=='46B' else warp(segs)), 'db',round(abs(bands(ltas(x))[:13]-bands(ltas(t[:-30000]))[:13]).mean(),2),flush=True)
for k in ['nB','nC','nA','nlead','46B','ref']:score(k)
