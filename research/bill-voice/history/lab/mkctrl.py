from look import *
from pathlib import Path
eps={n:[[i+1,j['start_ms'],j['end_ms']] for i,j in enumerate(man) if j['episode']==n] for n in ['S01E19','S02E15','S02E17','S02E04']}
src=Path('controller27').read_text().replace('__EP__',repr(eps)).replace('db=20*np.log10(rms)','db=20*np.log10(rms)\n fullscale=int((abs(x)>=.9999).sum())').replace("int((abs(x*rms)>=.9999).sum())","fullscale")
Path('/mnt/data/Bill-Control27.py').write_text(src)
