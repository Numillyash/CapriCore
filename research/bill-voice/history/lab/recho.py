from report import *
import pickle
a=pickle.load(open('e27','rb'))
AC,C,fr,fl,sp=zip(*a)
C=list(C);AC=np.array(AC);fr=np.array(fr);fl=np.array(fl)
if __name__=='__main__':
 for g in groups:
  v=AC[g].mean(0);w=np.concatenate([C[i] for i in g])
  print(ty[g[0]],ids[g[0]],'AC',peaks(abs(v),4,172,1400,1/24,1000),peaks(abs(v),4,1400,11000,1/24,1000))
  print('loc',peaks(w.std(0)-nd.gaussian_filter1d(w.std(0),16),4,175,None,1/24,1000),'flux',peaks(fl[g].mean(0),3,9,None,4,1000),'spec',peaks(fr[g].mean(0),3,10,None,4,1000))
