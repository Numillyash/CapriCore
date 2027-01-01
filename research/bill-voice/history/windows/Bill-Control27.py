"""Bill • контроль по сериям. Читает локальные MKA, сохраняет только числовые признаки."""
import sys,os,shutil,tempfile,subprocess,json,zipfile,traceback
from pathlib import Path
ROOT=Path(r'M:\AI\BillDataset')
FILES=Path(__file__).resolve().parent
EP={'S01E19': [[1, 302730, 306640], [2, 306730, 311010], [3, 315950, 317850], [4, 318040, 319950], [5, 320150, 321600], [6, 346680, 349160], [7, 351830, 353180], [8, 353190, 359850], [9, 363630, 367110], [10, 367120, 371720], [11, 528270, 534900], [12, 542490, 544510], [13, 544520, 548800], [14, 548810, 551760], [15, 551770, 554420], [16, 555930, 558650], [17, 571760, 577650], [18, 831690, 835230], [19, 835250, 838540], [20, 838550, 840840], [21, 841040, 845480], [22, 908240, 910500], [23, 914890, 917430], [24, 942300, 946700], [25, 946850, 951050], [26, 966310, 968500], [27, 1106790, 1109830], [28, 1156830, 1158510], [29, 1196000, 1200480], [30, 1202535, 1205650], [31, 1205660, 1207100], [32, 1207120, 1211830], [33, 1212320, 1214260]], 'S02E15': [[51, 44140, 49510], [52, 52050, 55550], [53, 55560, 58700], [54, 58710, 62500], [55, 65660, 68200], [56, 74940, 81110], [57, 944330, 946710], [58, 1071230, 1072790], [59, 1079020, 1083780], [60, 1083790, 1089150], [61, 1133830, 1141580], [62, 1145860, 1153170], [63, 1258120, 1261560]], 'S02E17': [[64, 1199102, 1205492], [65, 1205502, 1212042]], 'S02E04': [[34, 350145, 355515], [35, 359201, 362221], [36, 366367, 369397], [37, 369447, 374817], [38, 375607, 379397], [39, 385793, 389493], [40, 389503, 393273], [41, 397331, 404821], [42, 584860, 588310], [43, 590003, 593203], [44, 601408, 604658], [45, 606863, 610633], [46, 614231, 618861], [47, 619021, 624881], [48, 624891, 627781], [49, 655776, 658536], [50, 1135814, 1141514]]}
def log(*a):print(*a,flush=True)
def deps():
 global np,s,nd,rfft,irfft,next_fast_len,av
 d=ROOT/('mdx07-py%d%d'%sys.version_info[:2])
 if d.is_dir():sys.path.insert(0,str(d))
 import numpy as np,scipy.signal as s,scipy.ndimage as nd,av
 from scipy.fft import rfft,irfft,next_fast_len
def select(ep):
 for d in [ROOT,Path.cwd(),FILES]:
  p=d/(ep+'.mka')
  if p.is_file():return p
 raise FileNotFoundError(ep+'.mka')
def plan(ep):
 orig=EP[ep]
 tasks=[(start,end,idx) for idx,start,end in orig]
 for j in range(12000,1290000,12000):
  if all((j+3200<=start-3000 or j>=end+3000) for _,start,end in orig):tasks.append((j,j+3200,0))
 return sorted(tasks)
