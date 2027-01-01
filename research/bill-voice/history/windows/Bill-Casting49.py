"""Bill 49 | Qwen A | локальные дубли без обработки.
Запуск в окружении Train41. Сети, переобучения, установки пакетов нет.
Ранжирование предварительное. Слова и качество звучания проверяются отдельно.
"""
import zipfile
import argparse, sys, os, subprocess, shutil, tempfile, hashlib, importlib.util, json
from pathlib import Path

DS = Path("M:/AI/BillDataset")
ROOT = DS / "Train41"
R = ROOT / "abc70dc5"
E = ROOT / "env-cu124/Scripts/python.exe"
S = R / "source"


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda: f.read(4 << 20), b""):
            h.update(b)
    return h.hexdigest()


def load_engine():
    for fn, expected in [
        (
            "engine.py",
            "af76e22582e6dc095eec0aef1dc4eb24e0ffb787ffa7898d1fb43826e1c3305b",
        ),
        (
            "models.json",
            "12cd639298e68ebcff3053d4db92744a5d4cd0c027e0be044cae6942e2faa3b9",
        ),
        ("b/8.wav", "4ec01c504b4d72bdc0a7a2bc8d16854d66f5664c7ec3ac9bfb04f739ab57258e"),
    ]:
        if digest(S / fn) != expected:
            raise RuntimeError("Unexpected source " + fn)
    ck = R / "results/qwen/A/best.safetensors"
    if digest(ck) != "6330d069ef91e73d8a2e973351ee6bbfd92284c7dec1bdd971187b4e9ae7f71b":
        raise RuntimeError("Need adapter from experiment 42")
    spec = importlib.util.spec_from_file_location("engine", S / "engine.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    meta = json.loads((S / "models.json").read_text("utf8"))["qwen"]
    for p in (
        DS / "Qwen15" / meta["revision"],
        DS.parent / "CapriCore-Bill" / meta["directory"],
        ROOT / "weights/qwen" / meta["revision"],
    ):
        if p.is_dir() and all(
            (p / f["file"]).exists() and digest(p / f["file"]) == f["sha256"]
            for f in meta["files"]
        ):
            break
    else:
        raise RuntimeError("Qwen 1.7B RU weights not found")
    m.torch.set_num_threads(2)
    m.seed(41001)
    v = m.Qwen(p, S / "b/8.wav", "cuda:0")
    v.restore(m.load_file(str(ck)))
    return m, v

# Approximate duration and prominent harmonic tracks measured on reference 130.
# Mixture with backing sounds and layered voices, not clean actor pitch.
GUIDES = {
    'first': (2.44, [372,352,400,416]),
    'middle': (2.43, [328,342,428,386]),
    'end': (2.78, [374,392,400,416]),
    'whole': (7.68, [372,352,400,416,328,342,428,386,374,392,400,416])
}
PREVIOUS='02ad2869fb6e4d82673cd0efb4d4a31c9f12401bcb60b7b5ab7b0e7a3b31acbd'
A='Круг работает, только если взяться за руки!'
B='И при этом здесь все, кто для меня опасен'
C='Так что я всех разом и уничтожу!'
ORIGINAL=A+' '+B+', '+C.lower()

def plan():
    yield 'whole',42029,ORIGINAL
    for seed in [42029,42053,42017]:
        yield 'whole',seed,A+' '+B+', так что я всех разом и... уничтожу!'
        yield 'first',seed,A
        yield 'middle',seed,B+'!'
        yield 'end',seed,C
        yield 'end',seed,'Так что я всех разом и... уничтожу!'
    for seed in [42029,42053]:
        yield 'middle',seed,B.replace('все,','ВСЕ,')+'!'
        yield 'end',seed,'Так что я всех разом и — УНИЧТОЖУ!'

def analyze(x,group):
    # 40 ms frames, 5 ms hop, 5 Hz FFT grid. Keep strong harmonic frames.
    a=np.lib.stride_tricks.sliding_window_view(x,960)[::120]
    z=abs(rfft(a.astype('float32')*np.hanning(960).astype('float32'),4800))
    hz=np.arange(180,541,2)
    w=np.log1p(z/(np.percentile(z[:,:800],99)*.008+1e-10))
    m=w-nd.gaussian_filter1d(w,17,axis=1)
    scores=np.zeros((len(a),len(hz)))
    for k in range(1,11):
        j=np.rint(hz*k/5).astype(int)
        scores+=m[:,j]*(j<=900)/k**.4
    scores=nd.gaussian_filter1d(scores,1,axis=0)
    pitch=hz[scores.argmax(1)]
    energy=10*np.log10(1e-12+(z[:,45:910]**2).sum(1))
    e=energy-np.percentile(energy,95)
    active=e>-27
    i,j=np.flatnonzero(active)[[0,-1]]
    times=(np.arange(len(e))-i)/max(1,j-i)
    duration=(j-i)*.005+.04
    voiced=(scores.max(1)>3.1)&(e>-19)
    if voiced.sum()<10:
        raise ValueError('Not enough voiced frames')
    span,guide=GUIDES[group]
    bins=np.clip((times*len(guide)).astype(int),0,len(guide)-1)
    observed=[]
    loss=[]
    for n,goal in enumerate(guide):
        p=pitch[(bins==n)&voiced]
        if len(p)<5:
            observed.append(None)
            loss.append(9.)
        else:
            observed.append(int(np.median(p)))
            loss.append(abs(12*np.log2(np.median(p)/goal)))
    # Penalize a fading finish and missing voiced end, not just mean pitch.
    tail=voiced&(times>.80)
    change=float(np.percentile(e[tail],85)-np.percentile(e[voiced],85)) if tail.sum()>=5 else -20.
    gaps=nd.find_objects(nd.label(~active[i:j+1])[0])
    pauses=[(s[0].start*.005,(s[0].stop-s[0].start)*.005) for s in gaps
            if s[0].stop-s[0].start>=25]
    expected=0.73 if group=='end' else .89
    pause_cost=0.
    if group in ('end','whole'):
        pause_cost=min([1.]+[abs(t/duration-expected)*7+abs(dt-.17)*3 for t,dt in pauses])
    cost=(np.mean(loss)+6*abs(np.log(duration/span))+
          (.55 if group in ('end','whole') else .15)*max(0.,-change-.6)+
          1.5*pause_cost+4*max(0.,.33-voiced.mean())+6*(abs(x).max()>=1))
    return dict(cost=round(float(cost),3),active_seconds=round(float(duration),3),
                hz=observed,tail_db=round(change,2),voiced_share=round(float(voiced.mean()),3),
                pauses_s=pauses,peak=round(float(abs(x).max()),5))

def run(out,engine,copy=True):
    module,voice=engine
    out.mkdir(parents=True,exist_ok=True)
    d=Path(tempfile.mkdtemp(prefix='Bill49-',dir=out))
    print('OUTPUT',d,flush=True)
    items=list(plan())
    rows=[]
    report=dict(model='Qwen A / Train41 abc70dc5',reference=130,
                guides=GUIDES,rows=rows,planned=len(items),
                note='Lower cost is better within group only. No ASR or verification of emotion.')
    manifest=d/'run.json'
    for number,(group,seed,txt) in enumerate(items,1):
        key=f'{number:02d}-{group}-{seed}'
        print(f'[{number}/{len(items)}]',key,flush=True)
        row=dict(key=key,group=group,seed=seed,text=txt)
        rows.append(row)
        try:
            module.seed(seed)
            raw,sr=voice.synth(txt)
            x=np.asarray(raw,dtype='float32').squeeze()
            if sr!=24000 or x.ndim!=1 or not 4800<=len(x)<=24*24000 or not np.isfinite(x).all() or abs(x).max()<1e-6:
                raise ValueError('Expected non-silent mono at 24 kHz, 0.2-24 s')
            sf.write(d/(key+'.wav'),x,24000,subtype='FLOAT')
            row['wav']=key+'.wav'
            row['seconds']=len(x)/24000
            row['pcm_sha256']=hashlib.sha256(x.astype('<f4').tobytes()).hexdigest()
            if number==1:
                report['control_matches_46']=row['pcm_sha256']==PREVIOUS
                print('Control matches prior PCM:',report['control_matches_46'])
            row.update(analyze(x,group))
        except Exception as exc:
            row['error']=type(exc).__name__+': '+str(exc)[:500]
            print('WARNING',key,row['error'],flush=True)
        manifest.write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8')
        if number>=2 and not any('wav' in r for r in rows):
            raise RuntimeError('No valid audio. See preceding warnings.')
    report['ranking']={}
    for group in GUIDES:
        ranking=sorted([r for r in rows if r['group']==group and 'cost' in r],key=lambda r:r['cost'])
        report['ranking'][group]=[r['key'] for r in ranking]
    manifest.write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8')
    path=d/(d.name+'.zip')
    with zipfile.ZipFile(path,'x',zipfile.ZIP_DEFLATED,compresslevel=3) as z:
        z.write(manifest,manifest.name)
        for row in rows:
            if 'wav' in row:
                z.write(d/row['wav'],row['wav'])
    with zipfile.ZipFile(path) as z:
        if z.testzip() is not None:
            raise RuntimeError('ZIP failed integrity check')
    print('WAV',sum('wav' in r for r in rows),'/',len(items),flush=True)
    print('DONE',path,flush=True)
    if copy:
        target=Path(__file__).resolve().parent/path.name
        try:
            with target.open('xb') as f, path.open('rb') as src:
                shutil.copyfileobj(src,f)
            print('COPY',target,flush=True)
        except OSError as exc:
            print('Use original ZIP above.',exc)
    return path

def main():
    global np,sf,nd,rfft
    if os.name=='nt' and Path(sys.executable).resolve()!=E.resolve() and E.exists():
        return subprocess.call([str(E),'-I','-B','-X','utf8','-u',str(Path(__file__).resolve()),*sys.argv[1:]])
    os.environ.update(HF_HUB_OFFLINE='1',HF_HUB_DISABLE_TELEMETRY='1',TOKENIZERS_PARALLELISM='false')
    import numpy as np, soundfile as sf
    from scipy import ndimage as nd
    from scipy.fft import rfft
    p=argparse.ArgumentParser(description='Local Qwen A dry takes, no uploads')
    p.add_argument('--out',type=Path,default=DS/'Casting49')
    p.add_argument('--self-test',action='store_true',help='check DSP only, no CUDA')
    a=p.parse_args()
    if a.self_test:
        t=np.arange(60000)/24000
        x=sum(np.sin(2*np.pi*t*340*k)/k for k in range(1,9))*.12
        z=analyze(x,'middle')
        assert abs(np.median(z['hz'])-340)<=4 and all(len(text)<=130 for _,_,text in plan())
        print('DSP OK',z)
        return 0
    print('Checking Qwen A / Train41...',flush=True)
    run(a.out,load_engine())
    return 0

if __name__=='__main__':
    sys.exit(main())
