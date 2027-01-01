"""Rebuild the approved v54 mix. Offline, no TTS weights needed.
Stem keys x, a, b and u = lead, upper, lower, original source clock.
Controls are tied to the five saved performances.
"""
import argparse
import hashlib
from pathlib import Path
import subprocess
import numpy as np
from scipy import signal, ndimage as nd
import soundfile as sf

ROOT = Path(__file__).resolve().parent
S = 24000
CUT = {"tak":4, "door":8, "why":7, "hush":9, "94":8}
def loudness(x):
    # ITU-style K-weighting filter at 24 kHz. Relative and absolute gates.
    t=np.tan(np.pi*1681.97445/24000)
    q=.70717524
    a=1+t/q+t*t
    g=10**(3.99984/20)
    v=g**.49966677*t/q
    y=signal.lfilter(np.array([g+v+t*t,2*(t*t-g),g-v+t*t])/a,[1,2*(t*t-1)/a,(1-t/q+t*t)/a],x)
    u=np.tan(np.pi*38.13547/24000)
    q=.500327
    a=1+u/q+u*u
    y=signal.lfilter([1,-2,1],[1,2*(u*u-1)/a,(1-u/q+u*u)/a],y)
    if len(y)<9600:
        y=np.pad(y,(0,9600-len(y)))
    e=np.mean(np.lib.stride_tricks.sliding_window_view(y,9600)[::2400]**2,axis=1)
    e=e[e>10**((-70+.691)/10)]
    if not len(e):raise ValueError("No audio above gate")
    return 10*np.log10(e[e>=e.mean()/10].mean())-.691
def gain(x,target=-22.5):
    return x*min(.945/(max(abs(x))+1.e-10),10**((target-loudness(x))/20))
def rms(x):
    return np.sqrt(np.mean(x*x)+1e-14)
def match(x,z):
    return z*min(.955/(np.max(np.abs(z))+1e-9),rms(x)/rms(z))
def band(x,lo,hi):
    return signal.sosfiltfilt(signal.butter(3,[lo,hi],fs=S,btype='bandpass',output='sos'),x)
def power(x,ms):
    return np.sqrt(np.maximum(0,nd.uniform_filter1d(x*x,int(ms*24)))+1e-15)
def hold(x,y):
    # Gentle correction over syllables only. Keep the consonant reduction inside layer().
    ref=power(band(x,150,3450),125)
    coef=np.clip((ref+.18*rms(x))/(power(y,125)+.18*rms(x)),.66,1.96)
    coef=nd.uniform_filter1d(coef,960)
    z=y*coef
    return z*rms(x)/rms(z)
def grit(x):
    # Parallel nonlinear branch without clipping the main voice.
    v=band(x,360,4000)
    lev=power(v,74)+.43*rms(v)
    u=signal.resample_poly(v/lev,2,1)
    v=signal.resample_poly(np.tanh(1.7*u+.2)-np.tanh(.2)-.76*u,1,2)*lev
    y=band(v,1600,5600)
    return y*rms(x)/rms(y)
def micro(x,base,dep,r1,r2):
 t=np.arange(len(x))/S
 a=base+dep*(np.sin(2*np.pi*r1*t)+.47*np.sin(2*np.pi*r2*t+.45)+.18*np.cos(2*np.pi*.47*t))
 return np.interp(t-a/1000,t,x,left=0,right=0)
def exp(x,w=30):
 return np.maximum(1e-8,nd.uniform_filter1d(x*x,int(w*24)))**.5
def eq(x,f,g):
 return signal.fftconvolve(x,signal.firwin2(513,f,10**(np.array(g)/20),fs=S),mode='same')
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
def shape(y,sp,db):return y*10**(np.interp(np.arange(len(y))/S,sp,db)/20)
def trim(y,a,b,fade=.007):
 v=y[round(a*S):round(b*S)].copy();n=round(fade*S)
 v[:n]*=np.linspace(0,1,n);v[-n:]*=np.linspace(1,0,n)
 return v
def silence(t):return np.zeros(round(S*t))
def room(y,amt=.14):
 h=np.arange(round(S*.42))/S
 ir=np.random.default_rng(42).standard_normal(len(h))*np.exp(-h*15)*(h>.019); ir/=np.linalg.norm(ir)
 return y+amt*signal.fftconvolve(band(y,350,4600),ir)[:len(y)]
