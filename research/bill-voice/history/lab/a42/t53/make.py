from test53 import *
import test53
r=inspect.getsource(test53.render).replace('def render(','def light(').replace('if debug:',"""f=f.replace('room(y,.185)','room(y,.137)').replace('.127*echo','.104*echo')
 v=v.replace('1.18,.136,.225','1.18,.088,.128').replace('1.18,.136,.225','1.18,.088,.128').replace('.119*v','.082*v').replace('weight,.138,1.05','weight,.105,1.05')
 if debug:""").replace("1.18,.136,.225))","1.18,.088,.128))")
exec(r)
atten={'tak':5,'door':8,'why':7,'hush':9,'94':2}
if __name__=='__main__':
 for k,dbv in atten.items():
  outwrite('f'+k,light(k,dbv))
  outwrite('e'+k,light(k,dbv+3))
  outwrite('n'+k,light(k,dbv-2))
