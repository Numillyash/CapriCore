from adjust import *
import t52.tweak
p=Path('t52/pair.py').read_text()
exec(p[p.index("control['94']"):p.index("def prep")])
x=get('src94')
tt,r,p,vol=control['94'].T
clk=np.r_[0,np.cumsum((r[1:]+r[:-1])/2*np.diff(tt))]
for n,up in enumerate([.76,1.12]):
 ctrl=np.unique(np.r_[tt,[1.15,1.32,1.68,1.754,1.89,2.025]])
 pit=np.interp(ctrl,tt,p)+up*np.interp(ctrl,[0,.6,.77,.9,1,1.15,1.32,1.45,1.53,1.603,1.68,1.754,1.82,1.89,1.978,2.006,2.025,2.105],[0,0,.98,0,1.1,2.36,1.35,2.42,2.35,2.02,2.9,4.35,4.4,3.8,2,0,0,0])
 v=adj(x,list(zip(ctrl,pit)),1.072,list(zip(tt,r)))
 v=shape(v,clk,vol)
 pos=2.024
 j=int(np.interp(pos,tt,clk)*S)
 v=np.r_[trim(v,0,j/S),silence(.116),trim(v,j/S,len(v)/S),silence(.17)]
 o=np.load('t52/94.npz')
 assert len(v)==len(o['x'])
 time=np.arange(len(v))/S
 m=np.interp(time,[0,.79,.839,2.22,2.31],[0,0,1,1,0])
 v=m*v+(1-m)*o['x']
 v=shape(v,[0,1.42,1.67,1.8,1.96,2.15,2.34],[0,0,1.4,1.8,2.1,1.7,0])
 a,b=layers(v)
 np.savez('t54/alt.npz',x=v,a=a,b=b,u=o['u'])
 z=adjust(8,1,.37,.09,.08,.72,path='t54/alt.npz');write('alt'+str(n),z)
