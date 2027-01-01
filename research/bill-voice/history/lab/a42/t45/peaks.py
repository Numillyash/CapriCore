from inspect45 import *
from fx43 import peak
import json
base=json.load(open('Bill-Turbo39/data.json'))['items']
B=['Bill-Turbo39/a/'+k+'.wav' for k,v in base.items() if v['group']=='B']
def peaks(x,ts):
 for t in ts:
  a=x[int(t*S)-540:int(t*S)+540]
  z=20*np.log10(abs(np.fft.rfft(a*np.hanning(len(a)),n=S))+1e-8)
  p=signal.find_peaks(z[:8200],distance=48,prominence=4)[0]
  p=p[p>180]
  p=sorted(p[z[p].argsort()[::-1][:12]])
  print('%4.2f'%t,' '.join(['%d/%d'%(u,round(z[u]-max(z[p]))) for u in p]))
if __name__=='__main__':
 for f,ts in [(ori,[.48,.57,.93,1.35,2.14,2.43,2.69,3.54,3.64,4.15,4.48]),(fx,[.14,.42,.67,1.29,1.53,1.83,2.06,2.55,3.47,3.85,4.05])]:
  x=read(f);print(f,peak(x));peaks(x,ts)
 print('B',len(B))
