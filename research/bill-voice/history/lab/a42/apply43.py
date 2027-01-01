from fx43 import *
from eval import *
folder=Path('fx')
u={}
for i in order:
 k='qwen-A-'+i
 x,s=sf.read(k+'.wav')
 y=np.load(folder/(k+'.npy'))
 z=mix(x,y,.095,0)
 u[k]=peak(z).tolist()
 sf.write(folder/(k+'.wav'),z,24000,subtype='FLOAT')
Path('peaks43.json').write_text(json.dumps(u))
print('medians control/new',np.median(list(u.values())[:3],0),np.median(list(u.values())[3:],0))
