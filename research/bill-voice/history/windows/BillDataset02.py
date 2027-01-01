"""Local candidate previews. Offsets refer to the specific Bill-Index01.zip."""
import sys, json, zipfile, re, hashlib, wave, io, tempfile, argparse
from pathlib import Path
P=argparse.ArgumentParser()
P.add_argument('--root',type=Path,default=Path(r'M:\AI\BillDataset'))
root=P.parse_args().root.resolve()
sys.path.insert(0,str(root/('av16-py%d%d'%sys.version_info[:2])))
import av
# IDs are 1-based Russian subtitle rows. ? mixed or uncertain, ! altered, = known prompt, * holdout
plan={
'S01E19':'94 95-98 101-102* 103-104 106 111-113 114-116= 118-119 120-122 184-186 190 191-192 193 194-195 197-198 199 205-207 208 305-306 307 308-309 314 334? 336 340-341 342! 350! 352-353! 354! 356! 405! 408! 411! 414! 422-423 430! 433! 435-436! 442-443! 444-446 448-449 450! 451-453 454-455',
'S02E04':'113-115* 117 120 121-122 124-125 126-128 131-132 208-209 211-212 216 218-219 222-223 224 225-226 227 230 231? 234? 400-402',
'S02E15':'5-6 7-8 11-12 13-14 15-17 18-19 22-23 348-350? 397-399 401-402 403-405 424 425-427 429-430 431-432 473-475',
'S02E17':'374-375! 376-377!',
'S02E18':'1-3 9-10 11-13 14-15 16-17 18-20 21-22 23 34-35 37-38 39-40 41-43! 99-100 105-106 107-108 109 110-111 113 114? 115 117-118? 119-121 124-126 128-129 130? 131 133 134-136 221-222 225 233-234 243',
'S02E19':'7-8 9? 10-12 13 15 16-17 18-20 21 22 23 24? 165-167 168-169? 170 173-174 175-176',
'S02E20':'104-105 106-107 110-111 112-113 114-115 116-117* 118 119-121 124? 127-128 129 130 131-132 133-135 137 138-139 143 144-145 202 204 205? 206 209-210 231 233-234 236 238 239 241! 353-355',
'S02E21':'9-10 11-13 16 19 21 22 24-26 28-29 31 39-41 45-46! 47-48! 83? 84-85 86-87 90 93 95 97 98-99 100-102 107-108! 112! 114-115! 119-120! 121-122! 123!'}
tags={'?':'check','!':'expressive','=':'reference','*':'holdout'}
def clean(s):return ' '.join(re.sub('<[^>]+>','',s).split())
def rows(d):
 ep=d['episode']
 r,e=[t['cues'] for t in d['subtitles']]
 assert [t['language'] for t in d['subtitles']]==['rus','eng']
 items=[]
 def add(i,t,u,tag,txt):
  ctx=' '.join(clean(v) for a,b,v in e if b and min(b,u)-max(a,t)>150)
  items.append(dict(id=ep+'_'+i,tag=tag,start_ms=t,end_ms=u,from_ms=max(0,t-420),to_ms=u+520,ru=txt,en_context=ctx))
 for g in plan[ep].split():
  n=g.rstrip('?!*=');a,b=int(n.split('-')[0]),int(n.split('-')[-1])
  add(n,r[a-1][0],r[b-1][1],tags.get(g[-1],'candidate'),' '.join(clean(x[2]) for x in r[a-1:b]))
 if ep=='S01E19':
  add('laugh1',295000,302310,'extra','[проверить смех при появлении]')
  add('laugh2',835000,838480,'extra','[проверить смех]')
 return sorted(items,key=lambda q:q['start_ms'])
