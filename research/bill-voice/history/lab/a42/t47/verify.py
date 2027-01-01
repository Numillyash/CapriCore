from mix47 import *
for name in ['ref','dry','46B','nlead','nB']:
 x=inp(name)
 s=refs if name=='ref' else segs if name in ['dry','46B'] else warp(segs)
 t,f,v=pitch(x)
 print(name,'Praat', [round(np.median(f[(t>=a)&(t<b)&(f>175)&(v>.50)])) for a,b in s])
a=np.load(P/'new.npz')
l=a['lead']
n=micro(a['near'],4,1.27*.9,1.5,2.73);b=micro(a['deep'],5.1,1.06*.9,1.12,2.38)
e=micro(band(.7*a['near']+.63*a['deep'],520,3800),32,.95,.73,1.07)
w=.51*n+.56*b+.16*e
w+=.096*grit(l+w)
print('level preEQ',20*np.log10(rms(w)/rms(l)))
print('by section', [round(20*np.log10(rms(clip(w,i,j))/rms(clip(l,i,j))),1) for i,j in warp(segs)])
for name in ['46B','nB','nA','ref']:
 x=inp(name); print(name,len(x),loudness(x),np.max(abs(x)))
