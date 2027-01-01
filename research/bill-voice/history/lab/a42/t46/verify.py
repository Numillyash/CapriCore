from ratios import *
def detail(paths):
 ar=np.array([ratio(sf.read(k)[0]) for k in paths])*1000
 a=ar[:,68:86].mean(1)
 b=.5*(ar[:,43:57].mean(1)+ar[:,100:114].mean(1))
 print('n',len(paths),'above',sum(a>b),'diff',round(np.median(a-b),3),'mean pk',np.argmax(ar.mean(0)[60:100])+60,'average',round(a.mean(),3))
 return ar
refs=detail(B)
detail([k.replace('/a/','/b/') for k in B])
detail([str(k) for k in Path('Bill-Turbo39/a').glob('*.wav') if str(k) not in B])
paths=['stress','pause','turn','34']
for n in ['dry','44','45','46A','46B','46C']:
 print(n,end=' ');detail(['t46/wav/'+k+'-'+n+'.wav' for k in paths])
for k in paths:
 get=lambda n:sf.read('t46/wav/'+k+'-'+n+'.wav')[0]
 x=get('dry')
 near=get('near');low=get('low')
 v=get('wet')
 print(k,'wet relative',round(20*np.log10(np.linalg.norm(v)/np.linalg.norm(get('lead'))),1))
 for name in ['44','45','46B']:
  z=get(name)
  ix=np.arange(len(x))/24000
  lx=np.interp(ix-.011,ix,low,left=0)
  a=np.column_stack([x,low if name!='46B' else lx,near])
  h=np.linalg.lstsq(a,z,rcond=None)[0];r=20*np.log10(abs(h[1])*np.linalg.norm(low)/np.linalg.norm(h[0]*x))
  print(name,h.round(2),r.round(2))
