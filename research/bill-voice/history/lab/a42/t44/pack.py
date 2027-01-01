from pathlib import Path
import zipfile,json
p=Path('t44')
out=Path('/mnt/data/Bill-Voice44.zip')
assert len(json.load(open(p/'check.json')))==36
with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:
 for name in ['README.txt','Bill-Voice44.py']:z.write(p/name,name)
 for name in ['stats.json','check.json']:z.write(p/name,'checks/'+name)
 z.write('fx/small.json','checks/previous.json')
 for f in sorted(Path('.').glob('qwen-A-*-42029.wav')):
  z.write(f,'dry/'+f.name)
  for n in [1,3,5,8]:
   dest='x'+str(n)+'/'+f.name
   z.write(p/dest,dest)
with zipfile.ZipFile(out) as z:assert len(z.namelist())==25 and z.testzip()==None
