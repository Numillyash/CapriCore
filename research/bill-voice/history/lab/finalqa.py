from pathlib import Path
import base64,io,wave,json
from PIL import Image
s=Path('/mnt/data/Bill-Audit27.html').read_text().split('<script>')[1].split('</script>')[0]
Path('j27.js').write_text(s)
d=json.loads(s.split('const data=')[1].split(';\n')[0]);print(len(d))
for r in d:
 w=wave.open(io.BytesIO(base64.b64decode(r['a'])))
 assert w.getframerate()==24000 and w.getnframes()>24000
 Image.open(io.BytesIO(base64.b64decode(r['spec']))).verify()
 assert abs(r['p']-r['y'][11][7])<.00001
print(min(h[7] for r in d for h in r['y']),max(h[7] for r in d for h in r['y']))
print([r['lab'] for r in d[33:48] if r['d']>.025])
