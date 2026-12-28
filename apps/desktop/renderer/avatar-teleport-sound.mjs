// SPDX-License-Identifier: GPL-3.0-only

export const TELEPORT_SOUND_PRESETS = Object.freeze(['spark', 'thunder', 'pulse', 'johnny']);

function playJohnnyArrival(context, start, onEnd) {
  const envelope = context.createGain();
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 2.1;
  filter.frequency.setValueAtTime(510, start);
  filter.frequency.exponentialRampToValueAtTime(2280, start + 0.18);
  filter.frequency.exponentialRampToValueAtTime(780, start + 0.29);
  filter.connect(envelope).connect(context.destination);
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(0.115, start + 0.13);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);

  const carrier = context.createOscillator();
  carrier.type = 'sawtooth';
  carrier.frequency.setValueAtTime(62, start);
  carrier.frequency.exponentialRampToValueAtTime(212, start + 0.23);
  carrier.frequency.exponentialRampToValueAtTime(89, start + 0.31);
  const grain = context.createBufferSource();
  grain.buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.32), context.sampleRate);
  const samples = grain.buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const phase = (i / context.sampleRate) * 47;
    samples[i] = phase % 1 < 0.36 ? (Math.random() * 2 - 1) * 0.54 : 0;
  }
  carrier.connect(filter);
  grain.connect(filter);
  grain.start(start);
  carrier.start(start);
  carrier.stop(start + 0.32);
  carrier.onended = () => {
    carrier.disconnect();
    grain.disconnect();
    filter.disconnect();
    envelope.disconnect();
    onEnd?.();
  };
}

export function playTeleportSound(context, preset, delay = 0, onEnd) {
  if (
    !context ||
    context.state === 'closed' ||
    !TELEPORT_SOUND_PRESETS.includes(preset)
  )
    return;
  if (context.state === 'suspended') void context.resume().catch(() => {});
  const start = context.currentTime + 0.007 + delay;
  if (preset === 'johnny') return playJohnnyArrival(context, start, onEnd);
  const duration = { spark: 0.16, thunder: 0.37, pulse: 0.26 }[preset];
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(preset === 'thunder' ? 0.14 : 0.085, start + 0.025);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  envelope.connect(context.destination);
  const sweep = context.createOscillator();
  sweep.type = preset === 'spark' ? 'triangle' : 'sine';
  sweep.frequency.setValueAtTime({ spark: 1900, thunder: 132, pulse: 360 }[preset], start);
  sweep.frequency.exponentialRampToValueAtTime(
    { spark: 630, thunder: 45, pulse: 920 }[preset],
    start + duration * 0.7,
  );
  sweep.connect(envelope);
  let crackle, filter;
  if (preset !== 'pulse') {
    const noise = context.createBuffer(
      1,
      Math.floor(context.sampleRate * duration),
      context.sampleRate,
    );
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * 0.6;
    crackle = context.createBufferSource();
    crackle.buffer = noise;
    filter = context.createBiquadFilter();
    filter.type = preset === 'spark' ? 'highpass' : 'lowpass';
    filter.frequency.value = preset === 'spark' ? 1900 : 420;
    crackle.connect(filter).connect(envelope);
    crackle.start(start);
  }
  sweep.onended = () => {
    crackle?.disconnect();
    filter?.disconnect();
    sweep.disconnect();
    envelope.disconnect();
    onEnd?.();
  };
  sweep.start(start);
  sweep.stop(start + duration);
}

// Bill's Spark uses the same output device and timing as the other travel presets.
const billCues = new Map([
  ['rift', [0.48, 180, 2360, 0.19]], ['wake', [0.62, 275, 840, 0.09]],
  ['fracture', [0.14, 1710, 205, 0.08]], ['static', [0.12, 620, 95, 0.075]],
  ['echo', [0.29, 450, 225, 0.07]], ['pixels', [0.16, 1200, 310, 0.065]],
  ['spectrum', [0.35, 310, 980, 0.052]], ['arms', [0.34, 96, 330, 0.085]],
  ['scan', [0.22, 1850, 410, 0.05]], ['cosmos', [0.46, 376, 91, 0.085]],
  ['eyes', [0.25, 490, 920, 0.058]], ['cascade', [0.52, 1210, 100, 0.09]],
]);

