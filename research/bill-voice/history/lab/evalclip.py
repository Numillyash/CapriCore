from shape29 import *
from show29 import specplot
yy=pickle.load(open('out29','rb'))
if __name__=='__main__':
 a=yy[0];specplot(list(zip(['Mid','Filter','Filter + mask','Removed'],a+[a[0]-a[2]])),'after',1.08,2.89)
 for j,y in enumerate(yy):
  print(j+51,np.round([db(v) for v in y],2),np.round([np.max(abs(v)) for v in y],2))
