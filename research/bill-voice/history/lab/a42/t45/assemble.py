from finish import *
import zipfile,io,base64
D=Path('/mnt/data');P=Path('t45')
def level(x):
 e=np.sqrt(np.mean(np.lib.stride_tricks.sliding_window_view(x,480)[::120]**2,1))
 return x*min(.92/abs(x).max(),.068/rms(e[e>np.percentile(e,95)*.16]))
def encode(x):
 o=io.BytesIO()
 sf.write(o,x,S,format='WAV',subtype='PCM_16')
 return base64.b64encode(o.getvalue()).decode()
def part(k,a,b):
 x=clip(read(W/(k+'.wav')),a,b)
 x*=signal.windows.tukey(len(x),.025)
 return level(x)
s=np.concatenate((part('original',.312,1.718),np.zeros(5400),part('old-34',.005,.982),np.zeros(5400),part('match',.005,1.423)))
print(len(s)/S)
sf.write(D/'Bill-45-ABC.wav',s,S,subtype='PCM_24')
data={k.stem:encode(level(read(k))) for k in W.glob('*.wav')}
data['short']=encode(s)
(D/'Bill-Spectra45.html').write_text((P/'template.html').read_text().replace('__DATA__',json.dumps(data)).replace('__FIG__',base64.b64encode((P/'spectra.png').read_bytes()).decode()))
tags=['original','old-34','envelope','texture','pitch','full-34','match']
rows={}
for k in tags:
 x=read(W/(k+'.wav'))
 times=TA if k=='original' else TC if k in ['pitch','match'] else TQ
 u=compact(x);v=compact(x,times)
 rows[k]=dict(seconds=len(x)/S,wholePeakHz=u[-1],contrastDb=u[2],p300=float(peak(x)[0]),vowelTimes=times,vowelPeakHz=v[-1],vowelBandsDB=v[4:-1].tolist())
 print(k,round(u[2],1),v[-1],v[13].round(2))
(P/'analysis.json').write_text(json.dumps(dict(bandEdgesHz=edges,results=rows),indent=2))
