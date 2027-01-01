from mix47 import *
import contour as c
def new():
 s=Path('t47/contour.py').read_text()
 s=s[s.index('def guide('):s.index('def make(')]
 s=s.replace('def guide','def adjusted').replace('8.35','9.0').replace('strength*step','np.interp(t,[0,1.3,1.9,2.4,3.2,3.66,4.0,4.4,4.9,5.25,5.55,5.94,6.18,6.32],[.80,.84,.83,.80,.83,.96,.96,.87,.94,.96,1.025,1.,.86,.75])*step')
 exec(s,globals())
 x=inp('dry')
 y=adjusted(x)
 lead,near,deep,bold,wet=make(y)
 np.savez(P/'new.npz',y=y,lead=lead,near=near,deep=deep,wet=wet)
 write('nA',bold);write('nlead',lead)
 write('nB',blend(y,lead,near,deep,.9,.51,.56,1))
 write('nC',blend(y,lead,near,deep,.94,.58,.64,1))
if __name__=='__main__':new()
