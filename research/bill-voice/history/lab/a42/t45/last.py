from clarify import *
x=read('t45/case.wav')
y=read('t45/d0.wav')
t=np.arange(len(y))/S
w=np.interp(t,[4.10,4.18,4.40,4.48],[0,1,1,0])
z=same(y,y+w*(process(x,'texture')-y))
print(compact(z,[(4.19,4.35)])[-1])
print(compact(z).round(2),peak(z).round(3))
write('last',z)