export function billCueSamples(name, rate, strength = 1) {
  const spec = billCues.get(name);
  if (!spec || !(strength > 0) || !Number.isFinite(rate) || rate < 8000 || rate > 384000) return;
  const [seconds, from, to, gain] = spec;
  const out = new Float32Array(Math.ceil(seconds * rate));
  let phase = 0, noise = 0, held = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length;
    const sweep = name === 'rift' ? (t < .61 ? t / .61 : (1 - t) / .39) :
      name === 'pixels' ? Math.floor(t * 7) / 7 : t;
    phase += 2 * Math.PI * from * (to / from) ** sweep / rate;
    const white = Math.random() * 2 - 1;
    noise += (white - noise) * Math.min(1, 12000 / rate);
    if (!(i % Math.max(1, Math.round(rate / 5400)))) held = white;
    const gate = name === 'wake' ? 1 : .65 + .35 * Math.cos(2 * Math.PI * t *
      (name === 'cascade' ? 7 + 11 * t : name === 'echo' ? 3 : 2));
    const env = Math.sin(Math.PI * t) ** 2 * gate;
    const tone = .54 * Math.sin(phase + .63 * Math.sin(phase * 1.51)) + .25 * Math.sin(phase * .497);
    const sample = name === 'static' ? held : tone + noise * (name === 'wake' ? .06 : .46);
    out[i] = gain * Math.min(1, strength) * env * sample;
  }
  return out;
}

const localCues = new WeakMap();
function localCue(context, name) {
  let cache = localCues.get(context);
  if (!cache) { cache = new Map(); localCues.set(context, cache); }
  if (!cache.has(name)) cache.set(name, fetch('/ui-sounds/bill-' + name + '.wav')
    .then(response => response.ok ? response.arrayBuffer() : null)
    .then(bytes => bytes ? context.decodeAudioData(bytes) : null)
    .catch(() => null));
  return cache.get(name);
}

export function playBillCue(context, name, strength = 1, delay = 0, onEnd) {
  if (!context || context.state === 'closed' || !billCues.has(name) || !(strength > 0)) return;
  if (!context.decodeAudioData) return syntheticCue(context, name, strength, delay, onEnd);
  if (context.state === 'suspended') void context.resume().catch(() => {});
  const at = context.currentTime + delay;
  return localCue(context, name).then(buffer => {
    if (context.state === 'closed') return;
    if (!buffer) return syntheticCue(context, name, strength, Math.max(0, at - context.currentTime), onEnd);
    const source = context.createBufferSource();
    const gain = context.createGain();
    gain.gain.value = Math.min(1, strength) * (name === 'rift' ? .48 : .22);
    source.buffer = buffer;
    source.connect(gain).connect(context.destination);
    source.onended = () => { source.disconnect(); gain.disconnect(); onEnd?.(); };
    source.start(Math.max(context.currentTime, at));
  });
}

function syntheticCue(context, name, strength, delay, onEnd) {
  if (!context || context.state === 'closed') return;
  const samples = billCueSamples(name, context.sampleRate, strength);
  if (!samples) return;
  if (context.state === 'suspended') void context.resume().catch(() => {});
  const source = context.createBufferSource();
  source.buffer = context.createBuffer(1, samples.length, context.sampleRate);
  source.buffer.copyToChannel(samples, 0);
  source.connect(context.destination);
  source.onended = () => { source.disconnect(); onEnd?.(); };
  source.start(context.currentTime + .007 + delay);
  return source;
}

export function playCharacterTeleport(context, character, preset, delay = 0, onEnd) {
  return character === 'bill-cipher' && preset === 'spark'
    ? playBillCue(context, 'rift', 1, delay, onEnd)
    : playTeleportSound(context, preset, delay, onEnd);
}
