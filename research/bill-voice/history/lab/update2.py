from pathlib import Path
src=Path('controller27').read_text()
fn=Path('hz.py').read_text().split('if __name__')[0].split('import multiprocessing as mp\n')[1].replace('def mh(o):','def hzcontrast(x):').replace('o[-1]','x').replace('m=np.array([dt(j)for j in range(12)])','m=np.array([dt(0)])').replace('return np.array(out)','return np.round(np.array(out)[1:,0,60:].mean(0).astype(float),6).tolist()')
src=src.replace('def measure(x):',fn+'\ndef measure(x):').replace("result={'detune':sig40,","result={'detune':sig40,'hz4':hzcontrast(x),")
Path('controller27').write_text(src)
