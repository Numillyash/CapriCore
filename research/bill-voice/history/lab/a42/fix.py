from pathlib import Path
import base64,json,sys,hashlib,time
from playwright.sync_api import sync_playwright
repo=Path('repo');out=Path('fixed');out.mkdir(exist_ok=True)
C=json.load(open(repo/'bill-cipher.visuals.json'))
I=['caneDance','caneHover','allSeeingEye','tipHat','power','juggle','laugh','ponder','knock','recline']
G=list(C['glitch']['variants'])
assert set(I)=={k for k,x in C['idle'].items() if isinstance(x,dict)}
html="""<!doctype html><meta charset="utf-8"><canvas width="512" height="512"></canvas><script type=module>
import {billMood,billPortraitTexture,billFrame,billPreviewBurst} from '/renderer/bill-visuals.mjs';
import {idlePlayback} from '/renderer/bill-idle.mjs';
const img=new Image();img.src='/neutral.png';await img.decode();
const canvas=document.querySelector('canvas'), c=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
const bg=c.createRadialGradient(256,246,0,256,256,360);bg.addColorStop(0,'#323647');bg.addColorStop(1,'#0c101a');
const tex=billPortraitTexture(),mood=billMood('neutral',null,'idle',false);
let idle=null,burst=null,seed=423;
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
window.set=(a)=>{const [k,glitch]=a;idle=glitch?null:idlePlayback(k,random);burst=glitch?billPreviewBurst(k,0,1,'neutral',0):null};
window.paint=(times)=>times.map(t=>{
const frame=burst && t>=0 ? billFrame(burst,t,'neutral',false):null;
const art=tex(img,'neutral',mood,frame,idle?idle(t):null);
c.fillStyle=bg;c.fillRect(0,0,512,512);c.drawImage(art,0,0,512,512);
return canvas.toDataURL('image/png').split(',')[1]});
</script>"""
def route(r):
 name=r.request.url.rsplit('/',1)[1]
 name={'sprite-neutral.png':'neutral.png','sprite-pose-ceiling-upside-down.png':'bill-cipher-ceiling-upside-down.png'}.get(name,name)
 if not name:r.fulfill(body=html,content_type='text/html');return
 if name not in ['bill-cipher-ceiling-upside-down.png','neutral.png','bill-cipher.visuals.json','bill-visuals.mjs','bill-idle.mjs','bill-idle-scenes.mjs','bill-layout.mjs','bill-transformations.mjs','presence-model.mjs']:r.abort();return
 r.fulfill(body=(repo/name).read_bytes(),content_type={'mjs':'text/javascript','png':'image/png','json':'application/json'}[name.split('.')[-1]])
frames=[]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
 p=b.new_page()
 p.on('pageerror',lambda e:print('ERROR',e,flush=True));p.on('console',lambda m:print(m.text[:110],flush=True) if m.type=='error' else None);p.route('**/*',route);p.goto('http://bill.local/');p.wait_for_function('!!window.paint',timeout=8000)
 for k in ['cascade']:
  cfg=(C['idle'] if k in I else C['glitch']['variants'])[k]
  duration=cfg['durationMs'];step=50 if k in I or k=='cascade' else 40
  ticks=[(t,min(step,duration-t)) for t in range(0,duration,step)]
  if k in G:ticks=[(-1,320)]+ticks+[(-1,240)]
  p.evaluate('a=>window.set(a)',[k,k in G])
  p.evaluate('window.paint([0])');p.wait_for_load_state('networkidle');p.wait_for_timeout(300)
  for n in range(0,len(ticks),10):
   batch=ticks[n:n+10]
   paths=[out/(k+'_'+str(t)+'.png') for t,d in batch]
   if not all(path.exists() for path in paths):
    imgs=p.evaluate('a=>window.paint(a)',[t for t,d in batch])
    for path,s in zip(paths,imgs):path.write_bytes(base64.b64decode(s))
   frames.extend([[k,str(path),d] for path,(t,d) in zip(paths,batch)])
  print(k,len(ticks),len(frames),flush=True)
  Path('fixed.json').write_text(json.dumps(frames))
 b.close()