def decode(f,idx):
 # Keep time on the original MKV clock, including small timestamp discontinuities.
 data=bytearray()
 with av.open(str(f)) as inp:
  s=inp.streams.audio[idx]
  if s.metadata.get('language')!='rus' or s.rate!=48000:raise ValueError('Check Russian audio tag and rate')
  res=av.AudioResampler(format='s16',layout='mono',rate=24000)
  def append(fr):
   offset=round(fr.pts*fr.time_base*24000) if fr.pts is not None else len(data)//2
   gap=offset-len(data)//2
   if abs(gap)>24000*1800:raise ValueError('Invalid timestamp')
   if gap>48:data.extend(bytes(gap*2))
   raw=bytes(fr.planes[0])[:fr.samples*2]
   data.extend(raw[-gap*2:] if gap < -48 else raw)
  for fr in inp.decode(s):
   for sample in res.resample(fr):append(sample)
  for sample in res.resample(None):append(sample)
 return data
def writeclip(data,row):
 a,b=row['from_ms']*48,row['to_ms']*48
 if not (0<=a<b<=len(data)):raise ValueError('Out of bounds '+row['id'])
 buf=io.BytesIO()
 with wave.open(buf,'wb') as w:
  w.setparams((1,2,24000,0,'NONE',''));w.writeframes(data[a:b])
 return buf.getvalue()
INDEX={'S01E19': 'ca3eecff1b17e48563b20adbb124b1e3fbe8b68ed49dd59bad28c9bd1ec30b23', 'S02E04': 'dd7f3992f4c458d6255c069f13c40a7ce4dc9ef8e5a140a1fc1822bc36939645', 'S02E15': '553f2ef752e721077796630fd86c3b620e2a8bc0d76698b3f94ecc30e3ab085d', 'S02E17': 'ddc4c1bfe730755c70332d09847822bceebb8e25752221ceb15411a330e59bd0', 'S02E18': '7b49fb8b1e6e6e884a9da37d3ec102f84c2dfdcc2113488d0fd513f5e53a8fec', 'S02E19': 'b75c63786e459c149a7957454a927c88d02626f3c83894c5d6b21e744a57db92', 'S02E20': '26ae024a6bd16e59179ce94cb870ea66c2d72b9b7306c4c42667e1a74d62d99e', 'S02E21': '0d7da243f1f8d3a181a30e3b53f3cc5f554bc9294f958d12da88da23517dbc5c'}
def main():
 idx=root/'Bill-Index01.zip'
 with zipfile.ZipFile(idx) as check:
  for ep,digest in INDEX.items():
   if hashlib.sha256(check.read(ep+'.json')).hexdigest()!=digest:sys.exit('Index changed '+ep)
 dest=Path(tempfile.mkdtemp(prefix='Review02-',dir=root));print(dest,flush=True)
 archive=dest/'Bill-Review02.zip'
 allrows=[]
 with zipfile.ZipFile(idx) as z,zipfile.ZipFile(archive.with_suffix('.tmp'),'w',zipfile.ZIP_STORED) as out:
  for k,ep in enumerate(plan,1):
   d=json.loads(z.read(ep+'.json'));f=root/(ep+'.mka')
   if f.stat().st_size!=d['audio_bytes']:raise ValueError('MKA changed '+ep)
   print(f'[{k}/8] {ep} | decoding RU',flush=True)
   data=decode(f,next(t['mka_index'] for t in d['audio'] if t['language']=='rus'))
   if abs(len(data)/48-d['audio'][0]['end_ms'])>120:raise ValueError('Duration mismatch '+ep)
   rr=rows(d)
   for row in rr:
    out.writestr(row['id']+'.wav',writeclip(data,row))
   del data
   print('PASS',ep,len(rr),'clips',flush=True)
   allrows.extend(rr)
  out.writestr('review.json',json.dumps(allrows,ensure_ascii=False,indent=1))
 with zipfile.ZipFile(archive.with_suffix('.tmp')) as z:
  if z.testzip():raise ValueError('ZIP CRC')
 archive.with_suffix('.tmp').rename(archive)
 print('DONE',len(allrows),'clips',round(archive.stat().st_size/1e6,1),'MB',archive,flush=True)
if __name__=='__main__':main()
