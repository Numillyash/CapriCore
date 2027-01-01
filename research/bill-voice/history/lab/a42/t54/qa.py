from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 page=b.new_page(viewport=dict(width=1170,height=880))
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 page.goto('file:///mnt/data/Bill-Compare54.html')
 ev=page.evaluate
 for w in [1170,360,400]:
  page.set_viewport_size(dict(width=w,height=880))
  print(w,ev('document.body.scrollWidth'),errors)
  assert ev('document.body.scrollWidth<=innerWidth')
  if w!=360:page.screenshot(path='t54/m'+str(w)+'.png')
 assert ev("idx===4")
 page.click("#quick");page.wait_for_timeout(300);assert ev("mode==='mini' && dur>10 && idx===4 && !!src");page.click("#quick");assert ev("idx===4 && !src")
 page.click("[data-mode=alt]");assert ev("mode==='alt'");page.click("[data-l=mix]")
 page.click('#play');page.wait_for_timeout(350)
 assert ev("mode=='mix'&& current()>.12")
 page.keyboard.press('4');assert ev("mode==='ref' && current()>.2")
 page.click('#play')
 for i in range(5):
  page.locator('#lines button').nth(i).click(timeout=1500)
  assert ev('idx')==i
  for k in ev('Object.keys(data[idx].audio)'):
   page.click('[data-mode="'+k+'"]',timeout=1500)
   assert ev('dur>1.3 && dur<6. && mode==="'+k+'"')
  print(i,ev('[mode,dur]'))
 page.click("#next");page.click("#quick");page.wait_for_timeout(200);assert ev("mode==='mini' && dur>4.5 && !!src");page.click("#quick");assert ev("mode==='mix' && !src");page.click("#play");page.wait_for_timeout(280);page.click("[data-l=less]");assert ev("!!src && current()>.2 && level[0]==='less'");page.click("[data-l=more]");page.click("[data-l=mix]");page.click("#play");page.click("#prev")
 page.click('#loop');page.click('#play');ev('src.stop(ctx.currentTime+.05)');page.wait_for_timeout(330);assert ev('!!src && current()<1.')
 page.click('#all');assert ev('seq && mode==="mix" && idx===0 && !!src')
 for i in range(5):
  ev('src.stop(ctx.currentTime+.05)');page.wait_for_timeout(250)
  assert ev('idx')==min(i+1,4)
 assert ev("!seq && !src")
 print(errors)
 assert not errors
 b.close()
