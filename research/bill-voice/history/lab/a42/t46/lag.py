from fx43 import *
base=json.load(open('Bill-Turbo39/data.json'))['items']
B=['Bill-Turbo39/a/'+k+'.wav' for k,v in base.items() if v['group']=='B']
def lag(x):
 r=lattice(x)
 def val(i):return r[:,148+i]-.5*(r[:,148+i-10]+r[:,148+i+10])
 return np.array([val(i) for i in [-100,100,-33,33]])
if __name__=='__main__':
 ar=[]
 for s in B:
  x,sr=sf.read(s);c=lag(x);ar.append(c)
  print(Path(s).stem, np.round(1000*c[0,[0,3,6]]).astype(int),np.round(1000*c[1,[3,6]]).astype(int),round((c[0,3]-c[1,3])*1000))
 print('med',np.round(np.median(ar,0)*1000).astype(int))
 print('n',np.sum(np.array(ar)[:,0,3]>np.array(ar)[:,1,3]))
 for d in [-24,-12,0,12,24]:
  x=sf.read('qwen-A-turn-42029.wav')[0];y=np.load('fx/qwen-A-turn-42029.npy')
  print(d, np.round(lag(x+.475*np.roll(y,d*24))[:2,:6]*1000).astype(int))
