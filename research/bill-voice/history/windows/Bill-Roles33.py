"""Bill Roles 33. Offline. Read-only episode inputs. Output contains measurements and short RU reference clips."""
import hashlib,math,io,wave
import sys,os,shutil,tempfile,subprocess,json,zipfile,traceback
from pathlib import Path
ROOT=Path(r'M:\AI\BillDataset')
FILES=Path(__file__).resolve().parent
def log(*a):print(*a,flush=True)
def deps():
 for key in ("OPENBLAS_NUM_THREADS","MKL_NUM_THREADS","OMP_NUM_THREADS"):os.environ.setdefault(key,"1")
 global np,s,nd,rfft,irfft,next_fast_len,av
 d=ROOT/('mdx07-py%d%d'%sys.version_info[:2])
 if d.is_dir():sys.path.insert(0,str(d))
 import numpy as np,scipy.signal as s,scipy.ndimage as nd,av
 from scipy.fft import rfft,irfft,next_fast_len
def select(ep):
 for d in [ROOT,Path.cwd(),FILES]:
  p=d/(ep+'.mka')
  if p.is_file():return p
 raise FileNotFoundError(ep+'.mka')
def segments(path,tasks,info,lang):
 # Decode contiguous frames. Never insert zero samples at rounded PTS.
 cursor=None;pending=[];j=0;worst=0;resets=0
 with av.open(str(path)) as inp:
  tracks=[u for u in inp.streams.audio if u.metadata.get('language')==lang]
  if len(tracks)!=1:raise ValueError('Expected exactly one requested track, got '+str(len(tracks)))
  stream=tracks[0]
  codec=stream.codec_context
  if codec.sample_rate!=48000 or len(codec.layout.channels)!=2:raise ValueError('Expected stereo at 48 kHz')
  cv=av.AudioResampler(format='s16',layout='stereo',rate=48000)
  for frame in inp.decode(stream):
   for sample in cv.resample(frame):
    stamp=round(sample.pts*sample.time_base*48000) if sample.pts is not None else cursor
    if stamp is None:raise ValueError('Missing initial timestamp')
    if cursor is None:cursor=stamp
    delta=stamp-cursor
    if abs(delta)>192:
     resets+=1
     for start,end,idx,buf in pending:info['skips'].append([start,idx,'timestamp discontinuity'])
     pending.clear();cursor=stamp
    else:worst=max(worst,abs(delta))
    stop=cursor+sample.samples
    while j<len(tasks) and tasks[j][0]*48<stop:
     pending.append((*tasks[j],bytearray()));j+=1
    if pending:
     pcm=bytes(sample.planes[0]);leftover=[]
     for start,end,idx,buf in pending:
      lo=max(cursor,start*48);hi=min(stop,end*48)
      if hi>lo:buf.extend(pcm[4*(lo-cursor):4*(hi-cursor)])
      if stop<end*48:leftover.append((start,end,idx,buf))
      elif len(buf)==(end-start)*48*4:
       yield start,end,idx,np.frombuffer(buf,dtype='<i2').reshape(-1,2)
      else:info['skips'].append([start,idx,'incomplete'])
     pending=leftover
    cursor=stop
   if j>=len(tasks) and not pending:break
  for start,end,idx,buf in pending:info['skips'].append([start,idx,'EOF'])
  for start,end,idx in tasks[j:]:info['skips'].append([start,idx,'EOF'])
 info.update(max_drift=worst,resyncs=resets)


