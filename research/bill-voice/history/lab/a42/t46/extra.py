from ratios import *
import sys
sys.path.insert(0,str(Path('..').resolve()))
os.chdir('..')
from proto import c,man,raw
os.chdir('a42')
keys=[int(Path(k).stem) for k in B]
u=[]
for i in range(1,151):
 x=raw_data=0
 os.chdir('..')
 x=raw(i)
 os.chdir('a42')
 u.append(ratio(x))
ar=np.array(u)*1000
np.save('t46/all.npy',ar)
for subset in ['control','test','fullB']:
 ix=[i for i in range(150) if (c[i]['group_B']=='0' if subset=='control' else c[i]['group_B']=='1' and (subset=='fullB' or i+1 not in keys))]
 z=ar[ix,:];a=z[:,68:86].mean(1);b=.5*(z[:,43:57].mean(1)+z[:,100:114].mean(1))
 print(subset,len(ix),sum(a>b),np.median(a-b),np.mean(z,0)[60:100].argmax()+60,np.mean(a),flush=True)
