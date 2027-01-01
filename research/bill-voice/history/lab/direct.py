from dep import *
def direction(x):
 f,t,X=s.stft(x.astype('f'),24000,nperseg=1536,noverlap=1344,nfft=4096)
 E=abs(X.T)
 m=(nd.maximum_filter1d(E,9,axis=1)==E)&(E>.007*E.max())&(f>900)&(f<8500)
 a=[]
 for mag,flags in zip(E,m):
  j=np.flatnonzero(flags)
  p=(j+.5*(mag[j-1]-mag[j+1])/(mag[j-1]+mag[j+1]-2*mag[j]+1e-10))*24000/4096
  u,v=np.triu_indices(len(j),1)
  a.append(np.array([1200*np.log2(p[v]/p[u]),20*np.log10(mag[j[v]]/mag[j[u]])]))
 return np.concatenate(a,axis=1)
def analyze(a):
 u,v=np.concatenate(a,axis=1);out=[]
 for mid,d in [(300,22),(75,15),(375,18)]:
  def diff(mask):
   k=abs(u[mask]-mid)
   return (k<d).sum()-.5*((k>1.3*d)&(k<3.3*d)).sum()
  out.append([round(diff(k)) for k in [v<-6,abs(v)<=6,v>6]])
 return out
if __name__=='__main__':
 L=pickle.load(open('testset','rb'))
 for mix in [[1,.14,.21],[1,.55,.65],[1,.85,1]]:
  print(mix,analyze([direction(x+mix[1]*lo+mix[2]*hi) for x,lo,hi in L]))
 for g in ['0','1']:
  arr=[direction(raw(i+1)) for i,r in enumerate(c) if r['group_B']==g]
  print(g,analyze(arr))
