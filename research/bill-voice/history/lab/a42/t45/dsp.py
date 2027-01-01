import numpy as np
from scipy import signal,ndimage as nd
S=24000
def rms(x):return np.sqrt(np.mean(x*x)+1e-14)
def band(x,lo,hi):return signal.sosfiltfilt(signal.butter(3,[lo,hi],fs=S,btype='bandpass',output='sos'),x)
def same(x,y):return y*min(.965/max(abs(y).max(),1e-12),rms(x)/rms(y))
def timbre(x,warp=.074,drive=.17,room=.32,shine=1):
    # smooth spectral envelope shift only. No F0 shift or resampling
    f,t,Z=signal.stft(x,S,nperseg=768,noverlap=672,nfft=1536)
    p=abs(Z)**2
    strength=p[(f>240)&(f<3800)].sum(axis=0)
    air=p[(f>4500)&(f<10000)].sum(axis=0)
    g=nd.gaussian_filter1d(strength/(strength+air*2+strength.max()*.004+1e-15),2)
    if warp or shine:
        E=nd.gaussian_filter1d(p,180/(f[1]-f[0]),axis=0)
        E=10*np.log10(E+E.max()*.0001+1e-14)
        shifted=f/(1+warp*np.interp(f,[0,450,1250,3000,4200,6400],[0,0,.72,1,.85,0]))
        idx=shifted/f[1]
        a=np.floor(idx).astype(int).clip(0,len(f)-2)
        d=(idx-a)[:,None]
        boost=np.clip((1-d)*E[a]+d*E[a+1]-E,-4,5)
        eq=np.interp(f,[0,140,500,980,1480,1930,2480,2770,3220,3600,4200,4750,5300,6100,9100,12000],[0,0,0,-1.,1.3,0,-.8,-1,1.3,2.4,1.8,1,-1.7,-2.8,-3.3,-3])
        Z*=10**((boost+shine*eq[:,None])*g/20)
        y=signal.istft(Z,S,nperseg=768,noverlap=672,nfft=1536)[1][:len(x)]
        y=same(x,y)
    else:y=x.copy()
    # Parallel nonlinear branch, oversampled. Derive new highs from the speech itself.
    if drive:
        u=band(y,230,3700)
        u=signal.resample_poly(u,2,1)
        level=np.sqrt(np.maximum(0,nd.uniform_filter1d(u*u,2400))+.16*rms(u)**2+1e-15)
        u=u/level
        sat=level*(np.tanh(.94*u+.18)-np.tanh(.18)-.52*u)
        exc=band(signal.resample_poly(sat,1,2),1300,5200)
        exc*=np.interp(np.arange(len(y))/S,t,g)
        y=y+drive*(exc+1.5*band(exc,3350,5300))
    if room:
        # deterministic diffuse tail
        ix=np.arange(round(S*.097))
        h=np.random.default_rng(45).normal(size=len(ix))*np.exp(-ix/(S*.034))*np.clip((ix/S-.006)/.015,0,1)
        tail=signal.fftconvolve(band(y,320,5300),h)[:len(y)]
        tail=tail*rms(y)/rms(tail)
        y=y+room*tail
    return same(x,y)

def scatter(x,spread=.14):
    # Add a weak stochastic component shaped by the local speech spectrum.
    f,t,Z=signal.stft(x,S,nperseg=600,noverlap=504,nfft=600)
    env=nd.gaussian_filter(np.abs(Z)**2,(2.3,1.9))
    rng=np.random.default_rng(451)
    P=(rng.standard_normal(env.shape)+1j*rng.standard_normal(env.shape))*np.sqrt(.5*env)
    P*=np.interp(f,[0,200,600,2000,3800,5000,7500],[0,.05,.6,1,1.25,1.12,0])[:,None]
    u=signal.istft(P,S,nperseg=600,noverlap=504,nfft=600)[1][:len(x)]
    return same(x,x+spread*rms(x)/rms(u)*u)

def process(x,mode='full'):
    if mode=='envelope':return timbre(x,.078,0,0,1.10)
    if mode=='texture':return scatter(timbre(x,0,.42,.14,0),.174)
    if mode=='full':return scatter(timbre(x,.078,.42,.14,1.10),.174)
    raise ValueError(mode)
