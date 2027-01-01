from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 page=b.new_page(viewport=dict(width=1220,height=950))
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 page.goto('file:///mnt/data/Bill-Compare47.html')
 ev=page.evaluate
 for w in [1220,360,400]:
  page.set_viewport_size(dict(width=w,height=880))
  print(w,ev('document.body.scrollWidth'),errors)
  assert ev('document.body.scrollWidth<=innerWidth')
  if w==400:page.screenshot(path='t47/mobile.png')
 assert ev('document.images[0].naturalWidth>1000')
 page.click('#play');page.wait_for_timeout(330)
 print(ev('[ctx.state,mode,dur,time()]'))
 assert ev("mode=='nB'&& time()>.16")
 page.keyboard.press('a');assert ev("mode==='ref' && time()>.2")
 page.keyboard.press('a');assert ev("mode==='nB' && time()>.2")
 page.click('#play')
 page.locator('summary').first.click()
 for i in range(6):
  page.select_option('#part',index=i)
  for k in ev('Object.keys(data)'):
   page.click('[data-k="'+k+'"]',timeout=2000)
   assert ev('dur>0.52 && dur<8.31 && pos===0')
  print(i,ev('[mode,dur]'))
 page.click('#loop');page.click('#play');page.wait_for_timeout(2600)
 assert ev("!!src && time()<1.2")
 print(errors)
 assert not errors
 b.close()
