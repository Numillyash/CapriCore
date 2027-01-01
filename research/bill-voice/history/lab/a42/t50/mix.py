from lab import *
def shape(y,sp,db):return y*10**(np.interp(np.arange(len(y))/S,sp,db)/20)
def adj(y,changes,form=1,tempo=None):
 m=call(pm.Sound(y,S*form),'To Manipulation',.005,125,640)
 tier=call(m,'Extract pitch tier')
 d=call(m,'Extract duration tier')
 if tempo is None:tempo=[(0,1)]
 for t,k in tempo:call(d,'Add point',t/form,form*k)
 call([d,m],'Replace duration tier')
 n=call(tier,'Get number of points')
 for j in range(1,n+1):
  t=call(tier,'Get time from index',j);orig=call(tier,'Get value at index',j)
  sem=np.interp(t*form,*np.array(changes).T)
  call(tier,'Remove point',j);call(tier,'Add point',t,orig*2**(sem/12)/form)
 call([tier,m],'Replace pitch tier')
 z=call(m,'Get resynthesis (overlap-add)').values[0].copy()
 z=signal.resample_poly(z,1000,round(form*1000))
 return match(y,z)
def trim(y,a,b,fade=.007):
 v=y[round(a*S):round(b*S)].copy();n=round(fade*S)
 v[:n]*=np.linspace(0,1,n);v[-n:]*=np.linspace(1,0,n)
 return v
def silence(t):return np.zeros(round(S*t))
def make(ten=False,amount=1,form=1.044,space=.117):
 y=gain(read(12));z=gain(read(10))
 # Keep final shout intact
 C=[(0,.35),(.22,.2),(.46,.3),(.77,.15),(.93,.65),(1.2,.83),(1.43,1.3),(1.59,1.95),(1.78,1.51),(1.97,1.92),(2.2,2.1),(2.32,2.94),(2.47,3.54),(2.61,2.43),(2.73,1.2),(3.1,.75),(3.32,1.01),(3.53,.61),(3.75,.0),(3.92,-.42),(4.05,.94),(4.28,2.54),(4.46,3.49),(4.6,3.18),(4.76,1.88),(4.93,2.61),(5.15,3.36),(5.45,3.35),(5.62,3.02),(5.77,1.7),(5.9,3.1),(6.13,3.53),(6.24,3.25),(6.46,4.14),(6.55,3.64)]
 v=adj(y[:round(S*6.58)],[(t,step*amount) for t,step in C],form)
 v=shape(v,[0,.33,.79,.97,1.13,1.39,1.71,2.01,2.23,2.41,2.61,2.74,2.98,3.22,3.57,3.85,4.32,4.52,4.8,5.04,5.16,5.48,5.84,6.12,6.29,6.43,6.57],[0,.4,.5,.75,1,1.3,.6,1,1.65,2,-1,0,1,.65,0,-.8,1,1,1.42,.3,1,.82,.8,1.8,2.5,2,1.7])
 if ten:
  seg=adj(z,[(0,1.9),(.6,1.9),(.9,1.67),(1.06,1.12),(1.23,2.5),(1.4,2.44),(1.6,3.38),(1.73,2.32)],form,[(0,1.03),(.9,1.09),(1.3,1.09),(1.6,1.2),(1.7,1.37),(1.9,1)])
  q=trim(seg,.393,1.897,.016)
  q=shape(q,[0,.3,.8,.99,1.17,1.4,1.5],[1,1,.3,1,2.7,3.1,3.4])
  head=np.r_[trim(v,.015,5.076),q]
 else:head=trim(v,.015,6.55,.016)
 last=trim(y,6.576,7.56)
 last=shape(last,[0,.062,.141,.216,.33,.475,.61,.725,.85,.926],[3,6.2,5,1.6,3,2.4,2.2,3.9,4.9,2])
 return np.r_[head,silence(space),last,silence(.26)]
def room(y,amt=.14):
 h=np.arange(round(S*.42))/S
 ir=np.random.default_rng(42).standard_normal(len(h))*np.exp(-h*15)*(h>.019); ir/=np.linalg.norm(ir)
 return y+amt*signal.fftconvolve(band(y,350,4600),ir)[:len(y)]
def fx(x,a,b,strength=1,mode=1):
 t=np.arange(len(x))/S
 air=power(band(x,4800,10000),22)
 vo=power(band(x,130,3200),22)
 gate=nd.uniform_filter1d((vo/(vo+1.5*air+.04*rms(x)))**1.25,540)
 A=micro(a,4.3,.82,1.12,2.51); B=micro(b,6.6,.64,1.29,1.81)
 wet=eq(.51*A+.54*B,[0,100,390,780,1140,1540,2000,3100,3800,5100,6700,12000],[-22,-14,-2,-1,-1.7,-.5,1.2,2,1.5,-1,-3,-9])
 wet+=.135*micro(band(a+b,510,4400),37,.75,.73,1.07)
 y=x+strength*wet*(.21+.84*gate)*np.interp(t,[0,1.6,2.3,2.7,3.6,4.7,5.4,6.3,6.6,7.6],[1.,1.1,1.15,.99,.9,1.05,1.,1.19,1.3,1.47])
 y+=np.interp(t,[0,2,3.9,4.6,5.7,6.53,6.69],[.105,.13,.084,.11,.14,.12,.19])*grit(y)
 y=eq(y,[0,155,300,450,575,770,910,1210,1560,1850,2440,3100,3380,3900,4280,4700,6100,8300,12000],[-10,-6,-2,-.4,1,.2,-.9,-1.6,-.4,2.4,1.6,1,1.1,-1.4,-3.6,-1.6,1.1,.4,-6])
 y=dynamic(y,.39)
 return room(y,.16)
if __name__=='__main__':
 for k,args in [('A',()),('B',(True,)),('C',(False,.51,1.022,.08))]:
  x=make(*args)
  a,b=layers(x)
  np.savez(T/(k+'.npz'),x=x,a=a,b=b)
  write(k+'0',x)
  write(k,fx(x,a,b))
  print(k,len(x)/S,flush=True)
