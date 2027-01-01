from report import *
y=np.load('smraw.npy')
if __name__=='__main__':
 for g in groups[:5]+[np.arange(214,226)]:
  print(g[0])
  for k in range(3):
   a=nd.gaussian_filter1d(y[g,k].mean(0),3,axis=-1)
   print(k,'ct',np.argmax(a[:,0],1)+1,'hz',np.argmax(a[:,1],1)+1)
