from pathlib import Path
import inspect
from adj30 import update
p=Path('deliver30')
s=Path('clean30.py').read_text()+'\n'+inspect.getsource(update)+'''
if __name__=="__main__":
 import zipfile,io,sys,tempfile
 import scipy.io.wavfile as wav
 from pathlib import Path
 if len(sys.argv)!=2:raise SystemExit("python replay30.py Bill-Stereo28-3l058btk.zip")
 dest=Path(tempfile.mkdtemp(prefix="Voice30-",dir=Path.cwd()))
 print("Output",dest)
 with zipfile.ZipFile(sys.argv[1]) as source:
  for i in range(51,66):
   file=("S02E15" if i<64 else "S02E17")+f"_{i:03d}.wav"
   rate,raw=wav.read(io.BytesIO(source.read(file)))
   if rate!=48000 or raw.ndim!=2 or raw.shape[1]!=2 or raw.dtype!=np.int16:
    raise ValueError(f"Expected 48 kHz stereo PCM16 in {file}")
   x=raw.astype(float)/32768
   a,b,f,q=clean(x)
   u,v,_,_,d=update(x)
   for label,y in zip(["space","voice","max"],[a,u+d*(v-u),focus(b,f,q)]):
    pcm=np.rint(y*32768).clip(-32768,32767).astype("<i2")
    wav.write(dest/f"{i:03d}-{label}.wav",48000,pcm)
   print(f"{i-50}/15  #{i} OK",flush=True)
'''
(p/'replay30.py').write_text(s)