def tone(y,strength):
 f=[0,125,240,310,385,470,545,600,700,795,910,1000,1170,1350,1490,1680,1900,2250,2600,2920,3200,3500,3780,4060,4390,4670,5120,5760,6300,7570,9200,12000]
 a=np.array([-5,-1,-1.7,-.7,2.4,3.8,4.2,3.3,1.4,-.9,.8,2.2,-.55,1.8,1,.4,1.6,.6,-.4,-.6,.3,.2,-1.6,-4.2,-4,-1.1,2.5,2.2,1.3,2,2,-1])
 z=eq(y,f,a*strength)
 v=power(y,92); vv=power(z,92)
 return z*np.clip((v+.08*rms(y))/(vv+.08*rms(y)),.65,1.42)**.80
def compress(y,amt=.36):
 v=power(band(y,180,4800),95)
 q=np.percentile(v,80)
 return y*np.clip((q+.055*q)/(v+.055*q),.43,2.65)**amt
def layer(x,offset=-3):
 sr=24000
 r=2**(offset/12)
 padded=np.pad(x,(4800,4800))
 out=subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-threads','1','-f','f32le','-ac','1','-ar',str(sr),'-i','pipe:0','-af','rubberband=pitch=%.10f:transients=mixed:formant=shifted:pitchq=quality'%r,'-ar',str(sr),'-f','f32le','pipe:1'],input=padded.astype('<f4').tobytes(),stdout=subprocess.PIPE,check=True)
 y=np.frombuffer(out.stdout,dtype='<f4').astype(float)
 def filt(v,lo,hi):return signal.sosfiltfilt(signal.butter(3,[lo,hi],fs=sr,btype='bandpass',output='sos'),v)
 def env(v):return np.sqrt(np.maximum(0,nd.uniform_filter1d(v**2,480)))
 def centered(v):return np.diff(nd.gaussian_filter1d(env(v)[::24],3))
 a,b=centered(padded),centered(y)
 cor=signal.correlate(b,a);lags=signal.correlation_lags(len(b),len(a))
 lag=lags[np.argmax(cor*(abs(lags)<50))]
 pos=4800+int(lag)*24
 y=filt(y[pos:pos+len(x)],120,5600)
 # attenuate the duplicate during consonants, breath and silence
 lo=env(filt(x,100,1550));hi=env(filt(x,3900,10000))
 gate=lo/(lo+hi*1.6+lo.max()*.012+1.e-9)
 gate=nd.gaussian_filter1d(gate[::12],12)
 gate=np.interp(np.arange(len(x))/12,np.arange(len(gate)),gate)
 return y*gate
def layers(x):
 return [hold(x,layer(x,k)) for k in [.76,-3]]
def points(s):
 return np.array([[float(z) for z in v.split()] for v in s.split('|')])
