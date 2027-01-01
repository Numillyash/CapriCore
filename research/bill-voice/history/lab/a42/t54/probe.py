from test53 import *
import setup
def perf(k):
 x=sf.read(k+'.wav')[0]
 t,h,u,w,e=marks(x)
 print(k,' '.join(('%3d'%np.median(h[v]) if np.sum(v)>2 else '---') for v in [(t>=a)&(t<a+.1)&u for a in np.arange(0,len(x)/S,.1)]))
 c,m=measures(x);print(m.round(2),c.round(1))
if __name__=='__main__':
 ks=['t52/ref94','t52/lead94','t53/f94','t53/e94','t52/srcref','t53/ftak','t53/ntak']
 for k in ks:perf(k)
 setup.d=Path('t54')
 for i,k in enumerate(ks):setup.names[str(i)]=k+'.wav'
 setup.vis(['0','2','1'],'probe')
