from take import *
def local(k,a,b,step=.02):
 x=gain(sig(k));f,t,z=easy(x);e=z[:,20:520].sum(1)
 for s in np.arange(a,b,step):
  i=np.argmin(abs(t-s))
  sm=nd.gaussian_filter1d(z[i],14)
  maxima=signal.find_peaks(sm[:420])[0];peaks=[int(q*10) for q in maxima if sm[q]>sm.max()*.09 and q>=20]
  print(f'{s:.2f} {int(db(e[i]))} {int(db(z[i,500:].sum()))}',','.join(map(str,peaks)))
if __name__=='__main__':
 for k in ['ref','x1']:
  for a,b in ([(3.44,4.14),(5.94,7.77)] if k=='ref' else [(3.12,3.98),(5.26,7.19)]):
   print(k,a);local(k,a,b,.035)
