from lag28 import *
rz=zipfile.ZipFile(glob.glob('in28/*/*Review*')[0]);iz=zipfile.ZipFile(glob.glob('in28/*/*Index*')[0])
items=json.loads(rz.read('review.json'))
def clip(v):
 sr,x=wav.read(io.BytesIO(rz.read(v['id']+'.wav')));return sr,x
if __name__=='__main__':
 for v in items:
  if v['id'].startswith('S01E19') and 1150000<v['from_ms']<1200000:
   sr,y=clip(v);print(v['id'],v['from_ms'],v['to_ms'],v['ru'],sr,y.shape)
 for c in json.loads(iz.read('S01E19.json'))['subtitles'][0]['cues']:
  if 1152000<c[0]<1196000:print(*c)
 for e in ['S02E15','S02E17']:
  q=[v for v in items if v['id'].startswith(e)]
  print(e,len(q),clip(q[0])[1].shape)
