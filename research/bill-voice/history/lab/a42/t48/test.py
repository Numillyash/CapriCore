from take import *
def load(k):return [np.load(p/(k+'.npz'))[n] for n in ('x','a','b')]
def eff(x,a,b,h=.55,l=.42):
 A=micro(a,4.,1.05,1.52,2.73);B=micro(b,5.,.97,1.2,2.40)
 wet=h*A+l*B
 side=eq(wet,[0,160,350,490,700,1100,1400,1750,2500,3000,3800,5300,7800,12000],[-18,-9,-6,-2,-1,-2,-.8,1,1.5,2,1.5,0,-1,-8])
 side+=.13*micro(band(a+b,510,4400),37,.75,.73,1.07)
 y=x+side
 return y+.126*grit(y)
def openup(x,amount=1):
 return eq(x,[0,160,290,425,570,740,915,1100,1230,1440,1690,1900,2200,2460,2700,3070,3370,3670,3980,4480,5190,6180,7500,9300,12000],np.array([-18,-9,-7,-5,-.5,-1.7,-3.9,-4.1,-4,-1.5,2,3.8,2,1.7,2.5,4,4,1,-1.6,2.6,5,3.5,4.7,1,-6])*amount)
def vowel(x):
 # Use the vowel from the same synthetic take's «всех».
 v=x.copy()
 a,b=round(3.564*S),round(3.738*S)
 t=np.arange(b-a)/S
 f=np.interp(t,[0,.04,.109,.15,.174],[5.58,5.622,5.683,5.72,5.744])
 c=np.interp(f*S,np.arange(len(x)),x)
 w=np.interp(t,[0,.023,.139,.174],[0,1,1,0])
 v[a:b]=c*w+x[a:b]*(1-w)
 return v
def accent(x):
 t=np.arange(len(x))/S
 db=np.interp(t,[0,.16,.34,.47,.8,1.13,1.45,1.82,2.14,2.38,2.51,2.77,3.05,3.4,3.63,3.9,4.32,4.61,4.87,5.12,5.46,5.73,5.88,6.03,6.28,6.52,6.71,6.83,6.94,7.035,7.12,7.18,7.26,7.32],[-2,1,1,-1,0,1,0,-.7,2,1,-2,-1,-2,-1,1,0,0,2,1,0,1,-1,-2,-2,0,2,1,2.5,5,5,3.3,8.5,6,0])
 return x*10**(db/20)
def dynamic(x,strength=.75):
 f,t,z=signal.stft(x,S,nperseg=912,noverlap=792,nfft=1536)
 power=abs(z)**2
 mid=power[(f>535)&(f<1410)].sum(0)
 peak=power[(f>250)&(f<500)].sum(0)
 high=power[(f>1530)&(f<3800)].sum(0)
 voice=peak+mid+high
 s=(mid+peak*.65)/(voice+np.percentile(voice,90)*.02)
 gate=np.clip((s-.27)/.54,0,1)
 gate=nd.gaussian_filter1d(gate,2.5)
 c=np.interp(f,[0,260,400,670,900,1200,1450,1660,2100,2800,3200,3550,4050,4700,6000,12000],[0,-3,-5,-2,-4,-5,0,3.5,4,3,5,4,1,3,0,0])
 z*=10**(strength*c[:,None]*gate[None,:]/20)
 y=signal.istft(z,S,nperseg=912,noverlap=792,nfft=1536)[1][:len(x)]
 return y*np.clip((exp(x,55)+.12*rms(x))/(exp(y,55)+.12*rms(x)),.72,1.6)
if __name__=='__main__':
 for k in ['x1','x2','x3','x4']:
  x,a,b=load(k)
  y=eff(x,a,b)
  write48(k+'e',vowel(accent(dynamic(openup(y,.82),.84))))
  write48(k+'f',accent(dynamic(openup(y,.76),.6)))
  write48(k+'g',vowel(accent(dynamic(openup(eff(x,a,b,.64,.65),.9),1.25))))
