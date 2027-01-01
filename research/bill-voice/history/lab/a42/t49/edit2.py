from a import *
def shape(y,sp,db):
 return y*10**(np.interp(np.arange(len(y))/S,sp,db)/20)
def one(k,lev,space,stretch):
 v=np.load(D/'n.npz')
 x,a,b=[v[h] for h in ('x','a','b')]
 t=np.arange(len(x))/S
 y=human(x,a,b,np.interp(t,[0,1.3,1.9,2.4,3.8,4.4,5.3,5.9,6.2,6.9],[.87,.98,1.09,.86,.92,1.,1.02,1.24,1.29,1.49])*lev)
 y=polish(y,.26)
 q=eq(y,[0,460,760,1030,1450,1670,2150,2400,2900,3200,3800,4400,6000,12000],[0,-1,-1.5,-4,-10,-6,5,6,2,2,0,0,0,0])
 q*=np.clip((exp(y,50)+.0001)/(exp(q,50)+.0001),.6,1.4)
 y+=np.interp(t,[3.385,3.435,3.516,3.57],[0,1,1,0])*(q-y)
 y=shape(y,[0,.16,.34,.65,.95,1.47,1.74,2.11,2.34,2.48,2.89,3.42,3.9,4.4,4.7,4.98,5.26,5.52,5.8,5.89,5.95,6.05,6.28,6.4,6.58,6.68,6.77,6.85,6.95],[-1,0,1,-1,0,1,0,2,0,-1,-1,1,0,1,0,2,0,1,.4,3,1,1,3,3,3,4,8,7,0])
 y[round(6.169*S):]+= .18*grit(y[round(6.169*S):])
 def at(t):return int(t*S)
 z=y[at(6.169):].copy()
 z[:at(.012)]*=np.linspace(0,1,at(.012))
 m=call(pm.Sound(z,S),'To Manipulation',.005,125,615)
 d=call(m,'Extract duration tier')
 for t,k1 in [(0,1),(.2,1.0),(.35,1.1),(.45,1.1),(.46,stretch),(.53,stretch),(.58,1.),(.64,1.25),(.69,stretch),(.74,1)]:
  call(d,'Add point',t,k1)
 call([d,m],'Replace duration tier')
 z=call(m,'Get resynthesis (overlap-add)').values[0].copy()
 w=at(.012)
 r=y[:at(4.702)].copy()
 r[-w:]=np.linspace(1,0,w)*r[-w:]+np.linspace(0,1,w)*y[at(4.795)-w:at(4.795)]
 r=np.r_[r,y[at(4.795):at(6.159)]]
 r[-at(.057):]*=np.linspace(1,0,at(.057))
 y=np.r_[r,np.zeros(at(space)),z,np.zeros(at(.15))]
 h=np.arange(at(.36))/S; ir=np.random.default_rng(42).standard_normal(len(h))*np.exp(-h*17)*(h>.019); ir/=np.linalg.norm(ir)
 y+=.123*signal.fftconvolve(band(y,350,4600),ir)[:len(y)]
 write(k,y)
for params in [('g',1.12,.154,1.55)]:one(*params)
