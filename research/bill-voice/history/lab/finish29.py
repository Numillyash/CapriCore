from bench29 import *
from proto import q
import csv
dst=Path('deliver29')
with (dst/'controls.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f,delimiter=';');w.writerow(['episode','id','start_ms','end_ms','bill','r_mid','r_side','r_LR','r_RL','flag'])
 for v,y,b in zip(items,A[:,:,1,28],mask):
  w.writerow([v['ep'],v['id'],v['start'],v['end'],int(b),*y[2:],int(y[2]<-.015 and y[3]>0)])
with (dst/'qwen_check.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f,delimiter=';');w.writerow(['file','version','lag_abs_x1000','loud_dB','quiet_after_loud_dB'])
 for name,a,b in zip([n for n in q.namelist()if n.endswith(('-old.wav','-new.wav'))],np.load('neg29.npy'),np.load('negbase29.npy')):
  for t,r in zip(['mid','soft','strong','mask'],[*a,b[1]]):w.writerow([name,t,*r[2:5]])
output=Path('/mnt/data')
with zipfile.ZipFile(output/'Bill-Stereo29.zip','w',zipfile.ZIP_DEFLATED)as bundle:
 for p in sorted(dst.rglob('*')):
  if p.is_file():bundle.write(p,p.relative_to(dst).as_posix())
with zipfile.ZipFile(output/'Bill-Stereo29.zip')as bundle:
 assert bundle.testzip() is None and len([n for n in bundle.namelist() if n.endswith('.wav')])==45
import base64
html=Path('page29').read_text().replace('%%PLOT%%',base64.b64encode(Path('lags29.png').read_bytes()).decode()).replace('%%JS%%',Path('ui29.js').read_text()).replace('%%DATA%%',Path('entries29.json').read_text())
assert '%%' not in html and html.count('</script>')==2
(output/'Bill-Stereo29.html').write_text(html,encoding='utf8')
