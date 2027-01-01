from track import *
from dsp import *
from parselmouth.praat import call
from fx43 import layer,mix
def prosody(x):
 # local changes to the pitch track of the dry mono take
 sound=pm.Sound(x,S)
 m=call(sound,'To Manipulation',.005,125,535)
 tier=call(m,'Extract pitch tier')
 pts=[(0,5.25),(.1,5.25),(.2,4.75),(.28,4.75),(.38,4.6),(.495,3.55),(.60,4.05),(.66,3.65),(.725,2.1),(.80,.2),(.995,1.9),(1.105,1.55),(1.22,1.05),(1.33,.75),(1.47,.1),(1.55,0),(1.64,.15),(1.745,1.95),(1.845,2.35),(1.99,.85),(2.09,.55),(2.24,2.6),(2.32,2.5),(2.46,.65),(2.55,-1.7),(2.63,-1.7),(2.72,.1),(2.78,.7),(3.25,2.3),(3.42,2.1),(3.55,2.65),(3.75,3.15),(3.87,3.35),(3.96,2.4),(4.05,2.3),(4.18,1)]
 u,v=np.array(pts).T
 for j in range(1,call(tier,'Get number of points')+1):
  t=call(tier,'Get time from index',j)
  f=call(tier,'Get value at index',j)
  call(tier,'Remove point',j)
  call(tier,'Add point',t,f*2**(np.interp(t,u,v)/12))
 call([tier,m],'Replace pitch tier')
 dur=call(m,'Extract duration tier')
 for t,k in [(0,1),(.09,1.15),(.22,1.14),(.27,1),(.38,1),(.40,1.3),(.48,1.3),(.51,1),(.6,1),(.65,1.13),(.74,1.13),(.79,1),(3.75,1),(3.81,1.14),(3.90,1.14),(3.95,1)]:
  call(dur,'Add point',t,k)
 call([dur,m],'Replace duration tier')
 # time map from the duration curve
 t0=np.arange(len(x))/S
 t1=np.cumsum(call(dur,'Get value at time',0)*np.zeros_like(t0)+np.interp(t0,*np.array([(call(dur,'Get time from index',j),call(dur,'Get value at index',j)) for j in range(1,call(dur,'Get number of points')+1)]).T))/S
 z=call(m,'Get resynthesis (overlap-add)').values[0].copy()
 # insert/shorten quiet spaces between words. All times refer to source.
 for t,d in [(2.952,-.108),(.907,.136),(.552,.177),(.316,.141)]:
  i=round(t1[round(t*S)]*S)
  w=int(.008*S)
  if d<0:
   a=i+int(d*S/2);b=i-int(d*S/2)
  else:a=b=i
  z[a-w:a]*=np.linspace(1,0,w)
  z[b:b+w]*=np.linspace(0,1,w)
  z=np.r_[z[:a],np.zeros(max(round(d*S),0)),z[b:]]
 return same(x,z)
if __name__=='__main__':
 x=read(dry)
 z=prosody(x)
 out=mix(z,layer(z),.475,0)
 sf.write('t45/case.wav',out,S,subtype='FLOAT')
 sf.write('t45/ps.wav',z,S,subtype='FLOAT')
 tt,h,w,e=tracking(z)
 for t in np.arange(.05,tt[-1],.05):
  i=np.argmin(abs(tt-t))
  if e[i]>e.max()-19:print('%.2f %3d %.1f %d'%(t,h[i],w[i],e[i]-e.max()),end=' | ')
 print()
