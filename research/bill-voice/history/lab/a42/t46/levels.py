from render import *
def db(x):return 20*np.log10(x+1e-12)
def proj(main,y):
    px=(main@y)/(main@main)
    return db(rms(y-px*main)/rms(px*main))
for k in ['stress','pause','turn','34']:
 get=lambda n:sf.read('t46/wav/'+k+'-'+n+'.wav')[0]
 x=get('dry')
 z=get('lead')
 a=lagged(hold(x,layer(x,.76)),4.5,.22,1.04)
 b=lagged(hold(x,get('low')),11,.37,.79)
 u=get('wet')
 print(k,'paired',np.round([proj(x,get('44')),proj(process(x),get('45')),proj(z,get('46B'))],2),'gain',np.round([db(rms(.475*get('low'))/rms(x)),db(rms(.60*b)/rms(z)),db(rms(.53*a)/rms(z))],2))
