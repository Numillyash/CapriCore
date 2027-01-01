from match import *
for k in 'BAC':
 x=sig('fin'+k)
 t=np.arange(len(x))/S
 q=eq(x,[0,160,320,480,750,1200,2200,4000,8000,12000],[0,2.4,4,4,3.8,0,-2,-4,-1,0])
 w=np.interp(t,[6.166,6.213,6.269,6.313],[0,1,1,0])
 write48('m'+k,x*(1-w)+q*w)