def segments(path,tasks,info):
 # Decode contiguous frames. Never insert zero samples at rounded PTS.
 cursor=None;pending=[];j=0;worst=0;resets=0
 with av.open(str(path)) as inp:
  tracks=[u for u in inp.streams.audio if u.metadata.get('language')=='rus']
  if len(tracks)!=1:raise ValueError('Expected exactly one rus track, got '+str(len(tracks)))
  stream=tracks[0]
  if stream.rate!=48000 or stream.channels!=2:raise ValueError('Expected RU stereo at 48 kHz')
  cv=av.AudioResampler(format='s16',layout='stereo',rate=48000)
  for frame in inp.decode(stream):
   for sample in cv.resample(frame):
    stamp=round(sample.pts*sample.time_base*48000) if sample.pts is not None else cursor
    if stamp is None:raise ValueError('Missing initial timestamp')
    if cursor is None:cursor=stamp
    delta=stamp-cursor
    if abs(delta)>192:
     resets+=1
     for start,end,idx,buf in pending:info['skips'].append([start,idx,'timestamp discontinuity'])
     pending.clear();cursor=stamp
    else:worst=max(worst,abs(delta))
    stop=cursor+sample.samples
    while j<len(tasks) and tasks[j][0]*48<stop:
     pending.append((*tasks[j],bytearray()));j+=1
    if pending:
     pcm=bytes(sample.planes[0]);leftover=[]
     for start,end,idx,buf in pending:
      lo=max(cursor,start*48);hi=min(stop,end*48)
      if hi>lo:buf.extend(pcm[4*(lo-cursor):4*(hi-cursor)])
      if stop<end*48:leftover.append((start,end,idx,buf))
      elif len(buf)==(end-start)*48*4:
       yield start,end,idx,np.frombuffer(buf,dtype='<i2').reshape(-1,2)
      else:info['skips'].append([start,idx,'incomplete'])
     pending=leftover
    cursor=stop
   if j>=len(tasks) and not pending:break
  for start,end,idx,buf in pending:info['skips'].append([start,idx,'EOF'])
  for start,end,idx in tasks[j:]:info['skips'].append([start,idx,'EOF'])
 info.update(max_drift=worst,resyncs=resets)
def num(x):return round(float(x),7)
def trace40(x,w=1536,hop=144):
 X=np.lib.stride_tricks.sliding_window_view(x,w)[::hop]
 S=abs(rfft(X*np.hanning(w).astype('f'),4096))
 v=2600*2**(np.arange(955)*2/1200)*4096/24000
 k=v.astype(int);h=(v-k).astype('f')
 y=S[:,k]*(1-h)+S[:,k+1]*h
 d=np.log(y+.0015*S.max());d-=nd.gaussian_filter1d(d,6.5,axis=1);d-=d.mean(0)
 b=rfft(d,n=1080)
 def dt(j):return irfft((b[j:]*b[:len(b)-j].conj()).sum(0))[np.arange(-60,61)]
 m=np.array([dt(j)for j in range(1+round(.096*24000/hop))])
 return m/m[0,60]

def detune(x):
 m=trace40(x)
 return dict(d40=num(m[3,80]-m[3,40]),pos=num(m[3,80]),neg=num(m[3,40]),area=np.round(m[:10,30:91].astype(float),6).tolist())

