"""Small stereo pilot for comparing the common backing track in the two dubs."""
import argparse,sys,tempfile,io,json,wave,zipfile
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument('--root',type=Path,default=Path(r'M:\AI\BillDataset'))
root=p.parse_args().root.resolve()
sys.path.insert(0,str(root/('av16-py%d%d'%sys.version_info[:2])))
import av
PLAN=[['S01E19', 302730, 306640], ['S01E19', 353190, 359850], ['S01E19', 555930, 558650], ['S01E19', 1196000, 1200480], ['S02E04', 359201, 362221], ['S02E04', 590003, 593203], ['S02E18', 98590, 103540], ['S02E18', 400230, 407200], ['S02E20', 698620, 702790], ['S02E21', 344010, 349050]]
def cut(f,lang,a,b):
 with av.open(str(f)) as inp:
  s,=[s for s in inp.streams.audio if s.metadata.get('language')==lang]
  if s.rate!=48000 or s.channels!=2:raise ValueError('Expected stereo 48 kHz')
  inp.seek(max(0,a-3500)*1000,backward=True,any_frame=False)
  cv=av.AudioResampler(format='s16',layout='stereo',rate=48000)
  data=bytearray()
  for frame in inp.decode(s):
   for sample in cv.resample(frame):
    pos=round(sample.pts*sample.time_base*48000)
    left=a*48+len(data)//4-pos
    if left>=sample.samples:continue
    if left<0:
     if left < -96:raise ValueError(f'Gap in {lang} near {pos/48000:.3f}')
     data.extend(bytes(-left*4))
    data.extend(bytes(sample.planes[0])[4*max(0,left):4*min(sample.samples,b*48-pos)])
   if len(data)>=(b-a)*192:break
  if len(data)!=(b-a)*192:raise ValueError(f'Short audio {lang} {a}')
  buf=io.BytesIO()
  with wave.open(buf,'wb') as w:
   w.setparams((2,2,48000,0,'NONE',''));w.writeframes(data)
  return buf.getvalue()
def main():
 dest=Path(tempfile.mkdtemp(prefix='Pairs03-',dir=root))
 path=dest/'Bill-Pairs03.zip'
 with zipfile.ZipFile(path.with_suffix('.tmp'),'w',zipfile.ZIP_DEFLATED,compresslevel=2) as z:
  for i,(ep,a,b) in enumerate(PLAN,1):
   for lang in ['rus','eng']:
    z.writestr(f'{ep}_{a}_{lang}.wav',cut(root/(ep+'.mka'),lang,a-850,b+850))
   print('PASS',i,'/',len(PLAN),ep,a,flush=True)
  z.writestr('pairs.json',json.dumps(dict(margin_ms=850,clips=PLAN)))
 with zipfile.ZipFile(path.with_suffix('.tmp')) as z:
  if z.testzip():raise ValueError('ZIP CRC')
 path.with_suffix('.tmp').rename(path)
 print('DONE',path)
if __name__=='__main__':main()
