from test import *
def polish(x,scale=1.):
 hz=[0,125,280,440,530,670,780,930,1100,1230,1440,1690,1900,2200,2460,2700,3070,3370,3670,3980,4480,5190,6180,7500,9300,12000]
 adjust=[-13,-8,-4.8,-3.3,1,.4,-1.7,-2.3,-3,-3.4,-1,1,2.7,1.9,1,1.85,3.8,3.3,.44,-2.6,.6,3.7,4.2,4.3,1,-6]
 return eq(x,hz,np.array(adjust)*scale)
def vowel2(x):
 v=x.copy()
 a,b=round(3.564*S),round(3.755*S)
 t=np.arange(b-a)/S
 f=np.interp(t,[0,.04,.109,.15,.191],[5.58,5.622,5.676,5.705,5.718])
 c=np.interp(f*S,np.arange(len(x)),x)
 w=np.interp(t,[0,.027,.155,.191],[0,1,1,0])
 v[a:b]=c*w+x[a:b]*(1-w)
 return v
def render48(k,form,semitones,boost):
 if k!='mid':
  x=perf(form,semitones,boost)
  a,b=layers(x)
  np.savez(p/(k+'.npz'),x=x,a=a,b=b)
 else:x,a,b=load('x1')
 z=eff(x,a,b,.535,.515)
 y=dynamic(polish(z,.88),.47)
 y=accent(y)
 write48(k,vowel2(y))
 write48(k+'orig',y)
 print(k,flush=True)
 hear(k)
if __name__=='__main__':
 render48('mid',1.06,1.1,True)
 render48('low',1.06,0,False)
 render48('high',1.06,1.72,True)
