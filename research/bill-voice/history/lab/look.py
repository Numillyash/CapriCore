from proto import *
from collections import Counter
idx=np.array([i for i,d in enumerate(c) if d['group_B']=='0'])
groups=[np.arange(33),np.arange(50,63),np.arange(63,65),idx,np.setdiff1d(np.arange(150),idx)]
def peaks(x,n=7,a=1,b=None,step=1,fac=1,d=4):
 p=s.find_peaks(x,distance=d)[0];p=p[(p>=a)&(p<(b or len(x)))]
 return ' '.join('%g:%g'%(round(i*step,3),round(x[i]*fac,3)) for i in p[np.argsort(-x[p])[:n]])
if __name__=='__main__':
 p=csvdata('profiles');P=np.array([[float(a[str(i)]) for i in range(0,1531,3)] for a in p])
 for g in groups+[np.arange(150,154),np.arange(160,164),np.arange(170,174),[p.index(a) for a in p if a['set']=='V']]:
  x=P[g].mean(0)
  print(g[0],len(g),peaks(x,8,11,step=3),peaks(x-nd.gaussian_filter1d(x,14),8,22,step=3))