control={
'tak':points("""0 1 1.15 0|.055 1.2 1.4 0|.118 1.29 3.2 1.2|.19 1.27 4.26 1.7|.244 1.05 4.6 .8|.31 1.08 3.8 0|.39 1.05 2.43 -.6|.453 1.22 2.74 .4|.51 1.35 3.86 .55|.568 1.14 4.36 -.16|.64 1.17 3.24 0|.726 1.02 2.34 .6|.814 1.15 2.57 1.82|.929 1.14 3.64 2.46|1.02 1.02 4 1|1.18 .95 1 0|1.33 1.02 .21 0|1.415 .96 -.46 -1.7|1.52 .96 -.09 -1.4|1.74 1.04 .96 -.3|1.92 .95 1.67 1.4|2.07 1 1.53 -.3|2.185 .97 1.19 -.7|2.32 1.05 1.4 0|2.40 1.22 2.82 1.36|2.485 1.26 3.7 2.45|2.60 1.02 3.75 1|2.722 .97 2.56 .2|2.84 .97 1.01 .1|2.97 .97 .79 -.2|3.12 .92 1.16 -.8|3.21 .88 1.05 -1.6|3.36 .77 2.1 0|3.51 1.05 2.54 .7|3.655 1.1 1.89 .74|3.798 1.12 2.51 1.37|3.94 1.07 2.52 .2|4.02 1.18 3.24 2.3|4.12 1.19 4.8 2.7|4.2 .93 4.97 1.5|4.314 .98 3.54 1.7|4.48 1 2.67 .2"""),
'hush':points("""0 1 .5 0|.15 1 1.1 .2|.247 1 1.49 1|.321 1 1.65 1|.48 1.05 2.1 1.4|.556 1.13 2.86 2|.656 1.02 2.18 1.76|.76 .87 1 .4|.95 .87 .95 0|1.117 1.01 .92 0|1.28 .98 .8 -.5|1.4 1 1.07 -.6|1.535 1.18 2.68 1.9|1.6 1.16 2.12 1.6|1.734 .98 1.06 -.4|1.88 1 .37 -.8|2.018 .997 .46 -.7|2.121 1.14 .29 -1.25|2.23 1.25 .48 .27|2.34 1.14 .57 -.76|2.46 1.08 .85 -2.46|2.64 1 0 -3"""),
'why':points("""0 1 1.19 0|.21 1 2.36 .4|.42 1 1.64 .31|.56 1 .2 0|.67 .99 -.42 -1|.85 1.09 -.13 .5|1.016 1.03 1.72 1|1.19 .94 2.25 -.8|1.37 .99 1.29 0|1.55 1 2.3 -1.31|1.704 1.02 2.28 -1|1.83 1.06 1.19 .4|1.93 1.04 .3 .7|2.124 1.3 .8 0|2.224 1.15 1.6 1.7|2.285 1.12 1.43 2.2|2.36 .97 2.11 .83|2.51 1 2.82 -.7|2.68 1.05 2.64 -.85|2.866 1.16 1.49 1.41|2.955 1.13 .8 .9|3.081 .96 1.45 -.3|3.184 1.34 2 0|3.35 1 2.8 -1.5|3.515 .98 2.12 -.77|3.631 1.15 .82 .6|3.802 1 2.91 -.44|4.013 1.04 3.57 .1|4.163 1.18 3.98 1.38|4.349 1.14 4.54 -.21|4.48 1 3.8 -1.4"""),
'door':points("""0 1 2.13 .5|.25 .99 2.41 -.6|.386 1 2.63 0|.531 1.17 3.47 2.08|.593 1.22 4.02 2.22|.729 1.04 3.58 .2|.854 .91 1.32 -.67|1.04 1.07 1.63 0|1.169 .99 1.86 -.56|1.35 .98 1.96 -.4|1.474 1.17 2.92 1.72|1.586 1.11 3.08 1.62|1.68 1 2.93 .3|1.87 1.02 1.78 -.2|2.022 1 1.92 -.56|2.104 .98 3.14 -.4|2.28 1.01 2.32 .55|2.419 .97 1.9 -.4|2.526 1.1 2.53 .6|2.612 1.15 3.23 1.53|2.799 .94 1.56 -.81|2.884 1.12 2.97 1.22|2.982 1.24 4.28 2.73|3.077 1.1 4.33 2.22|3.199 .97 2.27 .74|3.36 1 2 0""")}

control['94']=points("""0 1 2.13 .0|.16 1.04 4.81 .9|.22 1.1 5.05 2.2|.31 1.1 3.51 1.4|.39 1.13 2.05 1.67|.465 1.09 2.5 2.1|.566 1.04 1.43 .0|.736 1.12 2.4 .67|.854 1.08 3.4 1.41|1.024 1.13 3.17 1.4|1.124 1.1 3.71 .53|1.24 1.03 4.17 1.54|1.381 1.06 3.45 1.6|1.451 1.02 3.85 1.31|1.533 1.24 4.5 2.73|1.603 1.24 4.39 2.86|1.70 1.07 4.14 1.08|1.82 1.22 4.35 3.3|1.978 1.08 4.12 4.34|2.006 1.12 1.16 1|2.104 1 -.14 -1|2.166 1.02 -.52 -1|2.27 1.18 -.09 -.35|2.39 1.15 .74 -.71|2.45 1.05 .87 -.54|2.64 1.1 .78 .35|2.88 1.0 .89 -1""")

def adj(y,changes,form=1,tempo=None):
 import parselmouth as pm
 from parselmouth.praat import call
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
def prepare(k,x):
 tt,r,p,vol=control[k].T
 form={'tak':1.058,'why':1.063,'door':1.062,'hush':1.042}[k]
 v=adj(x,list(zip(tt,p)),form,list(zip(tt,r)))
 clock=np.r_[0,np.cumsum((r[1:]+r[:-1])/2*np.diff(tt))]
 u=np.interp(np.arange(len(v))/S,clock,tt)
 v=shape(v,clock,vol)
 # soft expander around low-level room with a short tail
 amp=power(v,25)
 mask=np.clip((20*np.log10(amp/(np.percentile(amp,93)+1e-10)+1e-9)+48)/21,0,1)
 v*=.18+.82*nd.gaussian_filter1d(mask,105)
 v=np.pad(v,(1440,5520))
 v[:1440]=0
 v[1440:1512]*=np.linspace(0,1,72)
 u=np.pad(u,(1440,5520),'edge')
 a,b=layers(v)
 return dict(x=v,a=a,b=b,u=u)
