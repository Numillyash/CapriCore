from an import *
from take import layers,eq
from test import eff,dynamic, accent
from finaltest import polish
from scipy import signal
from parselmouth.praat import call
D=Path('t49')
x=inp('dry')
def write(k,y):
 assert np.isfinite(y).all();sf.write(D/(k+'.wav'),gain(y),S,subtype='PCM_24')
def make(strength=.65,cap=4.2,form=1.09,slope=.6):
 m=call(pm.Sound(x,S*form),'To Manipulation',.005,125,615)
 tier=call(m,'Extract pitch tier')
 d=call(m,'Extract duration tier')
 for t,k in speed:
  call(d,'Add point',t/form,form*(1+slope*(k-1)))
 call([d,m],'Replace duration tier')
 n=call(tier,'Get number of points')
 ts=np.array([call(tier,'Get time from index',j) for j in range(1,n+1)])
 orig=np.array([call(tier,'Get value at index',j) for j in range(1,n+1)])
 u=ts*form
 st=12*np.log2(np.interp(u,*curve.T)*form/orig)
 st=nd.gaussian_filter1d(np.clip(st,-2.5,9.),3.7)
 st*=np.interp(u,[0,1.3,1.9,2.4,3.2,3.66,4.0,4.4,4.9,5.25,5.55,5.94,6.18,6.32],[.80,.84,.83,.80,.83,.96,.96,.87,.94,.96,1.025,1.,.86,.75])
 st+=1.1+np.interp(u,[0,.15,.25,.35,.55,.72,.93,1.14,1.36,1.6,1.76,1.93,2.09,2.3,2.58,2.86,3.2,3.48,3.8,4.05,4.28,4.55,4.89,5.04,5.32,5.43,5.64,5.83,6.07,6.20,6.3],[-.65,-.35,-.65,-.3,-.25,-.25,-.36,.1,-.15,.12,.27,.12,-.52,-.28,-.35,.2,.05,-.36,-.19,.1,-.35,-.4,-.05,-.08,-.2,.3,-.22,.25,1.55,1.3,.3])
 if __name__=='__main__':print('prior',np.percentile(st,[10,50,90,100]),np.mean(st>6),np.median(st[u>4.5]))
 st=np.clip(strength*st+(1-strength)*1.,-.7,cap)
 st=nd.gaussian_filter1d(st,4.4)
 for j,(t,f,step) in enumerate(zip(ts,orig,st),1):
  call(tier,'Remove point',j);call(tier,'Add point',t,f*2**(step/12)/form)
 call([tier,m],'Replace pitch tier')
 y=call(m,'Get resynthesis (overlap-add)').values[0].copy()
 return match(x,signal.resample_poly(y,1000,round(form*1000)))
def human(x,a,b,level=1):
 t=np.arange(len(x))/S
 air=power(band(x,4800,10000),22)
 vo=power(band(x,130,3200),22)
 gate=nd.uniform_filter1d((vo/(vo+2*air+.04*rms(x)))**1.4,540)
 A=micro(a,4.3,.85,1.12,2.51)
 B=micro(b,6.6,.65,1.29,1.81)
 wet=eq(.48*A+.49*B,[0,100,390,780,1140,1540,2000,3100,3800,5100,6700,12000],[-22,-14,-2,-1,-1.7,-.5,1.2,2,1.5,-1,-3,-9])
 wet+=.09*micro(band(a+b,510,4400),37,.75,.73,1.07)
 y=x+level*wet*(.21+.84*gate)
 y+=.078*grit(y)
 y=eq(y,[0,155,300,475,770,910,1210,1560,1850,2440,3100,3380,3900,4700,6100,8300,12000],[-10,-6,-2,-1,-.7,-2,-2.9,-.6,1.7,1.3,3.3,2.8,-1,1.3,2,1.4,-6])
 y=dynamic(y,.42)
 return y
if __name__=='__main__':
 seed=np.load('t48/x1.npz')
 u,a,b=[seed[k] for k in ('x','a','b')]
 write('base',u);write('fx',eff(u,a,b,.535,.515));write('tone',dynamic(polish(u,.88),.47))
 write('cleaner',human(u,a,b))
 for k,options in [('m',(.59,4.3,1.085,.57)),('n',(.8,6,1.135,.66)),('r',(.05,2.,1.05,.15))]:
  y=make(*options)
  a,b=layers(y)
  np.savez(D/(k+'.npz'),x=y,a=a,b=b)
  write(k,human(y,a,b))
  write(k+'0',y)
