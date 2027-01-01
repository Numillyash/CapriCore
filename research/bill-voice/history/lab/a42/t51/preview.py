from third import *
def hint(k,seq):
 x=read(k);out=[]
 for a,b in zip(seq,seq[1:]):out.extend((trim(x,a,b,.002),silence(.23)))
 sf.write('t51/c'+k+'.wav',gain(np.concatenate(out)),24000)
hint('ref',[.165,.96,1.9,2.25,2.64,3.54,4.04,4.65,5.095,5.75,6.32,6.8,7.23,7.83])
hint('12',[0,.94,1.91,2.28,2.726,3.51,3.96,4.62,5.075,5.71,6.365,6.575,7.018,7.59])
