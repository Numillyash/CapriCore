"""Local MKV inventory, audio remux, timed text and optional PNG frames."""
import argparse, sys, os, re, subprocess, json, zipfile, tempfile, hashlib
from pathlib import Path
from fractions import Fraction
def log(*a):print(*a,flush=True)
wanted='S01E19 S02E04 S02E15 S02E17 S02E18 S02E19 S02E20 S02E21'.split()
ap=argparse.ArgumentParser()
ap.add_argument('--source',type=Path,default=Path(r'N:\Games\Gravity.Falls.WEB-DL.IVI.1080p-SOFCJ'))
ap.add_argument('--out',type=Path,default=Path(r'M:\AI\BillDataset'))
ap.add_argument('--frames',nargs=2,metavar=('EPISODE','HH:MM:SS.mmm'))
ap.add_argument('--count',type=int,default=12)
a=ap.parse_args()
files={}
if not a.source.is_dir():sys.exit('Missing folder '+str(a.source))
for f in a.source.rglob('*.mkv'):
 m=re.search(r'S\d\dE\d\d',f.name.upper())
 if not m or m[0] not in wanted:continue
 if m[0] in files:sys.exit('Duplicate '+m[0])
 files[m[0]]=f
if not files:sys.exit('No episodes found')
root=a.out.resolve()
root.mkdir(parents=True,exist_ok=True)
deps=root/('av16-py%d%d'%sys.version_info[:2])
sys.path.insert(0,str(deps))
try:import av
except ImportError:
 log('Installing PyAV 16.1 in',deps)
 subprocess.run([sys.executable,'-I','-m','pip','install','--only-binary=:all:','--no-deps','--target',str(deps),'av==16.1.0'],check=True)
 import importlib
 importlib.invalidate_caches()
 import av
def ms(t):return round(t*1000)
def frames(ep,stamp):
 if ep not in files:sys.exit('Episode unavailable')
 pos=sum(Fraction(v)*60**i for i,v in enumerate(reversed(stamp.replace(',','.').split(':'))))
 if pos<0 or not 1<=a.count<=500:sys.exit('Invalid time or count')
 with av.open(str(files[ep])) as src:
  v=src.streams.video[0]
  src.seek(int(pos/v.time_base),stream=v,backward=True)
  dest=Path(tempfile.mkdtemp(prefix=ep+'-frames-',dir=root))
  enc=av.CodecContext.create('png','w')
  enc.width,enc.height,enc.pix_fmt,enc.time_base=v.width,v.height,'rgb24',Fraction(1,1000)
  n=0
  for fr in src.decode(v):
   if fr.pts is None or fr.pts*fr.time_base<pos:continue
   stamp=ms(fr.pts*fr.time_base)
   png=b''.join(bytes(p) for p in enc.encode(fr.reformat(format='rgb24')))
   if not png.startswith(b'\x89PNG'):raise ValueError('PNG encoding failed')
   (dest/f'{ep}-{stamp:09d}ms-{n:03d}.png').write_bytes(png)
   n+=1
   if n>=a.count:break
  if not n:sys.exit('No frames at requested time')
  log(n,'PNG',v.width,v.height,dest)
if a.frames:
 frames(*a.frames)
 sys.exit()
