from a import *
from track import tracking
for fn in ['t49/n0.wav','t47/in/dry.wav','t46/ref130.flac']:
 x=sf.read(fn)[0]
 tt,h,w,e=tracking(x);e-=np.percentile(e,95)
 print(fn)
 for t in (np.arange(4.32,6.98,.02) if fn.endswith('n0.wav') else []):
  i=np.argmin(abs(tt-t));print('%.2f %3d/%3d/%d'%(t,h[i],e[i],w[i]),end=' | ')
 print()
 for start,end in ([(.2,2.64),(2.65,5.08),(5.10,7.88)] if 'ref' in fn else [(0,2.11),(2.11,4.435),(4.435,6.40)]):
  t=np.linspace(start,end,5)
  print([(int(np.median(h[(tt>=a)&(tt<b)&(w>3.1)&(e>-19)])), round(np.percentile(e[(tt>=a)&(tt<b)],85),1).item()) for a,b in zip(t,t[1:])])
