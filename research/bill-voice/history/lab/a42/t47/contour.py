from guide import *
from parselmouth.praat import call
# time mapping in source seconds and pitch landmarks in Hz. No waveform from the series.
curve=np.array([
(.10,365),(.16,410),(.21,385),(.25,310),(.32,351),(.41,355),(.48,320),(.56,370),(.64,323),
(.69,387),(.75,395),(.82,332),(.91,375),(1.00,343),(1.105,405),(1.19,412),(1.275,364),(1.38,408),(1.48,399),(1.52,362),(1.566,459),(1.614,395),(1.69,396),(1.755,437),(1.81,410),(1.866,433),(1.92,489),(1.975,452),(2.035,406),(2.097,326),(2.16,277),(2.30,370),(2.39,389),(2.435,323),(2.50,365),(2.61,321),(2.68,310),(2.77,370),(2.84,320),(2.9,297),(2.96,331),(3.18,329),(3.24,301),(3.40,435),(3.49,392),(3.55,338),(3.63,419),(3.74,437),(3.85,456),(3.925,448),(3.982,401),(4.048,477),(4.14,409),(4.23,344),(4.35,301),
(4.55,379),(4.66,382),(4.7,325),(4.82,352),(4.94,376),(5.02,385),(5.08,386),(5.19,403),(5.24,355),(5.325,371),(5.432,438),(5.51,409),(5.59,361),(5.73,398),(5.835,405),(5.894,385),(6.035,444),(6.125,403),(6.20,317),(6.29,235)])
speed=np.array([(0,1),(.09,1.08),(.175,1.38),(.26,1.13),(.65,1.04),(.78,1.11),(1.12,1.2),(1.34,1.13),(1.56,1.17),(1.76,1.27),(1.959,1.33),(2.1,1.25),(2.18,1.0),(2.38,1.12),(2.675,1.03),(2.93,1.08),(3.17,1.09),(3.29,1.18),(3.44,1.04),(3.6,.98),(3.95,.99),(4.12,1.09),(4.29,1.06),(4.40,.77),(4.52,.83),(4.65,.96),(4.89,1.07),(5.11,1.08),(5.26,1.17),(5.38,1.54),(5.46,1.59),(5.6,1.41),(5.82,1.34),(5.92,1.46),(6.035,1.30),(6.11,1.58),(6.24,1.58),(6.31,1.1),(6.4,1.)])
def warp(t):
 a=np.arange(0,6.401,.001)
 return np.interp(t,a,np.cumsum(np.interp(a,*speed.T))*.001-.001)
def guide(x,strength=.86):
 m=call(pm.Sound(x,S),'To Manipulation',.005,125,550)
 tier=call(m,'Extract pitch tier')
 d=call(m,'Extract duration tier')
 for t,k in speed:call(d,'Add point',t,k)
 call([d,m],'Replace duration tier')
 n=call(tier,'Get number of points')
 ts=np.array([call(tier,'Get time from index',j) for j in range(1,n+1)])
 orig=np.array([call(tier,'Get value at index',j) for j in range(1,n+1)])
 st=12*np.log2(np.interp(ts,*curve.T)/orig)
 # Avoid sharpening source tracking errors and overshooting on unvoiced boundaries
 st=nd.gaussian_filter1d(np.clip(st,-2.5,8.35),3.7)
 for j,(t,f,step) in enumerate(zip(ts,orig,st),1):
  call(tier,'Remove point',j)
  call(tier,'Add point',t,f*2**(strength*step/12))
 call([tier,m],'Replace pitch tier')
 y=call(m,'Get resynthesis (overlap-add)').values[0].copy()
 return match(x,y)
def make(y):
 lead=process(y,'envelope')
 near=hold(y,layer(y,.76))
 deep=hold(y,layer(y,-3))
 a=lagged(near,4.5,.22,1.04)
 b=lagged(deep,11.,.37,.79)
 echo=lagged(band(.66*near+.63*deep,480,4120),39,.27,.54)
 wet=.53*a+.60*b+.152*echo
 wet+=.118*grit(lead+wet)
 bold=match(y,lead+wet)
 return lead,near,deep,bold,wet
def write(name,x):
 v=gain(x)
 assert np.isfinite(v).all() and abs(v).max()<.96
 sf.write(P/(name+'.wav'),v,S,subtype='PCM_24')
if __name__=='__main__':
 x=inp('dry')
 print('duration',warp([0,.27,.61,.9,1.35,1.90,2.1,2.34,2.9,3.54,4.4,4.6,5.45,5.9,6.22,6.4]))
 y=guide(x)
 lead,near,deep,bold,wet=make(y)
 np.savez(P/'parts.npz',y=y,lead=lead,near=near,deep=deep,wet=wet)
 write('47A',bold);write('lead',lead)
 print('47A',details(bold))
 print('lead',details(lead))