def prepare94(x):
 k='94'
 tt,r,p,vol=control[k].T
 v=adj(x,list(zip(tt,p)),1.072,list(zip(tt,r)))
 clock=np.r_[0,np.cumsum((r[1:]+r[:-1])/2*np.diff(tt))]
 u=np.interp(np.arange(len(v))/S,clock,tt)
 v=shape(v,clock,vol)
 pos=2.024
 delta=.116
 j=int(np.interp(pos,tt,clock)*S)
 v=np.r_[trim(v,0,j/S),silence(delta),trim(v,j/S,len(v)/S),silence(.17)]
 u=np.r_[u[:j],np.full(round(S*delta),pos),u[j:],np.full(round(S*.17),u[-1])]
 a,b=layers(v)
 return dict(x=v,a=a,b=b,u=u)
def mix(k,t,weight,rough,delay):
 x,a,b,u=[t[q] for q in ['x','a','b','u']]
 air=power(band(x,4800,10000),19)
 vo=power(band(x,130,3200),19)
 gate=nd.uniform_filter1d((vo/(vo+1.4*air+.04*rms(x)))**1.13,465)
 A=micro(a,4.7*delay,.66,1.14,2.4)
 B=micro(b,8.2*delay,.67,1.36,1.75)
 wet=eq(.61*A+.657*B,[0,100,390,780,1140,1540,2000,3100,3800,5100,6700,12000],[-22,-14,-2,-1,-1.7,-.5,1.2,2,1.5,-1,-3,-9])
 echo=micro(band(a+b,510,4400),37,.75,.73,1.07)
 exp={'tak':([0,.5,.96,1.4,1.77,2.44,2.91,3.35,3.67,4.02,4.24],[1.23,1.08,1.26,.86,.95,1.16,.94,.85,1.,1.26,1.19]),'hush':([0,.3,.54,.73,1.13,1.54,1.75,2.03,2.25,2.47],[.85,1.,1.14,.86,.87,1.12,.88,.86,1.22,1.02]),'why':([0,.32,.88,1.21,1.53,1.94,2.24,2.55,2.86,3.18,3.38,3.6,4.15],[.93,1,1.1,.94,.82,1.,1.22,.91,1.1,1.02,.92,1.02,1.12]),'door':([0,.45,.56,.82,1.2,1.46,1.72,2.12,2.32,2.57,2.88,2.99,3.18],[1,1.11,1.22,.9,.82,1.17,1,.92,.89,1.1,.85,1.24,1.16])}[k]
 drive=np.interp(u,*exp)
 y=x+weight*(wet*(.21+.84*gate)+.104*echo)*drive
 y+=drive*rough*grit(y)
 y=eq(y,[0,155,300,450,575,770,910,1210,1560,1850,2440,3100,3380,3900,4280,4700,6100,8300,12000],[-10,-6,-2,.75,2.1,-.65,-.9,-2.16,-.54,2.1,1.28,1.,1.,-1.6,-3.6,-1.25,1.9,1,-6])
 y=dynamic(y,.37)
 y=tone(y,.59)
 y=compress(y,.19)
 return room(y,.137)
