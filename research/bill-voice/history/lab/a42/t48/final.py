from match import *
def patch(x):
 a,b=round(3.564*S),round(3.752*S)
 t=np.arange(b-a)/S
 f=np.interp(t,[0,.037,.13,.188],[5.58,5.619,5.70,5.744])
 c=np.interp(f*S,np.arange(len(x)),x)
 w=np.interp(t,[0,.024,.153,.188],[0,1,1,0])
 v=x.copy()
 v[a:b]=c*w*np.interp(t,[0,.095,.137,.157,.188],[1,1,.72,.01,0])+x[a:b]*(1-w)
 return v
if __name__=='__main__':
 for name,k in [('A','low'),('B','mid'),('C','high')]:
  x=sig(k+'orig')
  z=conform(patch(x),.83)
  write48('48'+name,z)
  print(name,len(z),sub(z,warp(segs)))
  hear('48'+name)
