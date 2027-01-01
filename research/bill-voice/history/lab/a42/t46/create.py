from render import *
from fx43 import peak
from ratios import ratio
cases={k:Path('qwen-A-'+k+'-42029.wav') for k in ['pause','turn','stress','34']}
cases['10']=Path('Bill-Bench40/q/10-new.wav')
cases['110']=Path('Bill-Turbo39/b/110.wav')
W=Path('t46/wav');W.mkdir(exist_ok=True)
def stats(x,z):
    a=x@z/(x@x)
    r=20*np.log10(rms(z-a*x)/(rms(x)*abs(a)))
    return np.r_[r,peak(z)[:2]*1000,ratio(z)[[75,300]]*1000]
for k,f in cases.items():
    x,sr=sf.read(f)
    if sr!=S:x=signal.resample_poly(x,S,sr)
    o=voices(x)
    print(k,len(x)/S,flush=True)
    for v,z in o.items():
        sf.write(W/f'{k}-{v}.wav',z,S,subtype='FLOAT')
        if v in ['44','45','46A','46B','46C']:print(v,stats(x,z).round(2),flush=True)
