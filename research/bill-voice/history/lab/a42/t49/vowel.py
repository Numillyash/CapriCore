from a import *
y=sf.read('t49/g.wav')[0]
for k,sec,rate in [('h',5.462-.093,.865),('i',5.456-.093,.98)]:
 t=np.arange(len(y))/S
 v=signal.resample_poly(y[round(sec*S):round((sec+.154)*S)],1000,round(rate*1000))
 q=np.interp(t-3.455,np.arange(len(v))/S,v)
 w=np.interp(t,[3.434,3.456,3.55,3.584],[0,1,1,0])
 z=y*(1-w)+q*w*np.interp(t,[3.455,3.52,3.56,3.575],[1.,1.18,.92,0])
 write(k,z)
