from match import *
for name,k in [('A','low'),('B','mid'),('C','high')]:
 x=sig(k+'orig')
 z=conform(x,.78)
 t=np.arange(len(z))/S
 w=np.interp(t,[3.592,3.628,3.702,3.738],[0,1,1,0])
 q=eq(z,[0,460,760,1030,1450,1670,2150,2400,2900,3200,3800,4400,6000,12000],[0,-1,-1.5,-4,-10,-6,5,6,2,2,0,0,0,0])
 q*=np.clip((exp(z,50)+.0001)/(exp(q,50)+.0001),.6,1.3)
 z=z+w*(q-z)
 write48('fin'+name,z)