EP={'S01E19': [(95880, 100640, 'C00'), (111490, 114660, 'C10'), (179120, 182660, 'C04'), (214080, 217330, 'C07'), (280630, 285090, 'C02'), (302730, 306640, 'B001'), (306730, 311010, 'B002'), (315950, 317850, 'B003'), (318040, 319950, 'B004'), (320150, 321600, 'B005'), (346680, 349160, 'B006'), (351830, 353180, 'B007'), (353190, 359850, 'B008'), (363630, 367110, 'B009'), (367120, 371720, 'B010'), (407230, 410450, 'C08'), (432140, 435300, 'C11'), (445430, 448640, 'C09'), (528270, 534900, 'B011'), (542490, 544510, 'B012'), (544520, 548800, 'B013'), (548810, 551760, 'B014'), (551770, 554420, 'B015'), (555930, 558650, 'B016'), (571760, 577650, 'B017'), (653340, 656640, 'C06'), (670520, 674180, 'C03'), (794400, 797840, 'C05'), (831690, 835230, 'B018'), (835250, 838540, 'B019'), (838550, 840840, 'B020'), (841040, 845480, 'B021'), (908240, 910500, 'B022'), (914890, 917430, 'B023'), (942300, 946700, 'B024'), (946850, 951050, 'B025'), (966310, 968500, 'B026'), (982460, 987180, 'C01'), (1106790, 1109830, 'B027'), (1156830, 1158510, 'B028'), (1196000, 1200480, 'B029'), (1202535, 1205650, 'B030'), (1205660, 1207100, 'B031'), (1207120, 1211830, 'B032'), (1212320, 1214260, 'B033')], 'S02E04': [(128828, 132687, 'C08'), (156524, 160416, 'C07'), (168859, 173010, 'C05'), (270709, 275077, 'C03'), (350145, 355515, 'B034'), (359201, 362221, 'B035'), (366367, 369397, 'B036'), (369447, 374817, 'B037'), (375607, 379397, 'B038'), (385793, 389493, 'B039'), (389503, 393273, 'B040'), (397331, 404821, 'B041'), (536444, 540270, 'C11'), (584860, 588310, 'B042'), (590003, 593203, 'B043'), (601408, 604658, 'B044'), (606863, 610633, 'B045'), (614231, 618861, 'B046'), (619021, 624881, 'B047'), (624891, 627781, 'B048'), (655776, 658536, 'B049'), (667426, 671279, 'C09'), (682298, 686194, 'C06'), (754606, 759419, 'C02'), (819825, 825325, 'C00'), (868822, 873108, 'C04'), (1094208, 1098050, 'C10'), (1107386, 1112429, 'C01'), (1135814, 1141514, 'B050')], 'S02E15': [(44140, 49510, 'B051'), (52050, 55550, 'B052'), (55560, 58700, 'B053'), (58710, 62500, 'B054'), (65660, 68200, 'B055'), (74940, 81110, 'B056'), (134490, 137960, 'C08'), (296410, 300120, 'C04'), (323870, 327340, 'C09'), (339020, 342440, 'C11'), (397460, 402320, 'C00'), (420800, 424790, 'C02'), (436070, 439530, 'C10'), (459650, 464270, 'C01'), (511580, 515110, 'C06'), (599710, 603370, 'C05'), (663180, 666680, 'C07'), (819220, 823050, 'C03'), (944330, 946710, 'B057'), (1071230, 1072790, 'B058'), (1079020, 1083780, 'B059'), (1083790, 1089150, 'B060'), (1133830, 1141580, 'B061'), (1145860, 1153170, 'B062'), (1258120, 1261560, 'B063')], 'S02E17': [(123752, 127591, 'C05'), (178240, 182050, 'C06'), (216790, 220450, 'C08'), (252737, 256773, 'C00'), (346110, 349662, 'C11'), (391200, 395040, 'C03'), (427120, 431030, 'C02'), (643137, 646764, 'C09'), (684266, 688204, 'C01'), (1035902, 1039742, 'C04'), (1095626, 1099377, 'C07'), (1143080, 1146700, 'C10'), (1199102, 1205492, 'B064'), (1205502, 1212042, 'B065')], 'S02E18': [(3541, 5821, 'B066'), (7861, 11761, 'B067'), (33880, 39140, 'B068'), (39150, 45230, 'B069'), (45248, 49728, 'B070'), (52430, 57100, 'B071'), (59840, 61790, 'B072'), (98590, 103540, 'B073'), (114708, 119978, 'B074'), (122400, 125730, 'B075'), (130160, 137010, 'B076'), (196010, 199880, 'C04'), (245386, 248870, 'C09'), (260248, 264070, 'C06'), (346400, 350231, 'C05'), (361536, 365956, 'B077'), (383781, 387971, 'B078'), (389960, 395540, 'B079'), (396690, 400220, 'B080'), (400230, 407200, 'B081'), (411830, 415670, 'B082'), (432448, 436898, 'B083'), (436908, 443678, 'B084'), (448940, 453700, 'B085'), (463288, 468968, 'B086'), (473475, 478665, 'B087'), (480407, 486227, 'B088'), (575342, 578622, 'C11'), (625715, 628871, 'Toby1'), (670220, 674551, 'Toby2'), (720515, 724008, 'C08'), (802387, 806077, 'B089'), (830705, 835255, 'B090'), (853013, 856960, 'C02'), (872860, 876764, 'C03'), (887555, 891573, 'C01'), (899610, 903893, 'C00'), (952026, 955697, 'C07'), (1132257, 1135626, 'C10')], 'S02E19': [(29155, 33735, 'B091'), (35685, 37625, 'B092'), (37660, 46830, 'B093'), (52077, 55387, 'B094'), (61762, 66552, 'B095'), (66674, 73184, 'B096'), (87094, 91104, 'B097'), (147173, 151120, 'C07'), (230426, 234062, 'C11'), (249640, 253590, 'C06'), (365688, 369342, 'C10'), (393537, 397235, 'C09'), (507928, 512542, 'C02'), (531060, 535570, 'B098'), (535784, 541104, 'B099'), (541684, 545744, 'B100'), (554246, 561126, 'B101'), (561136, 566446, 'B102'), (705911, 710320, 'C03'), (757582, 763082, 'C00'), (837660, 841660, 'C05'), (861320, 865990, 'C01'), (945466, 949340, 'C08'), (1106560, 1110780, 'C04')], 'S02E20': [(100040, 104020, 'C04'), (128680, 133330, 'C01'), (148530, 152060, 'C11'), (189780, 193660, 'C06'), (227520, 231460, 'C05'), (278470, 281370, 'Mc1'), (281440, 283070, 'Mc2'), (284200, 290680, 'Mc3'), (290880, 296180, 'Mc4'), (321820, 327590, 'B103'), (328250, 330990, 'B104'), (338040, 344780, 'B105'), (344790, 350380, 'B106'), (352650, 354610, 'B107'), (354620, 359530, 'B108'), (359540, 362920, 'B109'), (362980, 371270, 'B110'), (383610, 389520, 'B111'), (390760, 393180, 'B112'), (397920, 401300, 'B113'), (401720, 408340, 'B114'), (408350, 415340, 'B115'), (417560, 425550, 'B116'), (440130, 445960, 'B117'), (463660, 467460, 'C07'), (540610, 544870, 'C02'), (577100, 581840, 'C00'), (621150, 625960, 'Mc5'), (650040, 653710, 'C08'), (669920, 672840, 'B118'), (680060, 682690, 'B119'), (698620, 702790, 'B120'), (702820, 705130, 'B121'), (810260, 813900, 'B122'), (815790, 820780, 'B123'), (824620, 827380, 'B124'), (830830, 833250, 'B125'), (844010, 847770, 'B126'), (856610, 860430, 'B127'), (1005060, 1009230, 'C03'), (1041060, 1044610, 'C10'), (1066270, 1069920, 'C09'), (1231850, 1240220, 'B128')], 'S02E21': [(35020, 38970, 'B129'), (38980, 47280, 'B130'), (64900, 67100, 'B131'), (74450, 78730, 'B132'), (83620, 86550, 'B133'), (88420, 95070, 'B134'), (98520, 103020, 'B135'), (104180, 106810, 'B136'), (140780, 148030, 'B137'), (148370, 149780, 'B138'), (160400, 164750, 'B139'), (168410, 170970, 'B140'), (185700, 189580, 'C06'), (279670, 282380, 'B141'), (297910, 299180, 'B142'), (306170, 310090, 'B143'), (321710, 324510, 'B144'), (340570, 344000, 'B145'), (344010, 349050, 'B146'), (371140, 373250, 'B147'), (382860, 387790, 'B148'), (393230, 394800, 'B149'), (402830, 412200, 'B150'), (511420, 515560, 'C04'), (639020, 642790, 'C08'), (706910, 710490, 'C10'), (747800, 751720, 'TV_Mc'), (776820, 780660, 'C07'), (791290, 795920, 'C00'), (840120, 843760, 'C09'), (878020, 881560, 'C11'), (895770, 900090, 'C01'), (964110, 968310, 'C03'), (1068710, 1072950, 'C02'), (1170100, 1174140, 'C05')]}
def pitch(x):
 # 30 ms window, 4 ms frame step, spectral comb and continuity
 a=s.resample_poly(x.astype('f'),1,4)
 frames=np.lib.stride_tricks.sliding_window_view(np.pad(a,180),360)[::48]
 m=abs(rfft(frames*np.hanning(360).astype('f'),2048))[:,:802]
 power=(m[:,:530]**2).sum(1)
 b=m**.75
 b/=nd.gaussian_filter1d(b,22,axis=1)+.04*b.max(axis=1,keepdims=True)+1e-8
 hz=np.arange(100,626,2,dtype='f')
 h=np.arange(.5,8.1,.5)
 p=hz[:,None]*h[None,:]
 w=((2*(h%1==0)-1)*np.exp(-p/3350)).astype('f')
 idx=np.minimum(np.rint(p*2048/12000).astype(int),800)
 sc=np.zeros((len(frames),len(hz)),dtype='f')
 for i in range(len(h)):sc+=b[:,idx[:,i]]*w[:,i]
 sc/=np.maximum((w**2).sum(1)**.5,.1)
 sc=nd.gaussian_filter1d(sc,1,axis=0)
 # track continuous F0 with a bounded cost to reset
 tr=np.minimum(4,np.abs(np.log2(hz[:,None]/hz[None,:]))*29)
 v=np.zeros(len(hz),dtype='f');back=[]
 for a in sc:
  cur=v[:,None]-tr
  ix=cur.argmax(0);back.append(ix)
  v=cur.max(0)+a
 j=v.argmax();path=[]
 for ix in back[::-1]:path.append(j);j=ix[j]
 path=np.array(path[::-1]);f0=hz[path];q=sc[np.arange(len(path)),path]
 confidence=np.clip((q-1.03)/1.21,0,1)*np.clip((10*np.log10((power+1e-9)/(power.max()+1e-9))+39)/16,0,1)
 return nd.gaussian_filter1d(f0,1),nd.gaussian_filter1d(confidence,1.3)
