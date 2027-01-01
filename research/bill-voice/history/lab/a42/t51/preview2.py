from third import *
def hint(k,seq):
 x=read(k);out=[]
 for a,b in zip(seq,seq[1:]):out.extend((trim(x,a,b,.002),silence(.23)))
 sf.write('t51/c'+k+'.wav',gain(np.concatenate(out)),24000)
hint('ref',[.185,.51,.94,1.125,1.482,1.84,2.068,2.27,2.51,2.624,2.87,3.375,3.705,4.052,4.37,4.63,5.115,5.72,6.02,6.445,6.765,7.9])
hint('12',[0,.94,1.91,2.28,2.726,3.51,3.96,4.62,5.075,5.71,6.365,6.575,7.018,7.59])
