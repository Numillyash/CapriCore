from scan import *
from dsp import *
from fx43 import peak
TC=[(.10,.272),(.565,.682),(.987,1.147)]
def color(x,params):
 w,d,r,s,g=params
 return scatter(timbre(x,w,d,r,g),s)
if __name__=='__main__':
 tar=compact(read(ori));vow=compact(read(ori),TA)
 for f,t in [(fx,TQ),('t45/case.wav',TC)]:
  print(f)
  for p in [(0,0,0,0,0),(.085,.29,.19,.12,1),(.1,.45,.17,.18,1.3),(.11,.42,.18,.22,1.5),(.1,.65,.1,.28,1.3)]:
   y=color(read(f),p)
   u=compact(y);v=compact(y,t)
   print(p,'mae',np.mean(abs(u[4:18]-tar[4:18])).round(2),np.mean(abs(v[4:18]-vow[4:18])).round(2),'peak',peak(y).round(3)[0],'stats',u[:4].round(2),u[-1],v[-1],(v[4:17]-vow[4:17]).round(1),flush=True)
