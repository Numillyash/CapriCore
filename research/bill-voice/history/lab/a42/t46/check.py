from lag import *
from scipy.signal import find_peaks
def shape(x):
 r=lattice(x)[0,148:]
 return r-nd.gaussian_filter1d(r,8)
def p(x):
 v=np.mean([shape(sf.read(k)[0]) for k in x],axis=0)
 print([(i*3,round(1000*v[i])) for i in find_peaks(v)[0] if v[i]>.003])
p(B)
p([k.replace('/a/','/b/') for k in B])
p(list(Path('.').glob('qwen-A*.wav')))
p(list(Path('t44/x5').glob('*.wav')))
p(list(Path('t45/wav').glob('full-*.wav')))