def hzcontrast(x):
 X=np.lib.stride_tricks.sliding_window_view(x,2400)[::192]
 S=abs(rfft(X*np.hanning(2400).astype('f'),6000))
 out=[]
 for l,r in [(600,1600),(1600,2600),(2600,4200),(4200,7000)]:
  y=S[:,l//4:r//4]
  d=np.log(y+.0015*S.max());d-=nd.gaussian_filter1d(d,5.,axis=1);d-=d.mean(0)
  b=rfft(d,n=y.shape[1]+60)
  def dt(j):return irfft((b[j:]*b[:len(b)-j].conj()).sum(0))[np.arange(-60,61)]
  m=np.array([dt(0)])
  out.append(m/m[0,60])
 return np.round(np.array(out)[1:,0,60:].mean(0).astype(float),6).tolist()

def measure(x):
 rms=np.sqrt(np.mean(x*x))
 if rms<1e-6:return None
 sig40=detune(x)
 db=20*np.log10(rms)
 fullscale=int((abs(x)>=.9999).sum())
 x=(x/(np.std(x)+1e-10)).astype('f')
 N=len(x);T=768
 f,t,Z=s.stft(x,24000,nperseg=T,noverlap=T-96,nfft=T)
 E=abs(Z)
 weight=(np.clip((f-200)/350,0,1)*np.clip((9300-f)/1300,0,1)).astype('f')[:,None]
 X=Z/(nd.gaussian_filter(E,(4,4))+.005*E.max())*weight
 y=s.istft(X,24000,nperseg=T,noverlap=T-96)[1][:N]
 n=next_fast_len(N+12500)
 p=abs(rfft(y,n))**2
 corr=irfft(p,n=n)[:12000]
 v=corr/(corr[0]+1e-12)
 # Keep short neighborhoods for reproducible offset and width checks
 result={'detune':sig40,'hz4':hzcontrast(x),'db':num(db),'lags':{str(k):[num(t) for t in v[k-10:k+11]] for k in (132,271,396,551,1003,2006)}}
 # Broad periodicity proxy, also responds to pitched music
 band=E[(f>120)&(f<4200)]**2
 h=irfft((E**2)*np.clip((4000-f)/800,0,1).astype('f')[:,None]*np.clip((f-100)/150,0,1).astype('f')[:,None],axis=0)
 gate=band.sum(0)>band.sum(0).max()*.01
 h=h[46:240,gate]/(h[:1,gate]+1e-10)
 if h.shape[1]:
  peak=h.max(0);best=h.argmax(0)+46
  result['periodic']=num((peak>.52).mean())
  if (peak>.52).any():result['pitch_proxy']=num(np.median(24000/best[peak>.52]))
 result['fullscale']=fullscale
 return result
def analyze(raw,start,end,idx):
 a=s.resample_poly(raw.astype('f')/32768,1,2,axis=0)
 return dict(id=idx,start=start,end=end,mid=measure(a.mean(1)),side=measure((a[:,0]-a[:,1])*.5))
def summary(info):
 data=info['items']
 for ch in ['mid','side']:
  for kind in [True,False]:
   a=[r[ch] for r in data if bool(r['id'])==kind and r[ch] and r[ch]['db']>-65]
   if a:log(' ',ch,'d40', round(float(np.median([v['detune']['d40'] for v in a])),5),'Bill' if kind else 'other windows',len(a),'median r at 11.29 / 41.79 ms',*[round(float(np.median([v['lags'][k][10] for v in a])),5) for k in ('271','1003')])
def main():
 if sys.version_info[:2]!=(3,13) and not (ROOT/('mdx07-py%d%d'%sys.version_info[:2])).is_dir() and (ROOT/'mdx07-py313').is_dir() and Path(r'C:\Python313\python.exe').is_file():
  sys.exit(subprocess.call([r'C:\Python313\python.exe','-X','utf8','-I','-B','-u',str(Path(__file__).resolve())]))
 deps()
 dest=Path(tempfile.mkdtemp(prefix='Audit27-',dir=ROOT if ROOT.is_dir() else FILES))
 log('OUTPUT',dest)
 report={'version':27,'episodes':{}}
 for ix,ep in enumerate(EP,1):
  tasks=plan(ep)
  log(f'[{ix}/{len(EP)}] {ep} | {len(tasks)} windows')
  info=report['episodes'][ep]={'items':[],'skips':[]}
  try:
   path=select(ep)
   for start,end,idx,raw in segments(path,tasks,info):
    info['items'].append(analyze(raw,start,end,idx))
    if len(info['items'])%10==0:log(' ',len(info['items']),'/',len(tasks))
   summary(info)
   log('  Finished | skipped',len(info['skips']),'resyncs',info['resyncs'])
  except Exception as exc:
   info['error']=str(exc);traceback.print_exc()
  (dest/'stats.json').write_text(json.dumps(report,ensure_ascii=False,allow_nan=False),encoding='utf8')
 name='Bill-Control27-'+dest.name.split('-',1)[1]+'.zip'
 with zipfile.ZipFile(dest/name,'x',zipfile.ZIP_DEFLATED) as z:z.write(dest/'stats.json','stats.json')
 print('DONE',dest/name)
 try:
  with (FILES/name).open('xb') as f:f.write((dest/name).read_bytes())
  log('COPY',FILES/name)
 except OSError as exc:log('Copy skipped',exc)
if __name__=='__main__':main()
