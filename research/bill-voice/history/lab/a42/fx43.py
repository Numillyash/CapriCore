import os,json
from pathlib import Path
import numpy as np,soundfile as sf
from scipy import signal,ndimage as nd
import subprocess
from lat import lattice
from scipy.fft import rfft,irfft
def peak(y):
 r=lattice(y)
 def diff(h,w=10):
  return r[:,148+h]-.5*(r[:,148+h-w]+r[:,148+h+w])
 return np.array([diff(100)[0],diff(33)[0],diff(-100)[3]-diff(100)[3]],float)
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
def mix(x,y,g,delay):
 n=int(delay*24)
 v=np.pad(y,(n,0))[:len(x)]
 z=x+g*v
 return z*min(.965/max(abs(z)), np.linalg.norm(x)/np.linalg.norm(z))
if __name__=='__main__':
 from eval import *
 folder=Path('fx');folder.mkdir(exist_ok=True)
 vals=[]
 for i in order:
  tag='qwen-A-'+i
  x,s=sf.read(tag+'.wav')
  y=layer(x)
  np.save(folder/(tag+'.npy'),y)
  v=np.array([[peak(mix(x,y,g,t)) for g in [.17,.33,.52,.76]] for t in [0,12,24]])
  vals.append(v)
  print(i,v[1,:,0].round(3),flush=True)
 np.save('grid.npy',np.array(vals))
 print('34',np.median(vals[:3],0).round(3))
 print('new',np.median(vals[3:],0).round(3))
