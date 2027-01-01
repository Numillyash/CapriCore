from an import *
def write48(n,x):
 z=gain(x)
 assert np.isfinite(z).all() and abs(z).max()<.96
 sf.write(p/(n+'.wav'),z,S,subtype='PCM_24')
def eq(x,f,g):
 return signal.fftconvolve(x,signal.firwin2(513,f,10**(np.array(g)/20),fs=S),mode='same')
def clear(x,amount=1):
 return eq(x,[0,160,290,400,530,690,820,980,1180,1300,1450,1640,1900,2250,2640,3030,3260,3630,4020,4480,5000,5750,6580,7500,8900,10200,12000],amount*np.array([-9,-5,-3,-1.7,-.5,-1,-3,-1.5,-4,-1.8,1,1.35,2.4,1.5,1.75,3.8,2.6,1,1,3.7,4.7,5.6,7,5.7,4,0,-6]))
def tune(x,s):
 return signal.resample_poly(x,1000,round(1000*2**(s/12)))
if __name__=='__main__':
 x=inp('nB')
 write48('clear',clear(x))
 write48('up',tune(x,1.15))
 write48('both',tune(clear(x),1.15))
 write48('both2',tune(clear(x,.76),1.8))
 for k in ['clear','up','both','both2']:hear(k)
