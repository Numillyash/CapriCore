from p52 import *
import t52.tweak as tweak
from rate import measures
import inspect
out=Path('t53')
keys=['tak','door','why','hush','94']
def old(k):return get('m94' if k=='94' else 'r'+k)
def outwrite(key,x):
 z=gain(x)
 assert np.isfinite(z).all() and abs(z).max()<.96
 sf.write(out/(key+'.wav'),z,24000,subtype='PCM_24')
def make94(x,a,b,u):
 air=power(band(x,4800,10000),19);vo=power(band(x,130,3200),19)
 gate=nd.uniform_filter1d((vo/(vo+1.4*air+.04*rms(x)))**1.13,465)
 A=micro(a,4.85,.86,1.14,2.4); B=micro(b,8.35,.67,1.36,1.75)
 wet=eq(.61*A+.657*B,[0,100,390,780,1140,1540,2000,3100,3800,5100,6700,12000],[-22,-14,-2,-1,-1.7,-.5,1.2,2,1.5,-1,-3,-9])
 echo=micro(band(a+b,510,4400),37,.75,.73,1.07)
 drive=np.interp(u,[0,.5,.75,1.22,1.55,1.92,2.11,2.33,2.63,2.85],[1.39,1.43,1.19,1.35,1.53,1.35,1.07,1.02,1.09,1])
 y=x+(wet*(.21+.84*gate)+.16*echo)*drive
 y+=drive*.148*grit(y)
 y=eq(y,[0,155,300,450,575,770,910,1210,1560,1850,2440,3100,3380,3900,4280,4700,6100,8300,12000],[-10,-6,-2,.75,2.1,-.65,-.9,-2.16,-.54,2.1,1.28,1.,1.,-1.6,-3.6,-1.25,1.9,1,-6])
 y=tone(dynamic(y,.38),.53)
 y=room(compress(y,.29),.25)
 x=gain(y)
 z=shape(x,[0,.2,.4,.7,.84,1.1,1.55,1.73,1.91,2.12,2.31,2.47,2.69,2.85,3.18],[1.3,1.5,1.86,.6,.51,.51,.67,.95,1.36,2.95,.5,-1.7,-1.9,-1.9,-2.36])
 z=eq(z,[0,190,260,340,500,680,850,1130,1490,1820,2130,2600,3300,4200,5000,6900,9200,12000],[-8,-5,-3,.5,2,.8,-1.1,-.53,1.23,1.45,1.3,2.45,2,1.54,1.13,-1,0,-1])
 return room(z,.18)
def render(k,atten,extra=0,debug=False):
 data=np.load(d/(k+'.npz'))
 x,a,b,u=[data[q] for q in ['x','a','b','u']]
 a=a*10**(-atten/20);b=b*10**(-(atten+extra)/20)
 if k=='94':return gain(make94(x,a,b,u))
 # Pass scaled doubles to both the main mix and the 53ms reflection.
 f=inspect.getsource(mix52).replace('def mix52(', 'def newmix(').replace("t=np.load(d/(k+'.npz'))","t=inputs")
 v=inspect.getsource(tweak.afx).replace('def afx(', 'def newafx(').replace("t=np.load(d/(k+'.npz'))","t=inputs").replace('y=mix52(','y=newmix(')
 if debug:
  f=f.replace(' y=x+weight',""" q=weight*(wet*(.21+.84*gate)+.127*echo)*drive
 print(k,atten,'total and peak frame relative dB',round(20*np.log10(rms(q)/rms(x)),2),round(np.percentile(20*np.log10((power(q,110)+1e-8)/(power(x,110)+1e-8))[power(x,110)>.6*rms(x)],90),2))
 y=x+weight""")
 ns=dict(globals(),atten=atten,inputs=dict(x=x,a=a,b=b,u=u))
 exec(f+'\n'+v,ns)
 return gain(ns['newafx'](k,1.18,.136,.225))
def disp(key,y):
 c,v=measures(y)
 print(key,'harmonic contrast,near,low',v.round(3),flush=True)
if __name__=='__main__':
 disp('ref',get('srcref')[int(S*.34):int(S*4.9)])
 for k,cut in zip(keys,[4.5,7,6,8,2]):
  z=render(k,0,debug=True);print(k,'check',np.max(abs(z-old(k))))
  assert abs(z-old(k)).max()<.00002
  disp('old',z)
  for name,db in [('m',cut),('s',cut+2.5)]:
   y=render(k,db,debug=True);outwrite(name+k,y)
   disp(name,y)
