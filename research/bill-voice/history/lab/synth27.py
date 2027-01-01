from follow27 import *
from dep import shift
from narrow import find
def syn(z):
 x=z[-1];y=shift(x,.4)
 out=[]
 for lag in (0,12,18,24,30,36,48):
  d=np.pad(y,(lag*24,0))[:len(x)]
  for gain in [.10,.25,.5,1.]:
   sig=x+gain*d
   out.append(trace40(sig,w=1536))
 return out
if __name__=='__main__':
 with mp.Pool(5) as pool:
  np.save('sy27',pool.map(syn,[z for z in ex() if z[0] in ['new','old']]))