def acf(x):
 a=s.resample_poly(x,1,4)
 a=s.sosfilt(s.butter(4,[105,3900],fs=12000,btype='bandpass',output='sos'),a)
 v=np.lib.stride_tricks.sliding_window_view(np.pad(a,240),480)[::48].copy()
 v-=v.mean(1,keepdims=True)
 h=np.hanning(480)
 c=irfft(abs(rfft(v*h,1024))**2)[:,:155]
 c/=np.maximum(c[:,:1],1e-12)
 w=irfft(abs(rfft(h,1024))**2)
 c*=w[0]/w[:155]
 pk=(c==nd.maximum_filter1d(c,5,axis=1))&(np.arange(155)>=19)&(np.arange(155)<=149)
 ss=np.where(pk,c,-2)
 ix=np.argmax(ss-np.arange(155)*.00115,1);t=np.arange(len(v))
 ca,cb,cc=c[t,ix-1],c[t,ix],c[t,ix+1]
 delta=np.clip(.5*(ca-cc)/(ca-2*cb+cc+1e-20),-.5,.5)
 return 12000/np.maximum(ix+delta,1),ss[t,ix],c
def track(x):
 f,q=pitch(x)
 a,p,c=acf(x);n=min(len(a),len(f));f,q,a,p=[b[:n]for b in (f,q,a,p)]
 ok=(q>.42)&(p>.39)&(abs(np.log2(f/a))<.055)&(abs(np.gradient(f))<13)
 half=c[np.arange(n),np.minimum(154,np.round(24000/f).astype(int))]-p
 return f,q,a,p,ok,half
