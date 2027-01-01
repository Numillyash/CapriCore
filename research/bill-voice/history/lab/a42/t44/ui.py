from playwright.sync_api import sync_playwright
import numpy as np,soundfile as sf
from pathlib import Path
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 page=b.new_page(viewport=dict(width=1280,height=850))
 errors=[]
 page.on('pageerror',lambda e: (print('ERROR',e),errors.append(str(e))))
 page.goto('file:///mnt/data/Bill-FX44.html')
 def ev(s):return page.evaluate(s)
 def click(s):page.click(s,timeout=2000)
 print(errors,ev('[key,m,duration]'))
 page.screenshot(path='t44/screen.png')
 click('#play');page.wait_for_timeout(390)
 print(ev('[ctx.state,mode,ctx.currentTime-start]'))
 ev('window._src=source; true')
 click('#ab')
 assert ev('source===window._src && m===1 && ctx.currentTime-start>.2')
 page.keyboard.press('a');assert ev('m===5')
 click('#play')
 for code in ['turn','pause','34','stress']:
  click('[data-id="'+code+'"]')
  for amp in [1,3,5,8]:
   click(f'[data-n="{amp}"]')
   print(code,amp,ev('typeof save'))
   page.wait_for_timeout(170)
   with page.expect_download(timeout=3000) as d:click('#save')
   target=Path('t44')/d.value.suggested_filename
   d.value.save_as(target)
   x,sr=sf.read(target)
   y=sf.read(f't44/x{amp}/qwen-A-{code}-42029.wav')[0]
   assert sr==24000 and len(x)==len(y) and abs(x-y).max()<2e-7
 for seed in ['42017','42053','42029']:
  page.select_option('#seed',seed)
  for code in ['turn','pause','34','stress']:
   click('[data-id="'+code+'"]')
   assert ev('duration>1 && x.length===y.length')
 for w in [360,390,1280]:
  page.set_viewport_size(dict(width=w,height=845))
  print(w,ev('[document.body.scrollWidth,document.body.scrollHeight]'))
  assert ev('document.body.scrollWidth<=innerWidth')
  if w==390:page.screenshot(path='t44/mobile.png')
 click('#loop'); ev('pos=duration-.15;play()');page.wait_for_timeout(500)
 assert ev('mode && ctx.currentTime-start<1')
 ev('stop()')
 assert not errors,errors
 print('passed')
 b.close()
