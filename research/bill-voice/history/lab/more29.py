from pathlib import Path
import pickle, numpy as np, scipy.io.wavfile as wav
p=Path('deliver29/replay29.py')
v=p.read_text()
v=v.replace('two mono','three mono').replace('   r=measure(x,y)','   y.append(shape(x,y[0]))\n   r=measure(x,y)').replace("('mid','soft','strong')","('mid','soft','strong','mask')")
p.write_text(v)
(p.parent/'mask').mkdir(exist_ok=True)
for i,x in enumerate(pickle.load(open('plane29','rb')),51):
 wav.write(p.parent/'mask'/f'{i:03d}-mask.wav',48000,np.rint(x*32768).astype('<i2'))
