from neg29 import *
def simple(x):
 m=x.mean(1)
 b=shape(x,m)
 return b,measure(x,[m,b])
if __name__=='__main__':
 planes=[];ref=[]
 for i in num:
  b,r=simple(read(i)); planes.append(b);ref.append(r)
 pickle.dump(planes,open('plane29','wb'))
 np.save('base29',ref)
 print('mask',np.nanmedian(ref,0),flush=True)
 zz=[]
 for n in q.namelist():
  if not n.endswith(('-old.wav','-new.wav')):continue
  rate,v=wav.read(io.BytesIO(q.read(n)))
  if v.dtype==np.int16:v=v.astype(float)/32768.
  v=s.resample_poly(v.squeeze(),48000,rate)
  x=np.stack([v,v],1)
  zz.append(simple(x)[1])
 np.save('negbase29',zz);print(np.nanmedian(zz,0),len(zz))
