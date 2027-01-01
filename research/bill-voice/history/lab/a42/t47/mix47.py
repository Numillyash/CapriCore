from diffs import *
def color(x,amount=1):
 f=np.array([0,200,390,540,700,860,1100,1300,1500,1840,2120,2550,2920,3150,3420,3650,3980,4360,4670,5140,5890,6690,8000,12000])
 a=np.array([0,-1.1,-3.3,-1.9,.8,1,.4,0,1.9,1.25,1.25,1.6,2.7,2.5,1.4,-1.55,-2.1,1.4,1,-1.5,-1,0,-1.4,-1])
 w=signal.firwin2(321,f,10**(amount*a/20),fs=S)
 return match(x,signal.fftconvolve(x,w,mode='same'))
def micro(x,base,dep,r1,r2):
 t=np.arange(len(x))/S
 a=base+dep*(np.sin(2*np.pi*r1*t)+.47*np.sin(2*np.pi*r2*t+.45)+.18*np.cos(2*np.pi*.47*t))
 return np.interp(t-a/1000,t,x,left=0,right=0)
def blend(y,lead,near,deep,q=1.,hi=.51,lo=.56,amt=1):
 a=micro(near,4.0,1.27*q,1.50,2.73)
 b=micro(deep,5.1,1.06*q,1.12,2.38)
 echo=micro(band(.7*near+.63*deep,520,3800),32,.95,.73,1.07)
 ox=hi*a+lo*b+.16*echo
 u=lead+ox
 wet=ox+.096*grit(u)
 return color(match(y,lead+wet),amt)
def show(n,x):
 d=details(x)
 print(n,np.round(d[[3,4,5,6,8,10,11]],3),sub(x,warp(segs)),np.round(np.mean(abs(bands(ltas(x))[:13]-tar[:13])),2),flush=True)
if __name__=='__main__':
 tar=bands(ltas(inp('ref')[:-30000]))
 a=np.load(P/'parts.npz'); args=[a[k] for k in ('y','lead','near','deep')]
 show('A',inp('47A'))
 for i,p in enumerate([(.45,),(.82,),(1.2,),(.84,.375,.5),(.94,.58,.64),(.58,.42,.51),(.72,.48,.58,1.33)]):
  z=blend(*args,*p)
  write('z'+str(i),z)
  show(i,z)