def lpc(x,ok):
 y=s.resample_poly(x,1,4)
 z=s.lfilter([1,-.97],[1],y)
 v=np.lib.stride_tricks.sliding_window_view(np.pad(z,210),420)[::48][:len(ok)][ok]
 c=irfft(abs(rfft(v*np.hamming(420),1024))**2)[:,:15]
 c/=np.maximum(c[:,:1],1e-16);c[:,0]+=1e-4
 out=[]
 for n in (12,14):
  r=np.arange(n)
  co=np.linalg.solve(c[:,abs(r[:,None]-r[None,:])],-c[:,1:n+1,None])[:,:,0]
  rs=[]
  for a in co:
   poles=np.roots(np.r_[1,a])
   freq=np.angle(poles)*6000/np.pi
   bw=-np.log(abs(poles))*12000/np.pi
   valid=np.sort(freq[(freq>170)&(freq<5550)&(bw<700)])
   rs.append(np.r_[valid,[np.nan]*4][:4])
  out.append(np.asarray(rs).reshape(-1,4))
 return np.stack(out)
def poly(x):
 def filt(x,l,h):return s.sosfiltfilt(s.butter(6,[l,h],fs=48000,btype='bandpass',output='sos'),x)
 def measure(y):
  lo=filt(y,150,3100)
  hi=filt(y,3700,8150)
  def score(x):
   v=filt(x,3700,8150)
   den=np.linalg.norm(v)*np.linalg.norm(hi)
   return np.dot(v,hi)/den if den>1e-18 else np.nan
  return [score(lo*lo),score(lo**3)]
 y=x/np.std(x)
 return np.array([*measure(y),*measure(np.tanh(.55*y)),np.max(abs(x)),np.mean(np.abs(x)>=.9999),20*np.log10(abs(y).max())])
