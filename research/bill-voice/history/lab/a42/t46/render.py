import os,subprocess,shutil,json
from pathlib import Path
import numpy as np,soundfile as sf
from scipy import signal,ndimage as nd
from fx43 import layer,mix
from t45.dsp import process
from pathlib import Path
S=24000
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
def lagged(x,ms,wobble,rate):
    t=np.arange(len(x))
    return np.interp(t-24*(ms+wobble*np.sin(t*(rate*2*np.pi/S))),t,x,left=0,right=0)
def grit(x):
    # Parallel nonlinear branch without clipping the main voice.
    v=band(x,360,4000)
    lev=power(v,74)+.43*rms(v)
    u=signal.resample_poly(v/lev,2,1)
    v=signal.resample_poly(np.tanh(1.7*u+.2)-np.tanh(.2)-.76*u,1,2)*lev
    y=band(v,1600,5600)
    return y*rms(x)/rms(y)
def voices(x):
    low=layer(x,-3)
    high=layer(x,.76)
    # Retain exact old coefficient as a checkpoint.
    old=mix(x,low,.475,0)
    # Shape the lead before introducing either supporting voice.
    lead=process(x,'envelope')
    near=hold(x,high)
    deep=hold(x,low)
    a=lagged(near,4.5,.22,1.04)
    b=lagged(deep,11.0,.37,.79)
    echo=lagged(band(.66*near+.63*deep,480,4120),39,.27,.54)
    wet=.53*a+.60*b+.152*echo
    wet+=.118*grit(lead+wet)
    mild=match(x,lead+.475*lagged(low,9,.16,.71)+.37*a+.06*echo)
    bold=match(x,lead+wet)
    maxed=match(x,lead+1.57*wet)
    return {'dry':x,'44':old,'45':process(old),'46A':mild,'46B':bold,'46C':maxed,'lead':lead,'wet':wet,'low':low,'near':a}
