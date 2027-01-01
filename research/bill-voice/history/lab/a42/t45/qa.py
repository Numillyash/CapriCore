from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 page=b.new_page(viewport=dict(width=1220,height=950))
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 page.goto('file:///mnt/data/Bill-Spectra45.html')
 def ev(s):return page.evaluate(s)
 def check():
  page.wait_for_function('a.readyState>1 && !a.paused && a.currentTime>0.015',timeout=2500)
  return round(ev('a.duration'),3)
 for w in [1220,360,390]:
  page.set_viewport_size(dict(width=w,height=880))
  assert ev('document.body.scrollWidth<=innerWidth')
  if w==390: page.screenshot(path='t45/phone.png')
 assert ev('document.images[0].naturalWidth>1000')
 page.click('#fast')
 print(check())
 page.click('#parts summary')
 for k in ['original','old','full','match','pitch','envelope','texture']:
  page.click('[data-k="'+k+'"]');print(k,check())
 for p in ['pause','stress','turn']:
  page.select_option('#phrase',p);print(p,check());page.click('[data-k="old"]');print(check())
 page.click('#fast');print(check())
 assert not errors,errors
 b.close()
