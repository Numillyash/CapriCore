from test53 import *
import test53
from make import light
from utility import loudness
P=Path('t54')
def write(k,z):
 z=gain(z)
 assert abs(z).max()<.96 and abs(loudness(z)+22.5)<.2 and np.isfinite(z).all()
 sf.write(P/(k+'.wav'),z,S,subtype='PCM_24')
def adjust(cut,lower,rv,dist,refl,focus=0,debug=False,path='t52/94.npz'):
 data=np.load(path)
 x,a,b,u=[data[q] for q in ['x','a','b','u']]
 t=np.arange(len(x))/S
 a=a*10**(-cut/20)
 b=b*10**(-(cut+lower)/20)
 air=power(band(x,4800,10000),19);vo=power(band(x,130,3200),19)
 gate=nd.uniform_filter1d((vo/(vo+1.4*air+.04*rms(x)))**1.13,465)
 A=micro(a,4.85,.86,1.14,2.4); B=micro(b,8.35,.67,1.36,1.75)
 wet=eq(.61*A+.657*B,[0,100,390,780,1140,1540,2000,3100,3800,5100,6700,12000],[-22,-14,-2,-1,-1.7,-.5,1.2,2,1.5,-1,-3,-9])
 echo=micro(band(a+b,510,4400),37,.75,.73,1.07)
 drive=np.interp(u,[0,.5,.75,1.22,1.55,1.92,2.11,2.33,2.63,2.85],[1.39,1.43,1.19,1.35,1.53,1.35,1.07,1.02,1.09,1])
 q=(wet*(.21+.84*gate)+refl*echo)*drive
 if debug:print('input dB',20*np.log10(rms(q)/rms(x)))
 y=x+q
 y+=drive*dist*grit(y)
 y=eq(y,[0,155,300,450,575,770,910,1210,1560,1850,2440,3100,3380,3900,4280,4700,6100,8300,12000],[-10,-6,-2,.75,2.1,-.65,-.9,-2.16,-.54,2.1,1.28,1.,1.,-1.6,-3.6,-1.25,1.9,1,-6])
 y=tone(dynamic(y,.38),.53)
 y=room(compress(y,.29),rv*.25)
 x=gain(y)
 z=shape(x,[0,.2,.4,.7,.84,1.1,1.55,1.73,1.91,2.12,2.31,2.47,2.69,2.85,3.18],[1.3,1.5,1.86,.6,.51,.51,.67,.95,1.36,2.95,.5,-1.7,-1.9,-1.9,-2.36])
 z=eq(z,[0,190,260,340,500,680,850,1130,1490,1820,2130,2600,3300,4200,5000,6900,9200,12000],[-8,-5,-3,.5,2,.8,-1.1,-.53,1.23,1.45,1.3,2.45,2,1.54,1.13,-1,0,-1])
 if focus:
  z=eq(z,[0,260,380,550,750,910,1200,1520,2020,2900,3700,5100,6700,9100,12000],np.array([0,-1.1,-.8,0,1.6,2.8,2.3,1.2,.7,-.86,-1.15,.88,1.26,-1,-1])*focus)
 return gain(room(z,rv*.18))
if __name__=='__main__':
 assert abs(adjust(2,0,1,.148,.16,0,True)-sf.read('t53/f94.wav')[0]).max()<.00001
 for n,p in enumerate([(7,0,.53,.1,.085,0),(8,1,.37,.09,.08,.72),(10,1.5,.28,.072,.062,.94)]):
  z=adjust(*p,debug=True);write('a'+str(n),z)
 write('midtak',light('tak',4))