rate=24000
def power(x):
 y=s.sosfiltfilt(s.butter(4,[100,9800],fs=rate,btype='bandpass',output='sos'),x.astype(float))
 q=y*y; u=nd.uniform_filter1d(q,1200,mode='nearest')
 return q/(u+.022*u.max()+1e-20)
def lattice(x):
 a=np.lib.stride_tricks.sliding_window_view(x.astype('f'),1536)[::144]
 p=abs(rfft(a*np.hanning(1536).astype('f'),4096))
 z=700*2**(np.arange(1450)*3/1200)*4096/24000
 j=z.astype(int);d=(z-j).astype('f')
 peak=p.max()
 if not np.isfinite(peak) or peak<=0:return None
 M=np.log(np.maximum(p[:,j]*(1-d)+p[:,j+1]*d+.002*peak,1e-30))
 M-=nd.gaussian_filter1d(M,10,axis=1)
 M-=M.mean(0)
 b=rfft(M,1800)
 r=np.stack([irfft(np.sum(b[k:]*b[:len(b)-k].conj(),axis=0),1800)[np.arange(-148,149)] for k in range(11)])
 if not np.isfinite(r).all() or r[0,148]<=1e-12:return None
 return r/r[0,148]
def measures(pcm,full):
 x=pcm.mean(1)/32768.
 if len(x)<5000:return {'excluded':'too_short'}
 if not np.any(x):
  return {'excluded':'silent_pcm' if not np.any(pcm) else 'silent_mid'}
 y=s.resample_poly(x,1,2)
 e=power(y)
 j=np.arange(len(e))
 w=e*np.minimum(1,np.minimum(j,j[::-1])/480)
 N=int(np.ceil(len(w)/rate))
 mag=abs(rfft(w,rate*N)[925*N:1076*N:N])
 den=np.median(mag[np.abs(np.arange(151)-75)>=15])
 a=lattice(y)
 if a is None:return {"excluded":"no_spectral_variation"}
 def diff(h,w=10):
  return a[:,148+h]-.5*(a[:,148+h-w]+a[:,148+h+w])
 m={'dbfs':10*np.log10(1e-14+np.mean(x*x)),'AM1000':mag[75]/den if den>1e-12 else None,
    'P99':diff(33)[0],'P300':diff(100)[0],'D39':a[3,161]-a[3,135],
    'low_after_high300':diff(-100)[3]-diff(100)[3],
    'r0':a[0,148:],'direction':a[:,148:]-a[:,148::-1]}
 if full and x.std()>1e-7:
  f,q,u,p,ok,h=track(x)
  m['reliable_frames']=int(ok.sum())
  m['fraction']=ok.mean()
  m['acf_frames']=int((p>.55).sum())
  if (p>.55).sum()>=25:m['acf_hz']=np.median(u[p>.55])
  if ok.sum()>=25:
   m['f0_hz']=np.percentile(f[ok],[10,50,90])
   candidates=lpc(x,ok)
   m['lpc_medians']=[[np.median(col[np.isfinite(col)]) if np.isfinite(col).any() else None for col in b.T]for b in candidates]
  m['poly_and_peaks']=poly(x)
  m['track_4ms']=np.column_stack([f,q,u,p,ok.astype(int)])
 return m