def dump(obj):return json.dumps(obj,ensure_ascii=False,indent=1)
def scan(ep,f):
 st=f.stat()
 key=[st.st_size,st.st_mtime_ns]
 info=root/(ep+'.json')
 audio=root/(ep+'.mka')
 if info.exists() and audio.exists():
  prev=json.loads(info.read_text(encoding='utf8'))
  if prev.get('source')==key and prev.get('audio_bytes')==audio.stat().st_size:
   log('Reusing',ep)
   return prev
 tmp=root/(ep+'.partial.mka')
 with av.open(str(f)) as src, av.open(str(tmp),'w',format='matroska') as dst:
  v=src.streams.video[0]
  dur=round((src.duration or 0)/1000)
  data=dict(episode=ep,source=key,duration_ms=dur,width=v.width,height=v.height,fps=str(v.average_rate),audio=[],subtitles=[],warnings=[])
  out={};subs={};stats={};sha={}
  for s in src.streams:
   if s.type not in ('audio','subtitle'):continue
   obj=dict(index=s.index,language=s.metadata.get('language','und'),title=s.metadata.get('title',''),codec=s.codec_context.name)
   if s.type=='audio':
    stream=dst.add_stream_from_template(s)
    stream.metadata.update({k:v for k,v in s.metadata.items() if k in ('language','title')})
    out[s.index]=stream
    obj.update(mka_index=stream.index,rate=s.rate,channels=s.channels,packets=0)
    stats[s.index]=obj;sha[s.index]=hashlib.sha256()
    data['audio'].append(obj)
   else:
    obj.update(cues=[])
    subs[s.index]=obj;data['subtitles'].append(obj)
  if not out:raise ValueError('No audio')
  last=0
  for p in src.demux(*[s for s in src.streams if s.type in ('audio','subtitle')]):
   if p.pts is None or not p.size:continue
   ix=p.stream.index
   t=ms(p.pts*p.time_base)
   end=ms((p.pts+p.duration)*p.time_base) if p.duration else None
   if ix in out:
    x=stats[ix];x.setdefault('first_ms',t);x['end_ms']=end or t;x['packets']+=1
    sha[ix].update(bytes(p))
    p.stream=out[ix];dst.mux(p)
    if dur and t*10//dur>last:
     last=t*10//dur;log(ep,min(100,last*10),'%')
   elif ix in subs:
    x=subs[ix]
    if x['codec'] not in ('srt','subrip','ass','ssa','webvtt','text'):continue
    line=bytes(p).decode('utf-8-sig','replace').strip()
    if x['codec'] in ('ass','ssa'):line=line.split(',',8)[-1].replace(r'\N','\n')
    x['cues'].append([t,end,line])
 with av.open(str(tmp)) as check:
  hashes=[hashlib.sha256() for _ in check.streams.audio]
  for p in check.demux(audio=list(range(len(hashes)))):
   if p.size:hashes[p.stream.index].update(bytes(p))
  for x in data['audio']:
   if not x['packets'] or hashes[x['mka_index']].digest()!=sha[x['index']].digest():raise ValueError('Audio payload verification failed')
   if dur and abs(x['end_ms']-dur)>5000:data['warnings'].append('Check audio duration '+str(x['index']))
 if not any(x['cues'] for x in data['subtitles']):data['warnings'].append('No readable text subtitles')
 if not any(x['language'].lower() in ('ru','rus') for x in data['audio']):data['warnings'].append('Check RU track manually')
 tmp.replace(audio);data['audio_bytes']=audio.stat().st_size
 info.write_text(dump(data),encoding='utf8')
 return data
results={};errors={}
for i,ep in enumerate(wanted,1):
 log(f'[{i}/8]',ep)
 if ep not in files:errors[ep]='missing';continue
 try:
  d=scan(ep,files[ep]);results[ep]=d
  log('PASS',ep,d['width'],d['height'],d['fps'],'audio',[(s['language'],s['rate']) for s in d['audio']],'subs',[(s['language'],len(s['cues'])) for s in d['subtitles']],d['warnings'])
 except Exception as e:
  log('ERROR',ep,repr(e));errors[ep]=type(e).__name__
dest=root/'Bill-Index01.zip'
with zipfile.ZipFile(dest.with_suffix('.tmp'),'w',zipfile.ZIP_DEFLATED) as z:
 z.writestr('summary.json',dump(dict(episodes=list(results),errors=errors,cue_format=['start_ms','end_ms','text'])))
 for ep,d in results.items():z.writestr(ep+'.json',dump(d))
dest.with_suffix('.tmp').replace(dest)
log('INDEX',dest,len(results),'/ 8',errors)
if errors:sys.exit(1)
