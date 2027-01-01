from env29 import *
from clean30 import *
import pickle
def run(i):
 import s29
 s29.z=zipfile.ZipFile(s29.z.filename)
 x=read(i);a,b,f,q=clean(x);m=x.mean(1)
 print(i,round((q>.5).mean(),2),np.percentile(f[q>.5],[10,50,90]).round(1),round(20*np.log10(np.std(b-a)/np.std(a)),1),flush=True)
 return a,b,f,q,focus(b,f,q)
if __name__=='__main__':
 import multiprocessing as mp
 with mp.Pool(3) as pool:out=pool.map(run,num)
 pickle.dump(out,open('out30','wb'))
