from inspect47 import *
import shutil
out=Path('/mnt/data')
src=Path('t46/player.html').read_text()
a=src.split('<main>')[0].replace('Билл • 46','Билл • 47')
core=src[src.index('function decode('):src.index('function select(')].replace('decode(mode)','curr.slice')
data=encoded({k:inp(k) for k in ['ref','dry','44','45','46A','46B','46C','nlead','nA','nB']})
html=a+(P/'ui.txt').read_text().replace('__COMMON__',core).replace('__PIC__',base64.b64encode((P/'spectra.png').read_bytes()).decode())
(out/'Bill-Compare47.html').write_text(fill(html,data))
for k,f in [('nB','Bill-47B.wav'),('nA','Bill-47A.wav')]:shutil.copyfile(P/(k+'.wav'),out/f)
