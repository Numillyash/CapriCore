import os,glob,zipfile,io,json,csv
import numpy as np, scipy.signal as s, scipy.ndimage as nd,scipy.io.wavfile as wav
from scipy.fft import rfft,irfft
def get(n):return zipfile.ZipFile(glob.glob('in26/*/Bill-'+n+'*.zip')[0])
z=get('RU');m=get('Acoustics');q=get('Samples24')
def csvdata(n):return list(csv.DictReader(m.read(n+'.csv').decode('utf-8-sig').splitlines(),delimiter=';'))
c=csvdata('clips')
man=[json.loads(l) for l in z.read('manifest.jsonl').decode().splitlines()]
def read(z,n):
 sr,y=wav.read(io.BytesIO(z.read(n)));assert sr==24000 and y.ndim==1
 return y.astype(float)/(32768 if y.dtype==np.int16 else 1)
def raw(i):return read(z,man[i-1]['audio'])
if __name__=='__main__':
 from collections import Counter
 print(Counter((a['group_B'],a['split_09']) for a in c))
 for d in [a for a in c if a['id'] in ['6','8','35','42','94']]+sorted(c,key=lambda a:-float(a['C300']))[:6]: print(*[d[k] for k in ['id','episode','split_09','C300','R78','seconds','hnr_db','text_09']])
 for g in ['0','1']:
  for sub in ['train','all']:
   L=[a for a in c if a['group_B']==g and (sub=='all' or a['split_09']==sub)]
   print(g,sub,len(L),sum(float(a['seconds']) for a in L),np.mean([float(a['C300']) for a in L]),sum(float(a['C300'])>.035 for a in L))
 for n in ['new-E.wav','6-new.wav']:print(n,read(q,n).shape)
