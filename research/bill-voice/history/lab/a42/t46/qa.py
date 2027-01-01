from playwright.sync_api import sync_playwright
import sys
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 page=b.new_page(viewport=dict(width=1100,height=800))
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 page.goto('file://'+sys.argv[1])
 ev=page.evaluate
 for w in [1100,360,400]:
  page.set_viewport_size(dict(width=w,height=880))
  assert ev('document.body.scrollWidth<=innerWidth'),w
  if w==400:page.screenshot(path='t46/mobile.png')
 page.click('#play')
 page.wait_for_timeout(400)
 print(ev('[ctx.state,mode,dur,time()]'))
 assert ev("mode=='46B' && time()>.13")
 page.keyboard.press('a')
 assert ev("mode=='45' && time()>.2")
 page.keyboard.press('a')
 assert ev("mode=='46B' && time()>.2")
 for i in range(ev('data.length')):
  page.select_option('#cases',str(i))
  for k in ev('Object.keys(curr.audio)'):
   page.click('[data-k="'+k+'"]',timeout=2000)
   assert ev('!!src && dur>1.5 && src.buffer.length>10000')
  print(i,ev('[mode,dur]'))
 page.click('#play')
 assert not errors,errors
 b.close()
