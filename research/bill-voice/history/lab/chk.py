from report import *
b=np.load('band.npy')
for g in groups[:6]+[groups[-5]]:
 print(ty[g[0]],ids[g[0]])
 for j,x in enumerate(b[g].mean(0)):
  y=x[0,360:];print(j,peaks(y,3,12,step=1.5,fac=1000,d=12),end='  ')
  if j%2==1:print()
