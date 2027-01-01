from a import *
y=sf.read('t49/g.wav')[0]
t=np.arange(len(y))/S
for k,sec,b in [('l',5.462-.093,5.534-.093),('o',5.456-.093,5.540-.093)]:
 seg=y[round(sec*S):round(b*S)]
 m=call(pm.Sound(seg,S),'To Manipulation',.005,125,615)
 d=call(m,'Extract duration tier')
 call(d,'Add point',.035,.152/((b-sec)))
 call([d,m],'Replace duration tier')
 v=call(m,'Get resynthesis (overlap-add)').values[0].copy()
 q=np.interp(t-3.448,np.arange(len(v))/S,v,left=0,right=0)
 w=np.interp(t,[3.444,3.456,3.60,3.624],[0,1,1,0])
 z=y*(1-w)+q*w*np.interp(t,[3.447,3.453,3.52,3.543,3.57,3.595],[0,1.,1.16,1.,.76,0])
 write(k,z)
