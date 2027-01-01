"""Bill 37 | Offline analysis of short mono or stereo speech."""
import numpy as np
from scipy import signal as s
from scipy.fft import rfft,irfft
import warnings
def form(x,frames,order):
 y=s.resample_poly(x,1,2)
 y=s.lfilter([1,-.97],[1],y)
 v=np.lib.stride_tricks.sliding_window_view(np.pad(y,240),480)[::96][frames]
 c=irfft(abs(rfft(v*np.hamming(480),1024))**2)[:,:order+1]
 c/=np.maximum(c[:,:1],1e-16);c[:,0]+=1e-4
 r=np.arange(order)
 a=np.linalg.solve(c[:,abs(r[:,None]-r[None,:])],-c[:,1:order+1,None])[:,:,0]
 vals=[]
 for v in a:
  poles=np.roots(np.r_[1,v])
  freq=np.angle(poles)*6000/np.pi
  bw=-np.log(abs(poles)+1e-14)*12000/np.pi
  f=np.sort(freq[(freq>170)&(freq<5550)&(bw<700)])
  vals.append(np.r_[f,[np.nan]*4][:4])
 return np.array(vals).reshape(-1,4)
def formdata(x,frames):
 return np.stack([form(x,frames,n) for n in [12,14]])

from scipy import ndimage as nd
from pathlib import Path
def detect(x):
 # every 8ms all windows, with no supplied F0 or 300-cent gate
 W=1152;n=4096
 grid=np.lib.stride_tricks.sliding_window_view(np.pad(x.astype('f'),W//2),W)[::192]
 p=abs(rfft(grid*np.hanning(W).astype('f'),n))[:,:560]
 z=np.log(np.maximum(p,.001*p.max()+1e-10))
 score=z-nd.gaussian_filter1d(z,12,axis=1)
 hz=np.arange(128,641,2)
 h=np.arange(1,6)
 k=hz[:,None]*h*n/24000
 j=k.astype(int);d=(k-j).astype('f')
 a=np.zeros((len(p),len(hz)),dtype='f')
 for i in range(len(h)):
  a+=score[:,j[:,i]]*(1-d[:,i])+score[:,j[:,i]+1]*d[:,i]
 a/=len(h)
 a=nd.gaussian_filter1d(a,1,axis=1)
 best=np.argmax(a,axis=1)
 b=np.arange(len(a))
 lo=hz[best]
 c=a[b,best]
 # next local maximum at least 125 cents away, no upper limit
 m=(abs(1200*np.log2(hz[None,:]/lo[:,None]))>=125)&(a==nd.maximum_filter1d(a,9,axis=1))
 idx=np.where(m,a,-10).argmax(1)
 hi=hz[idx]
 return np.stack([lo,hi,c,a[b,idx],1200*np.abs(np.log2(hi/lo)),np.linalg.norm(p,axis=1)],1)
def freq(x):
 y=s.resample_poly(x,1,2).astype('f')
 y=s.sosfilt(s.butter(4,[90,4300],fs=12000,btype='bandpass',output='sos'),y)
 v=np.lib.stride_tricks.sliding_window_view(np.pad(y,288),576)[::96].copy()
 v-=v.mean(1,keepdims=True)
 h=np.hanning(576)
 sp=abs(rfft(v*h,1024))
 c=irfft(sp**2)[:,:166]
 power=c[:,0].copy()
 c/=np.maximum(c[:,:1],1e-12)
 w=irfft(abs(rfft(h,1024))**2)
 c*=w[0]/w[:166]
 pk=(c==nd.maximum_filter1d(c,5,axis=1))&(np.arange(166)>=17)&(np.arange(166)<=150)
 ss=np.where(pk,c,-2)
 ix=np.argmax(ss-np.arange(166)*.00115,1);t=np.arange(len(v))
 ca,cb,cc=c[t,ix-1],c[t,ix],c[t,ix+1]
 delta=np.clip(.5*(ca-cc)/(ca-2*cb+cc+1e-20),-.5,.5)
 f=12000/np.maximum(ix+delta,1)
 # independent harmonic comb peak vs interstitial energy
 hz=2**(np.arange(0,378)/120)*80
 spec=np.log(sp+.0003*sp.max()+1e-9)
 z=spec-nd.gaussian_filter1d(spec,6,axis=1)
 score=np.zeros((len(f),len(hz)))
 for j in range(1,7):
  b=hz*j*1024/12000
  k=b.astype(int);r=b-k
  score+=((1-r)*z[:,k]+r*z[:,k+1])/6
 ii=np.argmax(score,axis=1)
 g=hz[ii];q=score[t,ii]
 ok=(cb>.56)&(power>power.max()*.002)&(q>.46)&(np.abs(1200*np.log2(f/g))<55)
 ok=nd.binary_opening(ok,np.ones(3,bool))
 fr=np.where(ok)[0]
 F=formdata(x,fr)
 # spectral shape of first two formants, scalar-invariant VTL from high LPC estimates
 sh=nd.gaussian_filter1d(sp[fr]**2,12,axis=1)
 sh=10*np.log10(sh[:,10:411:5]+1e-10)
 sh-=sh.mean(1,keepdims=True)
 return dict(fr=fr,F=F,sh=sh,f=f,harm=g,q=q,acf=cb,power=power)
def probe(x,b):
 a,c,u,v,st,p=b.T
 ok=(u>.65)&(v>.3)&(abs(st-300)<=40)&(p>.04*p.max())
 idx=np.flatnonzero(ok)
 if len(idx)<15:return [len(idx)]+[np.nan]*6
 l=np.minimum(a,c)[idx];h=np.maximum(a,c)[idx]
 w=1152;n=8192
 g=np.lib.stride_tricks.sliding_window_view(np.pad(x,w//2),w)[idx*192]
 z=rfft((g*np.hanning(w)).astype('f'),n,axis=1)[:,:1200]
 def val(hz):
  j=np.round(hz*n/24000).astype(int)
  return z[np.arange(len(z)),j]*np.exp(1j*np.pi*w*j/n)
 lo=val(l);hi=val(h)
 r=np.sqrt((abs(lo)**2+abs(hi)**2)/2)
 keep=(np.minimum(abs(lo),abs(hi))>.16*r)&(r>np.percentile(r,30))&(l>240)
 def term(f,q):
  y=val(f)
  coef=(y*np.conj(q)/(abs(q)+1e-10))/(r+1e-10)
  z1=coef[keep]
  return [np.mean(z1.real),np.mean(z1.imag),np.median(abs(z1))]
 return [int(keep.sum())]+term(2*h-l,hi*hi*np.conj(lo))+term(2*l-h,lo*lo*np.conj(hi))
def run():
 import argparse,csv,io,zipfile,tempfile,json
 from scipy.io import wavfile
 p=argparse.ArgumentParser(description='Measure pitch, LPC and double-track fingerprints. No audio edits.')
 p.add_argument('--cuts',type=Path)
 p.add_argument('--restored',type=Path)
 p.add_argument('--roles',type=Path)
 p.add_argument('--reference',type=Path,help='WAV file or folder of short external reference clips')
 p.add_argument('--ids',nargs='+',type=int)
 p.add_argument('--out',type=Path,default=Path.cwd())
 a=p.parse_args()
 if bool(a.cuts)!=bool(a.restored) or not any([a.cuts,a.reference,a.roles]):p.error('Use --cuts with --restored, or --reference, or --roles')
 dest=Path(tempfile.mkdtemp(prefix='Bill-Pitch37-',dir=a.out));print('OUTPUT',dest,flush=True)
 def read(b):
  rate,x=wavfile.read(b)
  if x.dtype.kind=='u':x=(x.astype(float)-128)/128
  elif x.dtype.kind=='i':x=x.astype(float)/float(2**(x.dtype.itemsize*8-1))
  else:x=x.astype(float)
  if x.ndim==2:x=x.mean(1)
  if not np.isfinite(x).all() or x.ndim!=1:raise ValueError('Invalid waveform')
  if rate!=24000:x=s.resample_poly(x,24000,rate)
  return x
 def clips():
  if a.cuts:
   with zipfile.ZipFile(a.cuts)as orig,zipfile.ZipFile(a.restored)as rz:
    items=[json.loads(t) for t in orig.read('manifest.jsonl').decode('utf-8-sig').splitlines()if t.strip()]
    if len(items)!=150:raise ValueError('Unexpected cut list')
    for n,item in enumerate(items,1):
     if a.ids and n not in a.ids:continue
     x=read(io.BytesIO(orig.read(item['audio'])))
     g='A1' if n<34 else 'A2' if 51<=n<=65 else 'B'
     y=read(io.BytesIO(rz.read(f'lower/{n:03}.wav'))) if g=='B' else x
     if len(y)!=len(x):raise ValueError('Duration mismatch')
     yield str(n),g,y,x
  if a.roles:
   with zipfile.ZipFile(a.roles)as z:
    for m in ['Mc1','Mc2','Mc3','Mc4','Mc5','Toby1','Toby2']:
     k=next(k for k in z.namelist() if k.endswith('_'+m+'.wav') and not 'TV_' in k)
     yield m,m[:-1],read(io.BytesIO(z.read(k))),None
  if a.reference:
   for file in ([a.reference]if a.reference.is_file()else sorted(q for q in a.reference.iterdir()if q.suffix.lower()=='.wav')):
    y=read(file)
    for j in range(0,len(y),24000*15):
     yield 'ref_'+file.name+'_'+str(j//24000),'ref',y[j:j+24000*15],None
 rows=[]
 with open(dest/'tracks.jsonl','w',encoding='utf-8')as tr:
  for name,g,y,x in clips():
   print('Reading',name,flush=True)
   if len(y)<3000 or np.max(abs(y))<1e-6:
    rows.append(dict(id=name,group=g,usable=0,n=0));continue
   v=freq(y);fr=v['fr'];f=v['f'][fr]
   r=dict(id=name,group=g,n=len(fr),usable=int(len(fr)>=15))
   if len(fr):
    r.update(zip(['p10','f0','p90'],np.percentile(f,[10,50,90])))
    for j,order in enumerate([12,14]):
     for h in range(4):
      vals=v['F'][j,:,h]
      if np.isfinite(vals).any():r[f'F{h+1}_LPC{order}']=np.nanmedian(vals)
   if g=='B':
    b=detect(x);l,u,c,d,delta,power=b.T
    ok=(c>.65)&(d>.3)&(abs(delta-300)<=40)&(power>.04*power.max())
    r['pairs']=ok.sum()
    if ok.any():r['raw_low']=np.median(np.minimum(l,u)[ok]);r['raw_high']=np.median(np.maximum(l,u)[ok])
    z=probe(x,b)
    if z[0]>=15:r['im_score']=(z[1]+z[4])/2
   rows.append(r);tr.write(json.dumps([name,fr.tolist(),f.tolist()])+'\n')
 with open(dest/'summary.csv','w',encoding='utf-8-sig',newline='')as f:
  w=csv.DictWriter(f,fieldnames=list(dict.fromkeys(k for r in rows for k in r)))
  w.writeheader();w.writerows(rows)
 for g in sorted(set(r['group']for r in rows)):
  v=[r['f0'] for r in rows if r['group']==g and r['usable']]
  if v:print(g,len(v),'median Hz',round(np.median(v),2))
 print('DONE',dest)
if __name__=='__main__':run()