def afx(k,t,weight=1.18,breath=.088,roomamt=.128):
 x,a,b,u=[t[q] for q in ['x','a','b','u']]
 y=mix(k,t,weight,.105,1.05)
 # More room behind the pitch layers, slight parallel grit. Preserve consonants on dry lead
 v=micro(band(.7*a+.75*b,320,4300),53,1.3,1.19,.8)
 c=band(y,350,4000);r=np.random.default_rng(42)
 rv=nd.gaussian_filter1d(r.standard_normal(len(y)),26)
 rv/=np.std(rv)
 y+=breath*band(c*rv,1100,5500)+.082*v
 y=room(y,roomamt)
 if k=='tak':
  y=eq(y,[0,160,320,490,710,1000,1280,1840,2120,2720,3350,3750,4300,4950,5500,7000,9200,12000],[-1,-1.7,-1,1.6,.6,-1.78,-1.75,1,1.1,1.7,2.7,.1,-1,.3,1.08,-.13,-1,0])
  q=gain(x)
  y=gain(y)
  v=np.interp(u,[0,3.535,3.696,3.81,3.87,3.93,4.11,4.182,4.313,4.41],[.0,.03,.13,.55,.47,.12,.04,.16,.29,.12])
  y=y*(1-v)+v*q
  y*=10**(np.interp(u,[0,.314,.54,.91,1.4,1.775,2.295,2.44,2.883,3.543,3.664,3.77,3.85,3.941,4.12,4.21,4.32,4.44],[0,.1,.6,.75,1,.6,.24,.1,0,1.2,.3,1.56,2,1.4,1.26,.9,2,2])/20)
 if k=='door':
  y*=10**(np.interp(u,[0,.52,.9,1.35,1.5,1.72,2.12,2.40,2.56,2.775,2.89,3.04,3.19],[0,1.,-.7,-.5,.57,-.8,-1.0,-.8,.32,-1.26,.81,1.56,.52])/20)
 if k=='why':
  y*=10**(np.interp(u,[0,.16,.78,.96,1.68,1.87,2.14,2.27,2.52,2.87,3.09,3.45,3.61,4.19],[0,-1.,-.45,1.92,-.65,.45,.6,1.9,-1,.6,-1.28,-1.65,.11,1.47])/20)
 if k=='hush':
  y*=10**(np.interp(u,[0,.27,.54,.73,1.128,1.4,1.59,1.8,2.08,2.184,2.326,2.48],[0,.28,.7,.13,-1.1,-.64,1,-1.68,-2,-2.36,-2.8,-3])/20)
 return y
def adjust(cut,lower,rv,dist,refl,focus=0,data=None):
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


def render(k, stems, extra):
    cut = CUT[k] - extra
    if k == '94':
        return adjust(cut,1,.37,.09,.08,.72,data=stems)
    for channel in ['a','b']:
        stems[channel] = stems[channel] * 10**(-cut/20)
    return gain(afx(k,stems))

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=Path('rendered54'))
    parser.add_argument('--from-dry',action='store_true',help='Recompute pitch curves and doubles with Praat and FFmpeg rubberband')
    parser.add_argument('--doubles-db',type=float,default=0,help='Offset for both backing voices, relative to v54')
    args=parser.parse_args()
    if not -24 <= args.doubles_db <= 12: parser.error('offset outside -24..12 dB')
    args.out.mkdir(exist_ok=False, parents=True)
    total=[]
    for i,k in enumerate(CUT,1):
        print(f'[{i}/5] {k}',flush=True)
        if args.from_dry:
            x,sr=sf.read(ROOT/'dry'/f'{k}.wav')
            if sr != S or x.ndim != 1: raise ValueError(k)
            x=gain(x)
            stems=prepare94(x) if k=='94' else prepare(k,x)
        else:
            with np.load(ROOT/'stems'/f'{k}.npz',allow_pickle=False) as pack:
                stems=dict(pack)
        y=gain(render(k,stems,args.doubles_db))
        if not np.all(np.isfinite(y)) or np.max(abs(y))>.96: raise ValueError(k)
        path=args.out/f'{k}.wav'
        sf.write(path,y,S,subtype='PCM_24')
        x=sf.read(path)[0]
        x[:120]*=np.linspace(0,1,120)
        x[-290:]*=np.linspace(1,0,290)
        total.extend([x,silence(.31)])
    path=args.out/'Bill-54.wav'
    sf.write(path,np.concatenate(total[:-1]),S,subtype='PCM_24')
    print(path,hashlib.sha256(path.read_bytes()).hexdigest())
    if not args.doubles_db:
        ref=ROOT/'Bill-54.wav'
        x=sf.read(path)[0]
        y=sf.read(ref)[0]
        if len(x)!=len(y): raise ValueError('duration mismatch')
        print('max sample error', np.max(abs(x-y)), 'RMS error',np.sqrt(np.mean((x-y)**2)))
        if args.from_dry:
            print('Experimental dry resynthesis. Praat overlap-add varies between runs. Use frozen stems for exact verification.')
            return
        if np.max(abs(x-y))>2**-20: raise SystemExit('Not a match. Check dependencies or use frozen stems.')
        print('PASS', 'byte-exact' if path.read_bytes()==ref.read_bytes() else 'PCM within tolerance')
if __name__=='__main__': main()
