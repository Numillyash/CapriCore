from third import *
def growl(k,q):
 y=read('G')
 t=np.arange(len(y))/S
 # late reflections, increased consonant movement, gentle roughening
 w=np.interp(t,[0,1.58,2.24,2.63,3.54,4.76,5.23,6.,6.41,6.6,6.7,7.23,7.65],[.19,.25,.49,.21,.17,.27,.25,.41,.69,.45,.91,1.,1.])
 b=band(y,370,4700)
 v=power(b,28)
 air=power(band(y,4400,9800),26)
 g=np.clip(v/(v+1.65*air+.009),0,1)
 r=np.random.default_rng(1284)
 rand=nd.gaussian_filter1d(r.standard_normal(len(y)),58);rand/=np.std(rand)
 grow=signal.sosfiltfilt(signal.butter(2,[900,5500],btype='bandpass',fs=S,output='sos'),b*rand)
 y+=q*w*g*(.166*grow+.089*grit(y))
 z=room(y,.26)-y
 y+=q*w*z
 y=shape(y,[0,.28,.7,1.05,1.83,2.32,2.65,3.3,3.68,4.28,5.09,5.85,6.21,6.38,6.53,6.75,6.97,7.12,7.25,7.44,7.6],[0,.8,.2,.6,1.2,.7,-.3,0,.4,.6,-.3,1,.75,.9,.3,1,1.7,1,1.24,1.5,2])
 write(k,y)
if __name__=='__main__':
 growl('I',1.);growl('J',1.75)
 for k,left,loud,b in [(1,4.5,5.77,6.32),(12,5.09,6.59,7.5),('G',5.04,6.71,7.66),('ref',5.11,6.89,7.78)]:
  x=read(k);tt,h,u,w,e=marks(x)
  for a,c in [(left,loud),(loud,b)]:
   v=(tt>=a)&(tt<c)&u
   print(k,a,c,np.percentile(h[v],[25,50,75]),len(h[v]))
