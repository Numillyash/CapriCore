from first import *
def perf(form,semi,boost=False):
 x=inp('dry')
 # Render from the dry input once. Raise resonance frequencies and pitch independently.
 m=call(pm.Sound(x,S*form),'To Manipulation',.005,125,615)
 tier=call(m,'Extract pitch tier')
 d=call(m,'Extract duration tier')
 for t,k in speed:
  call(d,'Add point',t/form,k*form)
 call([d,m],'Replace duration tier')
 n=call(tier,'Get number of points')
 ts=np.array([call(tier,'Get time from index',j) for j in range(1,n+1)])
 orig=np.array([call(tier,'Get value at index',j) for j in range(1,n+1)])
 u=ts*form
 st=12*np.log2(np.interp(u,*curve.T)*form/orig)
 st=nd.gaussian_filter1d(np.clip(st,-2.5,9.),3.7)
 st*=np.interp(u,[0,1.3,1.9,2.4,3.2,3.66,4.0,4.4,4.9,5.25,5.55,5.94,6.18,6.32],[.80,.84,.83,.80,.83,.96,.96,.87,.94,.96,1.025,1.,.86,.75])
 st+=semi-12*np.log2(form)
 if boost:
  st+=np.interp(u,[0,.15,.25,.35,.55,.72,.93,1.14,1.36,1.6,1.76,1.93,2.09,2.3,2.58,2.86,3.2,3.48,3.8,4.05,4.28,4.55,4.89,5.04,5.32,5.43,5.64,5.83,6.07,6.20,6.3],[-.65,-.35,-.65,-.3,-.25,-.25,-.36,.1,-.15,.12,.27,.12,-.52,-.28,-.35,.2,.05,-.36,-.19,.1,-.35,-.4,-.05,-.08,-.2,.3,-.22,.25,1.55,1.3,.3])
 for j,(t,f,step) in enumerate(zip(ts,orig,st),1):
  call(tier,'Remove point',j)
  call(tier,'Add point',t,f*2**(step/12))
 call([tier,m],'Replace pitch tier')
 y=call(m,'Get resynthesis (overlap-add)').values[0].copy()
 return match(x,signal.resample_poly(y,1000,round(form*1000))[:176016])
def bright(x,g=1.):
 return eq(x,[0,160,260,400,560,780,930,1140,1310,1540,1720,1950,2200,2550,3000,3250,3550,3900,4300,4900,5500,7000,9200,12000],g*np.array([-9,-7,-5,-3.3,-1.3,-2.,-3.1,-3.6,-2.1,1.0,1.2,2.6,1.8,2.2,4.4,4.8,3,1.1,-.5,3.6,4.1,4,0,-6]))
def layers(x):
 return [hold(x,layer(x,k)) for k in [.76,-3]]
def remake(x,a,b,boost=1.,hi=.56,lo=.48):
 # more direct foreground. Pull some low midrange out of shifted voices before blend
 lead=bright(x,boost)
 A=micro(a,4.,1.1,1.5,2.73);B=micro(b,6.,.95,1.12,2.38)
 wet=hi*A+lo*B
 side=eq(wet,[0,150,310,500,700,1100,1400,1750,2500,3000,3800,5300,7800,12000],[-18,-9,-5,-1,-1.3,-3,-1.6,1,1.5,3,1,1,-1,-8])
 side+=.105*micro(band(a+b,500,4400),38,.75,.73,1.07)
 y=lead+side
 return match(x,y+.13*grit(y))
def savecand(k,form,semitones,boost):
 x=perf(form,semitones,boost)
 a,b=layers(x)
 np.savez(p/(k+'.npz'),x=x,a=a,b=b)
 write48(k,remake(x,a,b))
 write48(k+'-lead',x)
 print(k,len(x),sub(x,warp(segs)),flush=True)
 hear(k)
if __name__=='__main__':
 for args in [('x1',1.06,1.1,True),('x2',1.125,1.3,True),('x3',1.,1.,False),('x4',1.185,1.85,True)]:
  savecand(*args)
