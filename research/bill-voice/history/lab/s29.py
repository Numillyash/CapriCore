import os,glob,zipfile,io,json,numpy as np,scipy.signal as s,scipy.ndimage as nd,scipy.io.wavfile as wav
from scipy.fft import rfft,irfft,next_fast_len
from pathlib import Path
z=zipfile.ZipFile('upload/Bill-Stereo28-3l058btk.zip')
d=json.loads(z.read('stats.json'))
items=[dict(ep=e,**i) for e,v in d['episodes'].items() for i in v['items']]
def raw(i):
 v=next(x for x in items if x['id']==i)
 sr,y=wav.read(io.BytesIO(z.read(v['wav'])))
 assert sr==48000 and y.shape==((v['end']-v['start'])*48,2)
 return y
def read(i):return raw(i).astype(float)/32768
ids=np.array([i['id'] for i in items]);mask=ids>0;num=ids[mask]
K=['left','right','mid','side','L_to_R','R_to_L']
A=np.array([[i['metrics'][k] for k in K] for i in items]);db=np.array([i['metrics']['db'] for i in items]);zero=np.array([i['metrics']['zero'] for i in items])
if __name__=='__main__':
 for i in np.flatnonzero(mask):
  a=A[i,:,1,:]
  print(ids[i],db[i].round(1),round(zero[i],2), np.round(a[:,28]*1000).astype(int),np.round((a[4:].min(1)*1000)).astype(int),a[4:].argmin(1)-28)
 for k in range(3):
  for g in [mask,~mask]:
   p=np.median(A[g,:,k],axis=0)
   print(k,g.sum(),(1000*p[:,28]).round(2),(1000*p.min(1)).round(2),p.argmin(1)-28)
 print('dur',sum(len(raw(i))for i in num)/48000)
