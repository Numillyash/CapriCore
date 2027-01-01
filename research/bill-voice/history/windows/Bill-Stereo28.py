"""Bill • контроль по сериям. Читает локальные MKA, сохраняет 15 размеченных стереофрагментов и числовые признаки."""
import sys,os,shutil,tempfile,subprocess,json,zipfile,traceback
from pathlib import Path
ROOT=Path(r'M:\AI\BillDataset')
FILES=Path(__file__).resolve().parent
EP={'S02E15': [[51, 44140, 49510], [52, 52050, 55550], [53, 55560, 58700], [54, 58710, 62500], [55, 65660, 68200], [56, 74940, 81110], [57, 944330, 946710], [58, 1071230, 1072790], [59, 1079020, 1083780], [60, 1083790, 1089150], [61, 1133830, 1141580], [62, 1145860, 1153170], [63, 1258120, 1261560]], 'S02E17': [[64, 1199102, 1205492], [65, 1205502, 1212042]]}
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
def xcorr(raw):
 # One spectral weight per bin shared between L and R
 a=raw.astype('f')/32768
 n=len(a)
 f,t,z=s.stft(a.T,48000,nperseg=1536,noverlap=1344)
 mag=np.sqrt(np.mean(abs(z)**2,axis=0))
 w=(np.clip((f-200)/350,0,1)*np.clip((9300-f)/1300,0,1)).astype('f')[:,None]
 zz=z*(w/(nd.gaussian_filter(mag,(4,4))+.005*mag.max()+1e-10))
 L,R=s.istft(zz,48000,nperseg=1536,noverlap=1344)[1][:,:n]
 nfft=next_fast_len(n+5200)
 specL=rfft(L,nfft);specR=rfft(R,nfft)
 def curve(U,V):return irfft(U.conj()*V,nfft)
 ll=curve(specL,specL);rr=curve(specR,specR);lr=curve(specL,specR)
 mm=(ll+rr+lr+np.roll(lr[::-1],1))/4
 ss=(ll+rr-lr-np.roll(lr[::-1],1))/4
 def summary(c,scale):
  v=c/(max(0.,float(scale))+1e-10)
  return [np.round(v[j-28:j+29].astype(float),6).tolist() for j in (542,2006,4012)]
 out=dict(db=[round(float(10*np.log10(1e-13+np.mean(v**2))),4) for v in [a[:,0],a[:,1],a.mean(1),(a[:,0]-a[:,1])*.5]])
 for name,c in zip(['left','right','mid','side'],[ll,rr,mm,ss]):out[name]=summary(c,c[0])
 norm=np.sqrt(max(0,float(ll[0]))*max(0,float(rr[0])))
 out['L_to_R']=summary(lr,norm)
 out['R_to_L']=summary(np.roll(lr[::-1],1),norm)
 out['zero']=float(lr[0]/(norm+1e-10))
 return out

def main():
 if sys.version_info[:2]!=(3,13) and not (ROOT/('mdx07-py%d%d'%sys.version_info[:2])).is_dir() and (ROOT/'mdx07-py313').is_dir() and Path(r'C:\Python313\python.exe').is_file():
  sys.exit(subprocess.call([r'C:\Python313\python.exe','-X','utf8','-I','-B','-u',str(Path(__file__).resolve())]))
 deps()
 import io,wave
 dest=Path(tempfile.mkdtemp(prefix='Stereo28-',dir=ROOT if ROOT.is_dir() else FILES))
 log('OUTPUT',dest)
 report=dict(version=28,sample_rate=48000,offsets=[542,2006,4012],radius=28,episodes={})
 name='Bill-Stereo28-'+dest.name.split('-',1)[1]+'.zip'
 with zipfile.ZipFile(dest/name,'x',zipfile.ZIP_DEFLATED,compresslevel=3) as z:
  for ix,ep in enumerate(EP,1):
   tasks=[v for v in plan(ep) if v[2] or v[0]<1272000]
   info=report['episodes'][ep]={'items':[],'skips':[]}
   log(f'[{ix}/{len(EP)}] {ep} | {len(tasks)} windows')
   try:
    for start,end,idx,pcm in segments(select(ep),tasks,info):
     item=dict(id=idx,start=start,end=end,metrics=xcorr(pcm))
     if idx:
      buf=io.BytesIO()
      with wave.open(buf,'wb') as wav:
       wav.setnchannels(2);wav.setsampwidth(2);wav.setframerate(48000);wav.writeframes(pcm.tobytes())
      item['wav']=f'{ep}_{idx:03d}.wav'
      z.writestr(item['wav'],buf.getvalue())
     info['items'].append(item)
     if len(info['items'])%10==0:log(' ',len(info['items']),'/',len(tasks))
    log('  Finished | skipped',len(info['skips']),'resyncs',info['resyncs'])
   except Exception as exc:
    info['error']=str(exc);traceback.print_exc()
  z.writestr('stats.json',json.dumps(report,ensure_ascii=False,allow_nan=False).encode('utf8'))
 cnt=sum('wav' in x for i in report['episodes'].values() for x in i['items'])
 expected=sum(len(v) for v in EP.values())
 log('STEREO WAV',cnt,'/',expected)
 log('DONE' if cnt==expected and not any('error' in i for i in report['episodes'].values()) else 'PARTIAL',dest/name)
 try:
  with (FILES/name).open('xb') as f:f.write((dest/name).read_bytes())
  log('COPY',FILES/name)
 except OSError as exc:log('Copy skipped',exc)
if __name__=='__main__':main()
