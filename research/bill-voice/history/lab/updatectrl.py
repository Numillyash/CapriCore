from pathlib import Path
src=Path('controller27').read_text()
fn=Path('follow27.py').read_text().split('def work')[0].split('import multiprocessing as mp\n')[1]
fn+="""
def detune(x):
 m=trace40(x)
 return dict(d40=num(m[3,80]-m[3,40]),pos=num(m[3,80]),neg=num(m[3,40]),area=np.round(m[:10,30:91].astype(float),6).tolist())
"""
src=src.replace('def measure(x):',fn+'\ndef measure(x):').replace(' rms=np.sqrt(np.mean(x*x))',' rms=np.sqrt(np.mean(x*x))').replace(' db=20*np.log10(rms)',' sig40=detune(x)\n db=20*np.log10(rms)').replace("result={'db':num(db)","result={'detune':sig40,'db':num(db)")
src=src.replace("if a:log(' ',ch,", "if a:log(' ',ch,'d40', round(float(np.median([v['detune']['d40'] for v in a])),5),")
Path('controller27').write_text(src)