def clean(obj):
 if isinstance(obj,dict):return {k:clean(v) for k,v in obj.items()}
 if isinstance(obj,(list,tuple,np.ndarray)):return [clean(v) for v in obj]
 if isinstance(obj,(float,np.floating)):return round(float(obj),6) if np.isfinite(obj) else None
 if isinstance(obj,np.integer):return int(obj)
 return obj

def group(label):
 if label.startswith("B"):
  i=int(label[1:])
  return 'A1' if i<=33 else 'A2' if 51<=i<=65 else 'B'
 if label.startswith('C'):return 'other_windows'
 return label.rstrip('0123456789')

def number(m,key):
 v=m.get(key)
 if key=='f0_hz':
  v=v[1] if isinstance(v,(list,tuple)) and len(v)==3 else None
 return float(v) if isinstance(v,(float,int,np.integer,np.floating)) and math.isfinite(v) else None

def summary(data):
 out={}
 for g in sorted(set(a['group']for a in data)):
  rows=[a for a in data if a['group']==g]
  valid=[a['metrics'] for a in rows if 'metrics' in a and not a['metrics'].get('excluded')]
  r=out[g]={'n':len(valid),'windows':len(rows)}
  for key in ['AM1000','P99','P300','D39','low_after_high300','acf_hz','f0_hz']:
   vals=[number(b,key) for b in valid]
   vals=[v for v in vals if v is not None]
   if vals:r[key]=[len(vals),float(np.median(vals))]
 return out

