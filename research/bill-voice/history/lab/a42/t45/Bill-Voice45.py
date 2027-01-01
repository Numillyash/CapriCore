"""Bill 45A. One short phrase through Qwen A or an existing mono WAV.
Windows defaults target the user's completed Bill-Train41 experiment.
FFmpeg with rubberband is needed for the effect. No installs or uploads."""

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


def render(txt, seed):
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
    m.seed(seed)
    y, sr = v.synth(txt)
    return np.asarray(y, dtype="float32").reshape(-1), sr


def main():
    global np, signal, nd, binpath
    p = argparse.ArgumentParser()
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--say", help="short Russian text")
    g.add_argument("--wav", type=Path, help="mono, 24000 Hz")
    p.add_argument("--seed", type=int, default=42029)
    p.add_argument("--ffmpeg", type=Path)
    p.add_argument("--out", type=Path, default=DS / "Voice45")
    p.add_argument("--strength", type=float, default=5.0, help="multiplier over FX43, 0 to 12")
    p.add_argument("--all", action="store_true", help="also export 1, 3, 5 and 8 from this take")
    p.add_argument("--mode",choices=("full","envelope","texture"), default="full")
    p.add_argument("--mixed", action="store_true",help="apply tone only to existing FX44 --wav input")
    p.add_argument("--match34", action="store_true", help="45B specific reconstruction for the included dry WAV only, uses the frozen pitch.wav intermediate")
    a = p.parse_args()
    if a.match34 and (a.mixed or a.wav is None or a.all or a.strength!=5 or a.mode!="full" or digest(a.wav)!="6c9770c064cf75b551bce1c329154264c8b1c7ab2079d30833e27fb5a410815c"):
        p.error("--match34 is only for the included qwen-A-34-42029.wav with default settings")
    if a.mixed and (a.wav is None or a.all or a.strength!=5):
        p.error("--mixed requires --wav without --all or --strength")
    if not 0 <= a.strength <= 12:
        p.error("--strength must be between 0 and 12")
    if os.name == "nt" and Path(sys.executable).resolve() != E.resolve() and E.exists():
        return subprocess.call(
            [
                str(E),
                "-I",
                "-B",
                "-X",
                "utf8",
                "-u",
                str(Path(__file__).resolve()),
                *sys.argv[1:],
            ],
            env={
                **os.environ,
                "HF_HUB_OFFLINE": "1",
                "TOKENIZERS_PARALLELISM": "false",
            },
        )
    os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
    import numpy as np, soundfile as sf
    from scipy import signal, ndimage as nd

    if a.wav is not None:
        x, sr = sf.read(a.wav, dtype="float64")
    else:
        if not a.say.strip() or len(a.say) > 130:
            p.error("Use one short phrase")
        x, sr = render(a.say, a.seed)
    if (
        sr != 24000
        or x.ndim != 1
        or len(x) < 4800
        or not np.isfinite(x).all()
        or abs(x).max() < 1.0e-6
    ):
        raise RuntimeError("Need non-silent mono 24 kHz")
    a.out.mkdir(parents=True, exist_ok=True)
    d = Path(tempfile.mkdtemp(prefix="Bill45-", dir=a.out))
    if a.mixed:
        dest=d / ("Bill45A-"+a.mode+".wav")
        z=process(x,a.mode)
        if not np.isfinite(z).all():raise ValueError("Invalid input level")
        sf.write(dest,z,24000,subtype="PCM_24")
        print("FX",dest)
        return 0
    sf.write(d / "dry.wav", x, 24000, subtype="FLOAT")
    print("DRY", d / "dry.wav", flush=True)
    if a.match34:
        cache=Path(__file__).parent / "wav" / "pitch.wav"
        if digest(cache)!="48422afc376543ed2f54f52104715955e288cd70907ca884d2e1a8d59fe91ca9":
            raise ValueError("Need the original pitch.wav intermediate file")
        raw, sr = sf.read(cache)
        y = detail(process(raw),4.7,1,x)
        y = np.floor(y * (2**23)) / (2**23)
        w = np.interp(np.arange(len(y))/S,[4.10,4.18,4.40,4.48],[0,1,1,0])
        dest=d/"Bill45B.wav"
        sf.write(dest,same(y,y+w*(process(raw,"texture")-y)),S,subtype="PCM_24")
        print("FX",dest)
        return 0
    binpath = str(a.ffmpeg) if a.ffmpeg else shutil.which("ffmpeg")
    if not binpath or "rubberband" not in subprocess.check_output(
        [binpath, "-hide_banner", "-filters"], text=True, errors="ignore"
    ):
        print(
            "Effect skipped. Use --ffmpeg PATH with the rubberband filter. Dry file kept."
        )
        return 2
    x = x.astype(float)
    lower = layer(x)
    if len(lower) != len(x) or not np.isfinite(lower).all():
        raise ValueError("Invalid lower voice")
    for mult in dict.fromkeys([a.strength] + ([1, 3, 5, 8] if a.all else [])):
        y = mix(x, lower, 0.095 * mult, 0)
        if not np.isfinite(y).all():
            raise ValueError("Nonfinite output")
        # Quantize like version 44 for a reproducible round trip.
        y = process(np.floor(y * (2**23)) / (2**23), a.mode)
        dest = d / f"Bill45A-x{mult:g}-{a.mode}.wav"
        sf.write(dest, y, 24000, subtype="PCM_24")
        print("FX", dest)
    (d / "settings.json").write_text(json.dumps({
        "mode": a.mode, "seed": a.seed if a.wav is None else None, "strength": a.strength,
        "say": a.say, "dry_sha256": digest(d / "dry.wav"), "all": a.all
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


def layer(x, offset=-3):
    sr = 24000
    r = 2 ** (offset / 12)
    padded = np.pad(x, (4800, 4800))
    out = subprocess.run(
        [
            binpath,
            "-hide_banner",
            "-loglevel",
            "error",
            "-threads",
            "1",
            "-f",
            "f32le",
            "-ac",
            "1",
            "-ar",
            str(sr),
            "-i",
            "pipe:0",
            "-af",
            "rubberband=pitch=%.10f:transients=mixed:formant=shifted:pitchq=quality"
            % r,
            "-ar",
            str(sr),
            "-f",
            "f32le",
            "pipe:1",
        ],
        input=padded.astype("<f4").tobytes(),
        stdout=subprocess.PIPE,
        check=True,
    )
    y = np.frombuffer(out.stdout, dtype="<f4").astype(float)

    def filt(v, lo, hi):
        return signal.sosfiltfilt(
            signal.butter(3, [lo, hi], fs=sr, btype="bandpass", output="sos"), v
        )

    def env(v):
        return np.sqrt(np.maximum(0, nd.uniform_filter1d(v**2, 480)))

    def centered(v):
        return np.diff(nd.gaussian_filter1d(env(v)[::24], 3))

    a, b = centered(padded), centered(y)
    cor = signal.correlate(b, a)
    lags = signal.correlation_lags(len(b), len(a))
    lag = lags[np.argmax(cor * (abs(lags) < 50))]
    pos = 4800 + int(lag) * 24
    y = filt(y[pos : pos + len(x)], 120, 5600)
    # attenuate the duplicate during consonants, breath and silence
    lo = env(filt(x, 100, 1550))
    hi = env(filt(x, 3900, 10000))
    gate = lo / (lo + hi * 1.6 + lo.max() * 0.012 + 1.0e-9)
    gate = nd.gaussian_filter1d(gate[::12], 12)
    gate = np.interp(np.arange(len(x)) / 12, np.arange(len(gate)), gate)
    return y * gate


def mix(x, y, g, delay):
    n = int(delay * 24)
    v = np.pad(y, (n, 0))[: len(x)]
    z = x + g * v
    return z * min(0.965 / max(abs(z)), np.linalg.norm(x) / np.linalg.norm(z))


S=24000
def rms(x):return np.sqrt(np.mean(x*x)+1e-14)
def band(x,lo,hi):return signal.sosfiltfilt(signal.butter(3,[lo,hi],fs=S,btype='bandpass',output='sos'),x)
def same(x,y):return y*min(.965/max(abs(y).max(),1e-12),rms(x)/rms(y))
def timbre(x,warp=.074,drive=.17,room=.32,shine=1):
    # smooth spectral envelope shift only. No F0 shift or resampling
    f,t,Z=signal.stft(x,S,nperseg=768,noverlap=672,nfft=1536)
    p=abs(Z)**2
    strength=p[(f>240)&(f<3800)].sum(axis=0)
    air=p[(f>4500)&(f<10000)].sum(axis=0)
    g=nd.gaussian_filter1d(strength/(strength+air*2+strength.max()*.004+1e-15),2)
    if warp or shine:
        E=nd.gaussian_filter1d(p,180/(f[1]-f[0]),axis=0)
        E=10*np.log10(E+E.max()*.0001+1e-14)
        shifted=f/(1+warp*np.interp(f,[0,450,1250,3000,4200,6400],[0,0,.72,1,.85,0]))
        idx=shifted/f[1]
        a=np.floor(idx).astype(int).clip(0,len(f)-2)
        d=(idx-a)[:,None]
        boost=np.clip((1-d)*E[a]+d*E[a+1]-E,-4,5)
        eq=np.interp(f,[0,140,500,980,1480,1930,2480,2770,3220,3600,4200,4750,5300,6100,9100,12000],[0,0,0,-1.,1.3,0,-.8,-1,1.3,2.4,1.8,1,-1.7,-2.8,-3.3,-3])
        Z*=10**((boost+shine*eq[:,None])*g/20)
        y=signal.istft(Z,S,nperseg=768,noverlap=672,nfft=1536)[1][:len(x)]
        y=same(x,y)
    else:y=x.copy()
    # Parallel nonlinear branch, oversampled. Derive new highs from the speech itself.
    if drive:
        u=band(y,230,3700)
        u=signal.resample_poly(u,2,1)
        level=np.sqrt(np.maximum(0,nd.uniform_filter1d(u*u,2400))+.16*rms(u)**2+1e-15)
        u=u/level
        sat=level*(np.tanh(.94*u+.18)-np.tanh(.18)-.52*u)
        exc=band(signal.resample_poly(sat,1,2),1300,5200)
        exc*=np.interp(np.arange(len(y))/S,t,g)
        y=y+drive*(exc+1.5*band(exc,3350,5300))
    if room:
        # deterministic diffuse tail
        ix=np.arange(round(S*.097))
        h=np.random.default_rng(45).normal(size=len(ix))*np.exp(-ix/(S*.034))*np.clip((ix/S-.006)/.015,0,1)
        tail=signal.fftconvolve(band(y,320,5300),h)[:len(y)]
        tail=tail*rms(y)/rms(tail)
        y=y+room*tail
    return same(x,y)

def scatter(x,spread=.14):
    # Add a weak stochastic component shaped by the local speech spectrum.
    f,t,Z=signal.stft(x,S,nperseg=600,noverlap=504,nfft=600)
    env=nd.gaussian_filter(np.abs(Z)**2,(2.3,1.9))
    rng=np.random.default_rng(451)
    P=(rng.standard_normal(env.shape)+1j*rng.standard_normal(env.shape))*np.sqrt(.5*env)
    P*=np.interp(f,[0,200,600,2000,3800,5000,7500],[0,.05,.6,1,1.25,1.12,0])[:,None]
    u=signal.istft(P,S,nperseg=600,noverlap=504,nfft=600)[1][:len(x)]
    return same(x,x+spread*rms(x)/rms(u)*u)

def process(x,mode='full'):
    if mode=='envelope':return timbre(x,.078,0,0,1.10)
    if mode=='texture':return scatter(timbre(x,0,.42,.14,0),.174)
    if mode=='full':return scatter(timbre(x,.078,.42,.14,1.10),.174)
    raise ValueError(mode)

# Reference procedure used to create the pitch.wav intermediate before final EQ.
# Praat randomizes some unvoiced segments. The default B route uses the cached take.
def prosody(x):
 import parselmouth as pm
 from parselmouth.praat import call
 # local changes to the pitch track of the dry mono take
 sound=pm.Sound(x,S)
 m=call(sound,'To Manipulation',.005,125,535)
 tier=call(m,'Extract pitch tier')
 pts=[(0,5.25),(.1,5.25),(.2,4.75),(.28,4.75),(.38,4.6),(.495,3.55),(.60,4.05),(.66,3.65),(.725,2.1),(.80,.2),(.995,1.9),(1.105,1.55),(1.22,1.05),(1.33,.75),(1.47,.1),(1.55,0),(1.64,.15),(1.745,1.95),(1.845,2.35),(1.99,.85),(2.09,.55),(2.24,2.6),(2.32,2.5),(2.46,.65),(2.55,-1.7),(2.63,-1.7),(2.72,.1),(2.78,.7),(3.25,2.3),(3.42,2.1),(3.55,2.65),(3.75,3.15),(3.87,3.35),(3.96,2.4),(4.05,2.3),(4.18,1)]
 u,v=np.array(pts).T
 for j in range(1,call(tier,'Get number of points')+1):
  t=call(tier,'Get time from index',j)
  f=call(tier,'Get value at index',j)
  call(tier,'Remove point',j)
  call(tier,'Add point',t,f*2**(np.interp(t,u,v)/12))
 call([tier,m],'Replace pitch tier')
 dur=call(m,'Extract duration tier')
 for t,k in [(0,1),(.09,1.15),(.22,1.14),(.27,1),(.38,1),(.40,1.3),(.48,1.3),(.51,1),(.6,1),(.65,1.13),(.74,1.13),(.79,1),(3.75,1),(3.81,1.14),(3.90,1.14),(3.95,1)]:
  call(dur,'Add point',t,k)
 call([dur,m],'Replace duration tier')
 # time map from the duration curve
 t0=np.arange(len(x))/S
 t1=np.cumsum(call(dur,'Get value at time',0)*np.zeros_like(t0)+np.interp(t0,*np.array([(call(dur,'Get time from index',j),call(dur,'Get value at index',j)) for j in range(1,call(dur,'Get number of points')+1)]).T))/S
 z=call(m,'Get resynthesis (overlap-add)').values[0].copy()
 # insert/shorten quiet spaces between words. All times refer to source.
 for t,d in [(2.952,-.108),(.907,.136),(.552,.177),(.316,.141)]:
  i=round(t1[round(t*S)]*S)
  w=int(.008*S)
  if d<0:
   a=i+int(d*S/2);b=i-int(d*S/2)
  else:a=b=i
  z[a-w:a]*=np.linspace(1,0,w)
  z[b:b+w]*=np.linspace(0,1,w)
  z=np.r_[z[:a],np.zeros(max(round(d*S),0)),z[b:]]
 return same(x,z)

def detail(x,klevel,hi,dry):
 # spectral correction for /a/ in the three repetitions
 t=np.arange(len(x))/S
 w=signal.firwin2(321,[0,350,770,1050,1240,1850,2100,2680,3100,3400,3800,4040,4450,4900,6300,12000],10**(hi*np.array([0,0,-1.7,-1,1.2,.3,-1.1,-1.9,1,3.8,5.5,4.7,0,-2,-1,0])/20),fs=S)
 win=sum(np.interp(t,[a-.02,a+.012,b,b+.035],[0,1,1,0]) for a,b in [(.09,.27),(.57,.687),(.999,1.165)])
 y=x+win*(signal.fftconvolve(x,w,mode='same')-x)
 # release from same dry word in Qwen's 3rd 'tak', from original synthetic take only
 release=band(dry,850,9500)[round(.821*S):round(.878*S)]
 release*=signal.windows.tukey(len(release),.46)
 for a,fac,rate in [(.372,1,1.04),(.78,1.13,.895),(1.232,.68,1.)]:
  v=np.interp(np.arange(0,len(release)-1,rate),np.arange(len(release)),release)
  i=round(a*S)-np.argmax(abs(v))
  y[i:i+len(v)]+=klevel*fac*v
 return same(x,y)

if __name__ == "__main__":
    sys.exit(main())
