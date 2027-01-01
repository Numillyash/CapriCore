from dyn30 import *
def process(i):
 a=gcc(read(i))
 np.save('g'+str(i),a)
 return i
def show(i):
 a=np.load('g'+str(i)+'.npy')
 for j in range(0,len(a),33):
  v=a[j:j+33]
  x=nd.gaussian_filter1d(v**2,4,axis=1).mean(0)**.5
  p=s.find_peaks(x,distance=80)[0];p=p[np.argsort(-x[p])[:4]]
  k=v[np.arange(len(v)),np.argmax(abs(v[:,555:1190]),axis=1)+555]
  print('%4.2f'%(j*.003), ' '.join('%5.2f/%i'%(l/48,x[l]*1000)for l in p[:3]),'%+.2f'%(np.sign(k).mean()))
if __name__=='__main__':
 import multiprocessing as mp
 with mp.Pool(3) as pool:print(pool.map(process,[i for i in num if i not in (51,62,64)]))
