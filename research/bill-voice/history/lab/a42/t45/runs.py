from scan2 import *
from track import tracking
params=[(0,0,0,0,0),(.04,.32,.13,.171,.77),(.09,.42,.14,.18,1.15),(.115,.55,.13,.195,1.45)]
if __name__=='__main__':
 rr=np.array([compact(read(k)) for k in R])
 print('ref',np.percentile(rr[:,[0,1,2,3,16,-1]],[25,50,75],axis=0).round(2),flush=True)
 for p in params:
  q=np.array([compact(color(read(k),p)) for k in sel])
  print(p,np.round(q[:,[0,1,2,3,16,-1]],2),'mae',np.abs(q[:,4:18]-np.median(rr,0)[4:18]).mean(1).round(2),flush=True)
