"""Render one mono 24 kHz voice. Requires numpy, soundfile, pyloudnorm and FFmpeg with rubberband."""
from pathlib import Path
from subprocess import check_output
import numpy as np, soundfile as sf, pyloudnorm as py, argparse, tempfile
def trans(x,n):
 if not n:return x
 out=check_output(['ffmpeg','-loglevel','error','-f','f32le','-ar','24000','-ac','1','-i','-','-af','rubberband=pitch=%.10f:pitchq=quality:formant=shifted'%(2**(n/12)),'-f','f32le','-'],input=np.pad(x,(7200,12000)).astype('<f').tobytes())
 return np.frombuffer(out,'<f')[7200:7200+len(x)].astype(float)
meter=py.Meter(24000)
def norm(x):return x*10**((-23-meter.integrated_loudness(x))/20)

if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument('input',type=Path)
 opt=p.parse_args()
 x,sr=sf.read(opt.input)
 if sr!=24000 or x.ndim!=1 or len(x)<12000 or not np.isfinite(x).all() or abs(x).max()<1e-6:
  p.error("Expected audible 24 kHz mono, at least 0.5 seconds")
 out=Path(tempfile.mkdtemp(prefix='BillLayers23-',dir=opt.input.parent))
 o={}
 for n in [0,-3,.75,3,3.75]:
  print('Pitch',n,flush=True)
  y=trans(x,n)
  if len(y)!=len(x):raise RuntimeError('Unexpected Rubber Band length')
  o[n]=norm(y)
 variants=[x,o[0]+.14*o[-3]+.21*o[.75],o[0]+.65*o[-3]+.79*o[.75],o[3]+.65*o[0]+.79*o[3.75]]
 variants=[norm(y) for y in variants]
 gain=min(1.,.93/max(abs(y).max() for y in variants))
 for n,y in zip(['vector','subtle','strong','lower-anchor'],variants):
  sf.write(out/(n+'.wav'),y*gain,sr,subtype='PCM_16')
 print('DONE',out)
