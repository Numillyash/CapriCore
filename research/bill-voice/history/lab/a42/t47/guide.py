from inspect47 import *
from t45.dsp import process
from t46.render import lagged,hold,layer,grit,match
def sep():
 x=inp('dry');y=process(x,'envelope')
 w=inp('wet');z=inp('46B');C=np.stack([y,w],axis=1)
 a,b=np.linalg.lstsq(C,z,rcond=None)[0];r=z-a*y-b*w
 print('fit',20*np.log10(rms(r)/rms(z)),a,b,'wet',20*np.log10(rms(w*b)/rms(y*a)))
 return y*a,w*b
def calc(x):
 t,h,u,w,e=marks(x); q,f,s=pitch(x)
 ix=(np.min(np.abs(t[:,None]-q[None,:]),axis=1))
 p=f[np.argmin(np.abs(t[:,None]-q[None,:]),axis=1)]
 return t,h,u,w,e,p
if __name__=='__main__':
 l,g=sep()
 for n in ['dry','ref']:
  x=inp(n);t,h,u,w,e,p=calc(x)
  print(n)
  for word,a,b,_ in json.load(open(P/(n+'.json'))):
   v=(t>=a)&(t<b)&u;yy=(t>=a)&(t<b)&(p>185)
   f=lambda m: (np.percentile(m,[20,50,80]).round().astype(int).tolist() if len(m)>1 else '-')
   print(word,a,b,round(v.sum()*.005,2),f(h[v]),f(p[yy]),(round(20*np.log10(rms(clip(g,a,b))/rms(clip(l,a,b))),1) if n=='dry' else ''))
