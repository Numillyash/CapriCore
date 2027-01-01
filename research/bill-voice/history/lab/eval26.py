from dep import *
import warnings
warnings.filterwarnings('ignore', category=wav.WavFileWarning)
L=pickle.load(open('testset','rb'))
ids=[6,35,42,16,94,10]
def run():
 for w in [[.14,.21],[.55,.65],[.85,1],[0,0]]:
  D=[]
  for x,l,h in L:
   y=x+l*w[0]+h*w[1]
   p=clean(y)
   D.append([c300(x),c300(y),c300(p),sisdr(x,y) if max(w) else 0,sisdr(x,p),sisdr(x,clean(y,4))])
  print(w,np.round(np.mean(D,axis=0),4),np.round(np.array(D)[:,1],3))
 for i,y in enumerate([read(q,'new-E.wav'),read(q,'new-D.wav'),read(q,'new-A.wav')]):print(i,c300(y))
 print('ls')
 for a in c:
  if a['split_09']=='train' and a['group_B']=='0':print(a['id'],a['episode'],a['seconds'],a['text_09'][:33])
if __name__=='__main__':run()
