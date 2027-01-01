# SPDX-License-Identifier: GPL-3.0-only
"""Bill v54 for arbitrary 24 kHz utterances. No files, subprocesses or TTS state."""
import numpy as np
from scipy import ndimage as nd, signal

SR = 24000


def rms(x):
    return np.sqrt(np.mean(x*x) + 1e-14)


def band(x, lo, hi):
    return signal.sosfiltfilt(signal.butter(3, [lo, hi], fs=SR, btype='bandpass', output='sos'), x)


def level(x, ms):
    return np.sqrt(np.maximum(0, nd.uniform_filter1d(x*x, int(ms*24))) + 1e-15)


def eq(x, hz, db):
    taps = signal.firwin2(513, hz, 10**(np.array(db)/20), fs=SR)
    return signal.fftconvolve(x, taps, mode='same')


def pitch(x, semitones, check):
    """Resample, then restore duration with waveform-similarity overlap-add."""
    ratio = round(1000 * 2**(semitones/12))
    step, search = 288, 144
    wave = signal.resample_poly(x, 1000, ratio)
    src = np.pad(wave, (search, 3*step))
    result = np.zeros(len(x) + 2*step)
    result[:2*step] = src[search:search+2*step]
    fade = .5 - .5*np.cos(np.linspace(0, np.pi, step))
    energy = np.r_[0., np.cumsum(src*src)]
    for pos in range(step, len(x), step):
        if pos % (32*step) == 0:
            check()
        start = round(pos*1000/ratio)
        window = src[start:start+step+2*search]
        prev = result[pos:pos+step]
        corr = np.correlate(window, prev, mode='valid')
        power = energy[start+step:start+2*search+step+1] - energy[start:start+2*search+1]
        score = corr / np.sqrt(np.maximum(1e-10, power))
        offset = int(score.argmax()) if score.max() > 1e-5 else search
        frame = src[start+offset:start+offset+2*step]
        prev += fade*(frame[:step]-prev)
        result[pos+step:pos+2*step] = frame[step:]
    return result[:len(x)]


def delay(x, ms, depth, rate, second):
    t = np.arange(len(x))/SR
    wobble = np.sin(2*np.pi*rate*t) + .47*np.sin(2*np.pi*second*t+.45) + .18*np.cos(2*np.pi*.47*t)
    return np.interp(t-(ms+depth*wobble)/1000, t, x, left=0, right=0)


def room(x, amount):
    t = np.arange(round(SR*.42))/SR
    ir = np.random.default_rng(42).standard_normal(len(t))*np.exp(-t*15)*(t>.019)
    ir /= np.linalg.norm(ir)
    return x + amount*signal.fftconvolve(band(x, 350, 4600), ir)[:len(x)]


def grit(x):
    v = band(x, 360, 4000)
    env = level(v, 74) + .43*rms(v)
    u = signal.resample_poly(v/env, 2, 1)
    v = signal.resample_poly(np.tanh(1.7*u+.2)-np.tanh(.2)-.76*u, 1, 2)*env
    y = band(v, 1600, 5600)
    return y*rms(x)/rms(y)


def contour(x, shift):
    """Move the envelope back towards +5.8% formants and tame nasal peaks."""
    f, _, z = signal.stft(x, SR, nperseg=912, noverlap=792, nfft=1536)
    p = abs(z)**2
    mid = p[(f > 535) & (f < 1410)].sum(0)
    peak = p[(f > 250) & (f < 500)].sum(0)
    voice = mid + peak + p[(f > 1530) & (f < 3800)].sum(0)
    strength = (mid+peak*.65)/(voice+np.percentile(voice, 90)*.02+1e-12)
    gate = nd.gaussian_filter1d(np.clip((strength-.27)/.54, 0, 1), 2.5)
    curve = np.interp(f, [0,260,400,670,900,1200,1450,1660,2100,2800,3200,3550,4050,4700,6000,12000],
                      [0,-3,-5,-2,-4,-5,0,3.5,4,3,5,4,1,3,0,0])
    env = nd.gaussian_filter1d(p, 14, axis=0)
    idx = np.clip(f*2**(shift/12)/1.058/(f[1]-f[0]), 0, len(f)-1)
    i = idx.astype(int)
    target = env[i] + (idx-i)[:, None]*(env[np.minimum(i+1, len(f)-1)]-env[i])
    z *= np.clip((target+1e-9)/(env+1e-9), .45, 2.2)**.36
    z *= 10**(.37*curve[:, None]*gate[None, :]/20)
    return signal.istft(z, SR, nperseg=912, noverlap=792, nfft=1536)[1][:len(x)]


