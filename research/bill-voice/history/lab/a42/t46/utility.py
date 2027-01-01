import numpy as np,json
from scipy import signal
import base64
import io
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
def encoded(o):
    return {k:base64.b64encode(np.rint(gain(x)*32767).astype('<i2').tobytes()).decode() for k,x in o.items() if k not in ('low','near','lead')}
def fill(html,groups):
    return html.replace('__DATA__',json.dumps(groups,ensure_ascii=False).replace('</','<\\/'))