def pairs(episodes):
 out={}
 for ep in EP:
  ru,en=[{a['id']:a.get('metrics',{}) for a in episodes[ep+'_'+l]['items']} for l in ('rus','eng')]
  for i in sorted(ru.keys()&en.keys()):
   g=group(i)
   x,y=ru[i],en[i]
   if x.get('excluded') or y.get('excluded'):continue
   for k in ('P99','P300','D39','low_after_high300'):
    u,v=number(x,k),number(y,k)
    if u is not None and v is not None:out.setdefault(g,{}).setdefault(k,[]).append(u-v)
 for g,stats in out.items():
  for k,vals in list(stats.items()):
   stats[k]=dict(n=len(vals),ru_gt_en=sum(v>0 for v in vals),en_gt_ru=sum(v<0 for v in vals),median_ru_minus_en=float(np.median(vals)))
 return out

def encode(obj):
 return json.dumps(obj,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode('utf8')

def capture(ep,lang,tasks,path,info,clips):
 for start,end,idx,pcm in segments(path,tasks,info,lang):
  g=group(idx)
  item=dict(id=idx,group=g,start=start,end=end)
  info['items'].append(item)
  if lang=='rus' and (g in ['Toby','Mc','TV_Mc'] or idx=='B006'):
   buf=io.BytesIO()
   with wave.open(buf,'wb') as wav:
    wav.setnchannels(2);wav.setsampwidth(2);wav.setframerate(48000);wav.writeframes(pcm.tobytes())
   item['wav']=ep+'_'+idx+'.wav'
   clips[item['wav']]=buf.getvalue()
  try:
   item['metrics']=clean(measures(pcm,lang=='rus' and g!='other_windows'))
   reason=item['metrics'].get('excluded')
   if reason:log('  EXCLUDED',ep,lang,idx,reason)
  except Exception as exc:
   item['error']=str(exc);log('  Error',idx,exc)
  if len(info['items'])%10==0:log(' ',len(info['items']),'/',len(tasks))

def checkpoint(cache,ep,lang,tasks,info,clips):
 path=select(ep)
 st=path.stat()
 ident=[str(path.resolve()),st.st_size,st.st_mtime_ns,ep,lang,tasks,hashlib.sha256(Path(__file__).read_bytes()).hexdigest()]
 key=hashlib.sha256(encode(ident)).hexdigest()
 file=cache/(ep+'_'+lang+'_'+key[:20]+'.zip')
 if file.is_file():
  try:
   with zipfile.ZipFile(file) as z:
    obj=json.loads(z.read('track.json'))
    rows=obj['data']['items']
    if obj['key']!=key or sorted((a['start'],a['end'],a['id']) for a in rows)!=sorted(tasks):raise ValueError('checkpoint mismatch')
    saved={a['wav']:z.read(a['wav']) for a in rows if 'wav' in a}
   info.update(obj['data']);clips.update(saved)
   log('  REUSED',file.name)
   return
  except Exception as exc:log('  Checkpoint unreadable, recomputing:',exc)
 capture(ep,lang,tasks,path,info,clips)
 if info['skips'] or len(info['items'])!=len(tasks) or any('error' in i for i in info['items']):return
 if path.stat().st_mtime_ns!=st.st_mtime_ns:raise ValueError('Input changed while reading')
 with tempfile.NamedTemporaryFile(dir=cache,delete=False,suffix='.tmp') as tmp:
  temp=Path(tmp.name)
 try:
  with zipfile.ZipFile(temp,'w',zipfile.ZIP_DEFLATED,compresslevel=2) as z:
   z.writestr('track.json',encode(dict(key=key,data=info)))
   for name,value in clips.items():z.writestr(name,value)
  os.replace(temp,file)
 finally:temp.unlink(missing_ok=True)

def main():
 if sys.version_info[:2]!=(3,13) and not (ROOT/('mdx07-py%d%d'%sys.version_info[:2])).is_dir() and (ROOT/'mdx07-py313').is_dir() and Path(r'C:\Python313\python.exe').is_file():
  sys.exit(subprocess.call([r'C:\Python313\python.exe','-X','utf8','-I','-B','-u',str(Path(__file__).resolve())]))
 deps()
 report=dict(version=33,units='48 kHz stereo. Times in ms. Spectrum 3 cents per bin, lag 6 ms per row. Summary values [count, median]. F0 [p10,p50,p90]. Track [hz,q,acf_hz,p,ok]. LPC orders 12,14. Poly [quadratic,cubic,quadratic_tanh,cubic_tanh,peak,clip_fraction,crest_db]. C labels are other subtitle windows, unverified. B### labels are Bill IDs. TV_Mc kept separate.',episodes={},summary={})
 base=ROOT if ROOT.is_dir() else FILES
 cache=base/'Roles33-cache'
 cache.mkdir(exist_ok=True)
 dest=Path(tempfile.mkdtemp(prefix='Roles33-',dir=base))
 name='Bill-'+dest.name+'.zip'
 log('OUTPUT',dest)
 log('CACHE',cache)
 expected=2*sum(map(len,EP.values()))
 episodes=report['episodes']
 audio={}
 for ix,(ep,tasks) in enumerate(EP.items(),1):
  for lang in ['rus','eng']:
   info=episodes[ep+'_'+lang]={'items':[],'skips':[]}
   clips={}
   log(f'[{ix}/{len(EP)}] {ep} {lang} | {len(tasks)} windows')
   try:
    checkpoint(cache,ep,lang,tasks,info,clips)
    log('  Finished | skipped',len(info['skips']),'resyncs',info['resyncs'])
   except Exception as exc:
    info['error']=str(exc);traceback.print_exc()
   audio.update(clips)
 rows=[i for v in episodes.values() for i in v['items']]
 excluded=[(k,i['id'],i['metrics']['excluded']) for k,v in episodes.items() for i in v['items'] if i.get('metrics',{}).get('excluded')]
 measured=sum('metrics' in i for i in rows)
 report['counts']=dict(expected=expected,processed=measured,valid=measured-len(excluded),excluded=excluded)
 # Keep the raw report available even if a future summary regresses.
 (dest/'measurements.json').write_bytes(encode(report))
 for lang in ['rus','eng']:
  try:
   data=[item for ep,info in episodes.items() if ep.endswith(lang) for item in info['items']]
   report['summary'][lang]=summary(data)
   for g,r in report['summary'][lang].items():
    log(lang,g,'valid',r['n'],'/',r['windows'],'F0',r.get('f0_hz','-'),'P300',r.get('P300','-'))
  except Exception as exc:
   report.setdefault('summary_errors',{})[lang]=str(exc);traceback.print_exc()
 try:
  report['paired']=pairs(episodes)
  for g,r in report['paired'].items():log('PAIRS',g,'P300',r.get('P300','-'))
 except Exception as exc:
  report.setdefault('summary_errors',{})['paired']=str(exc);traceback.print_exc()
 try:payload=encode(report)
 except Exception:
  traceback.print_exc();payload=(dest/'measurements.json').read_bytes();report['summary_errors']={'encoding':True}
 with zipfile.ZipFile(dest/name,'x',zipfile.ZIP_DEFLATED,compresslevel=3) as z:
  z.writestr('stats.json',payload)
  for n,b in audio.items():z.writestr(n,b)
 with zipfile.ZipFile(dest/name) as z:
  if z.testzip() is not None or z.read('stats.json')!=payload:raise IOError('Archive verification failed')
 log('PROCESSED',measured,'/',expected,'| VALID',measured-len(excluded),'| EXCLUDED',len(excluded))
 for entry in excluded:log(' ',*entry)
 ok=measured==expected and not report.get('summary_errors') and not any('error' in v for v in episodes.values())
 log('DONE' if ok else 'PARTIAL',dest/name)
 if measured:
  try:
   with (dest/name).open('rb') as src,(FILES/name).open('xb') as f:shutil.copyfileobj(src,f)
   log('COPY',FILES/name)
  except OSError as exc:log('Copy skipped',exc)
if __name__=='__main__':main()