def loudness_gain(x):
    # K-weighted, 400 ms windows with relative and absolute gating.
    t = np.tan(np.pi*1681.97445/SR)
    q = .70717524
    a = 1+t/q+t*t
    g = 10**(3.99984/20)
    v = g**.49966677*t/q
    y = signal.lfilter(np.array([g+v+t*t, 2*(t*t-g), g-v+t*t])/a,
                       [1, 2*(t*t-1)/a, (1-t/q+t*t)/a], x)
    t = np.tan(np.pi*38.13547/SR)
    a = 1+t/.500327+t*t
    y = signal.lfilter([1,-2,1], [1, 2*(t*t-1)/a, (1-t/.500327+t*t)/a], y)
    if len(y) < 9600:
        y = np.pad(y, (0, 9600-len(y)))
    e = np.mean(np.lib.stride_tricks.sliding_window_view(y, 9600)[::2400]**2, axis=1)
    e = e[e > 10**((-70+.691)/10)]
    if not len(e):
        return 1.
    lufs = 10*np.log10(e[e >= e.mean()*.1].mean())-.691
    return min(.945/(np.max(abs(x))+1e-10), 10**((-22.5-lufs)/20))


def process(audio, check=lambda: None):
    """Synthesize the doubles from this utterance. Preserve timing and sample count."""
    check()
    raw = np.asarray(audio, dtype=np.float64)
    if raw.ndim != 1 or not np.isfinite(raw).all():
        raise ValueError('Invalid Bill speech')
    if len(raw) < 960 or rms(raw) < 1e-6:
        return np.clip(raw, -.945, .945).astype('<f4')
    # Symmetric padding protects first and last consonants from filter edge artefacts.
    pad = 1440
    x = np.pad(raw*loudness_gain(raw), pad)
    shift = 1.85
    lead = pitch(x, shift, check)
    voiced = level(band(x, 130, 3200), 19)
    air = level(band(x, 4800, 10000), 19)
    gate = nd.uniform_filter1d(voiced/(voiced+1.4*air+.04*rms(x)), 465)
    emphasis = np.clip(level(voiced, 84)/(np.percentile(voiced, 90)+1e-7), 0, 1.2)
    drive = .84 + .28*emphasis
    # Lower the doubles under unvoiced consonants, breath and quiet syllables.
    def backing(delta):
        y = band(pitch(x, shift+delta, check), 120, 5600)
        return y * (.07+.93*gate) * 10**((-8.5+2*emphasis)/20)

    a, b = backing(.76), backing(-3)
    check()
    upper = delay(a, 4.935, .66, 1.14, 2.4)
    lower = delay(b, 8.61, .67, 1.36, 1.75)
    wet = eq(.61*upper+.657*lower,
             [0,100,390,780,1140,1540,2000,3100,3800,5100,6700,12000],
             [-22,-14,-2,-1,-1.7,-.5,1.2,2,1.5,-1,-3,-9])
    echo = delay(band(a+b, 510, 4400), 37, .75, .73, 1.07)
    y = lead + 1.18*(wet*(.21+.84*gate)+.104*echo)*drive
    y += drive*.105*grit(y)
    y = eq(y, [0,155,300,450,575,770,910,1210,1560,1850,2440,3100,3380,3900,4280,4700,6100,8300,12000],
           [-10,-6,-2,.75,2.1,-.65,-.9,-2.16,-.54,2.1,1.28,1.,1.,-1.6,-3.6,-1.25,1.9,1,-6])
    check()
    y = contour(y, shift)
    y = eq(y, [0,125,240,310,385,470,545,600,700,795,910,1000,1170,1350,1490,1680,
               1900,2250,2600,2920,3200,3500,3780,4060,4390,4670,5120,5760,6300,7570,9200,12000],
           .59*np.array([-5,-1,-1.7,-.7,2.4,3.8,4.2,3.3,1.4,-.9,.8,2.2,-.55,1.8,1,.4,1.6,.6,
                         -.4,-.6,.3,.2,-1.6,-4.2,-4,-1.1,2.5,2.2,1.3,2,2,-1]))
    env = level(band(y, 180, 4800), 95)
    q = np.percentile(env, 80)
    y *= np.clip((q+.055*q)/(env+.055*q), .43, 2.65)**.19
    y = room(y, .137)
    noise = nd.gaussian_filter1d(np.random.default_rng(42).standard_normal(len(y)), 26)
    y += .088*band(band(y, 350, 4000)*noise/noise.std(), 1100, 5500)
    y += .082*delay(band(.7*a+.75*b, 320, 4300), 53, 1.3, 1.19, .8)
    y = room(y, .128)[pad:-pad]
    y[:72] *= np.linspace(0, 1, 72)
    y[-96:] *= np.linspace(1, 0, 96)
    check()
    if not np.isfinite(y).all():
        raise ValueError('Invalid Bill mix')
    return np.clip(y*loudness_gain(y), -.945, .945).astype('<f4')
