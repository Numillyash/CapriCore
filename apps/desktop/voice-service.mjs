import { setTimeout as delay } from 'node:timers/promises';
import {
  currentResponseTiming,
  markResponseTiming,
} from '../../packages/runtime/src/response-timing.mjs';

import {
  SentenceBuffer,
  MAX_SPEECH_SENTENCE,
  speechLanguageMismatch,
} from './renderer/speech-text.mjs';
import { LANGUAGE_PACKS } from './renderer/language-settings.mjs';
import { DEFAULT_REPLY_CACHE_SIZE, VoiceReplyCache } from './voice-reply-cache.mjs';
export { SentenceBuffer, spokenText, MAX_SPEECH_SENTENCE } from './renderer/speech-text.mjs';

const VOICE_LANGUAGE_MISMATCH = 'CAPRI_VOICE_LANGUAGE_MISMATCH';
const VOICE_SPEECH_LIMIT = 'CAPRI_VOICE_SPEECH_LIMIT';
const VOICE_LANGUAGE_WARNING =
  'The English voice cannot read this response language. Text replies remain available.';
const VOICE_START_WARNING = 'Capri’s voice could not start. Text replies are still available.';
const VOICE_START_WAIT_MS = 30000;
const MAX_VOICE_SEGMENTS = 100;
const MAX_SPLIT_SPEECH_LENGTH = 480;
const MIN_SPEECH_RETRY_LENGTH = 160;
const maxPcmBytes = 24000 * 4 * 45;
const MAX_BUFFERED_TEXT = 65536;
const MAX_BUFFERED_PCM_BYTES = 16 * 1024 ** 2;
const BUFFERED_SYNTHESIS_TIMEOUT_MS = 180000;
const voiceFailureCodes = new Set([
  VOICE_LANGUAGE_MISMATCH,
  VOICE_SPEECH_LIMIT,
  'CAPRI_VOICE_CUDA_OOM',
  'CAPRI_VOICE_MODEL_MISSING',
  'CAPRI_VOICE_INFERENCE_FAILED',
]);

function localVoiceMetrics(headers) {
  const voiceDevice = headers.get('x-voice-device');
  if (!voiceDevice || !/^(?:cpu|cuda:\d{1,2})$/u.test(voiceDevice)) return {};
  const metrics = { voiceDevice };
  if (voiceDevice === 'cpu') return metrics;
  for (const [field, header] of [
    ['voiceGpuAllocatedMiB', 'x-voice-gpu-allocated-mib'],
    ['voiceGpuReservedMiB', 'x-voice-gpu-reserved-mib'],
    ['voiceGpuPeakReservedMiB', 'x-voice-gpu-peak-reserved-mib'],
  ]) {
    const raw = headers.get(header);
    if (raw && /^\d{1,7}(?:\.\d)?$/u.test(raw)) metrics[field] = Number(raw);
  }
  return metrics;
}

function splitSpeech(text, limit, capacity) {
  const parts = [];
  while (text.length > limit && parts.length < capacity) {
    const window = text.slice(0, limit + 1);
    const clause = [...window.slice(0, limit).matchAll(/[,;:](?=\s)|[、，；：]/gu)].pop();
    const clauseEnd = clause ? clause.index + 1 : 0;
    const wordEnd = window.lastIndexOf(' ');
    let cut = wordEnd >= limit / 2 ? wordEnd : limit;
    if (clauseEnd >= limit / 2) cut = clauseEnd;
    if (/^[\uDC00-\uDFFF]$/u.test(text[cut])) cut--;
    parts.push(text.slice(0, cut).trimEnd());
    text = text.slice(cut).trimStart();
  }
  if (!text) return parts;
  if (parts.length >= capacity) return null;
  parts.push(text);
  return parts;
}

function bufferedSpeech(text, language) {
  // Keep each utterance within the native engine's generation budget. A
  // short reply normally fits in one call, which also saves a model reload.
  const limit = language === 'zh' ? 100 : 400;
  const groups = [];
  let pending = '';
  for (const sentence of new SentenceBuffer().push(text, true)) {
    const parts = splitSpeech(sentence, limit, MAX_VOICE_SEGMENTS);
    if (!parts) return null;
    for (const part of parts) {
      if (!pending) pending = part;
      else if (
        pending.length + part.length + 1 <= limit &&
        speechLanguageMismatch(pending, language) === speechLanguageMismatch(part, language)
      )
        pending += ' ' + part;
      else {
        groups.push(pending);
        if (groups.length >= MAX_VOICE_SEGMENTS) return null;
        pending = part;
      }
    }
  }
  if (pending) groups.push(pending);
  return groups;
}

async function voiceHttpFailure(response) {
  const error = Object.assign(new Error(`Voice HTTP ${response.status}`), {
    httpStatus: response.status,
  });
  try {
    if (response.headers?.get('content-type')?.startsWith('application/json')) {
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body ?? []) {
        size += chunk.length;
        if (size > 4096) break;
        chunks.push(chunk);
      }
      if (size <= 4096) {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (voiceFailureCodes.has(value?.code)) error.code = value.code;
      }
    } else await response.body?.cancel();
  } catch {
    /* Keep the HTTP status; never log arbitrary server response text. */
  }
  return error;
}

export async function readVoicePcm(response) {
  const encoding = response.headers.get('content-encoding');
  const declared =
    encoding && encoding.toLowerCase() !== 'identity'
      ? 0
      : Number(response.headers.get('content-length'));
  if (declared > maxPcmBytes) {
    await response.body?.cancel();
    throw new Error('Voice audio exceeds limit');
  }
  const length = Number.isSafeInteger(declared) && declared > 0 ? declared : 0;
  const pcm = length ? new Uint8Array(length) : null;
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    const next = size + chunk.length;
    if (next > maxPcmBytes || (pcm && next > length)) throw new Error('Voice audio exceeds limit');
    if (pcm) pcm.set(chunk, size);
    else chunks.push(chunk);
    size = next;
  }
  if (!size || size % 4 || (pcm && size !== length)) throw new Error('Invalid PCM audio');
  if (pcm) return pcm;
  const unpacked = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    unpacked.set(chunk, offset);
    offset += chunk.length;
  }
  return unpacked;
}

// Incrementally decode bounded little-endian frames. Each byte is copied once,
// including when a transport fragments the four-byte header across reads.
async function readFramedVoicePcm(response, onChunk) {
  const header = new Uint8Array(4);
  let frame = header, offset = 0, total = 0, count = 0, eof = false;
  for await (const chunk of response.body) {
    for (let pos = 0; pos < chunk.length;) {
      if (eof) throw new Error('Invalid PCM audio');
      const size = Math.min(chunk.length - pos, frame.length - offset);
      frame.set(chunk.subarray(pos, pos + size), offset);
      offset += size;
      pos += size;
      if (offset < frame.length) continue;
      offset = 0;
      if (frame === header) {
        const length = new DataView(header.buffer).getUint32(0, true);
        if (!length) {
          eof = true;
          continue;
        }
        total += length;
        if (length % 4 || total > maxPcmBytes || ++count > 512)
          throw new Error('Voice audio exceeds limit');
        frame = new Uint8Array(length);
      } else {
        if (onChunk(frame) === false) return;
        frame = header;
      }
    }
  }
  if (!eof || !total) throw new Error('Invalid PCM audio');
}

/** Turn-scoped speech generation and delivery. */
export class VoiceService {
  constructor({
    url,
    headers,
    emit,
    fetchImpl = fetch,
    enabled = true,
    language = 'en',
    external,
    native,
    ensureReady,
    deliveryMode = () => 'stream',
    replyCacheSize = DEFAULT_REPLY_CACHE_SIZE,
    recentReplyIds,
    tokenStreaming = false,
  }) {
    const endpoint = new URL(url);
    if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1')
      throw new Error('Voice service must use loopback');
    Object.assign(this, {
      url,
      headers,
      emit,
      fetchImpl,
      enabled,
      external,
      native,
      ensureReady,
      deliveryMode,
    });
    this.turn = null;
    this.ready = false;
    this.idle = false;
    this.running = false;
    this.language = language;
    this.error = null;
    this.replyCache = new VoiceReplyCache(replyCacheSize);
    this.recentReplyIds = recentReplyIds;
    this.tokenStreaming = Boolean(tokenStreaming);
  }
  snapshot() {
    return {
      enabled: this.enabled,
      ready: this.ready && this.language !== 'off',
      ...(this.ready && this.computeDevice && { computeDevice: this.computeDevice }),
      ...(this.idle && { idle: true }),
      language: this.language,
      error: this.error,
      source: this.external?.config.enabled ? 'api' : 'local',
      replyCacheSize: this.replyCache.limit,
    };
  }
  diagnostics() {
    return {
      ...this.snapshot(),
      running: this.running,
      preparing: Boolean(this.prepareController),
      queuedSentences: this.turn?.queue.length ?? 0,
      lastFailure: this.lastFailure ?? null,
    };
  }
  get generating() {
    // Retained playback identity is not an inference that blocks reminders.
    return this.running || Boolean(this.turn && (!this.turn.final || this.turn.queue.length));
  }
  recordFailure(error, phase) {
    this.lastFailure = {
      at: new Date().toISOString(),
      phase,
      name: error.name,
      message: error.message,
      stack: error.stack?.slice(0, 12000),
      ...(voiceFailureCodes.has(error.code) ? { code: error.code } : {}),
      ...(Number.isInteger(error.httpStatus) ? { httpStatus: error.httpStatus } : {}),
    };
  }
  setLanguage(language) {
    if (language !== 'off' && !LANGUAGE_PACKS.some((p) => p.id === language && p.speechReady))
      throw new Error('Unsupported voice language');
    if (language !== this.language) {
      this.cancel();
      this.replyCache.clear();
      this.prepareController?.abort();
      this.computeDevice = null;
    }
    this.language = language;
    this.emit({ type: 'voice.settings', ...this.snapshot() });
  }
  async prepareLanguage() {
    if (this.language === 'off') return;
    this.prepareController?.abort();
    const controller = (this.prepareController = new AbortController()),
      language = this.language;
    const requestId = `prepare:${language}:${Date.now()}`;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(600000)]);
    this.setReady(false);
    let adapter;
    try {
      adapter = this.external?.config.enabled ? this.external : this.native?.(language);
      if (adapter) {
        await adapter.prepare({ signal });
        if (this.prepareController === controller && this.language === language && !signal.aborted)
          this.setReady(true);
        return;
      }
      let response;
      do {
        response = await this.fetchImpl(`${this.url}/prepare`, {
          method: 'POST',
          headers: { ...this.headers(), 'content-type': 'application/json' },
          body: JSON.stringify({ language, requestId }),
          redirect: 'error',
          signal,
        });
        if (response.status !== 409) break;
        await response.body?.cancel();
        await delay(100, undefined, { signal });
      } while (!signal.aborted);
      if (!response.ok) {
        const details = await response.json().catch(() => null);
        throw new Error(
          details?.error === 'model_missing'
            ? 'Multilingual voice files are missing or damaged. Open Languages and install multilingual speech.'
            : `Could not prepare the selected voice model: HTTP ${response.status}`,
        );
      }
      const prepared = await response.json?.().catch(() => null);
      if (this.prepareController === controller && this.language === language) {
        const computeDevice = /^(?:cpu|cuda:\d{1,2})$/.test(prepared?.computeDevice)
          ? prepared.computeDevice : null;
        this.tokenStreaming = prepared?.tokenStreaming === true;
        this.setReady(true, { computeDevice });
      }
    } catch (error) {
      if (this.prepareController === controller && !controller.signal.aborted) {
        this.recordFailure(error, 'prepare');
        this.error = error.message;
        this.cancel();
        this.emit({ type: 'voice.settings', ...this.snapshot() });
        this.emit({
          type: 'voice.error',
          message:
            this.external?.config.enabled || ['espeak-ng', 'bill-sapi'].includes(adapter?.backend)
              ? error.message
              : error.message.includes('Multilingual voice')
                ? error.message
                : 'The selected voice could not start. Text replies remain available. Check setup-multilingual.cmd.',
        });
      }
    } finally {
      if (this.prepareController === controller) this.prepareController = null;
    }
  }
  setReady(value, { idle = false, computeDevice = null } = {}) {
    this.ready = value;
    this.computeDevice = value ? computeDevice : null;
    this.idle = !value && idle;
    if (value) this.lastFailure = null;
    this.error = null;
    this.emit({ type: 'voice.settings', ...this.snapshot() });
    if (value) {
      clearTimeout(this.turn?.startupTimer);
      this.pump().catch(() => {});
    }
  }
  fail(message) {
    this.ready = false;
    this.idle = false;
    this.error = message;
    this.cancel();
    this.emit({ type: 'voice.settings', ...this.snapshot() });
    this.emit({ type: 'voice.error', message });
  }
  setEnabled(value) {
    if (typeof value !== 'boolean') throw new Error('Invalid voice setting');
    this.enabled = value;
    if (!value) {
      this.idle = false;
      this.cancel();
    }
    this.emit({ type: 'voice.settings', ...this.snapshot() });
    return this.snapshot();
  }
  close() {
    this.prepareController?.abort();
    this.cancel();
  }
  cancelRequest(turn) {
    const requestId = turn.requestId;
    turn.requestId = null;
    if (requestId && !turn.external && !turn.native)
      return this.fetchImpl(`${this.url}/cancel`, {
        method: 'POST',
        headers: { ...this.headers(), 'content-type': 'application/json' },
        body: JSON.stringify({ requestId }),
        redirect: 'error',
        signal: AbortSignal.timeout(2000),
      })
        .then((response) => response.body?.cancel())
        .catch(() => {});
  }
  cancel() {
    const turn = this.turn;
    if (turn) {
      clearTimeout(turn.startupTimer);
      turn.controller.abort();
      this.turn = null;
      void this.cancelRequest(turn);
      this.emit({ type: 'voice.cancelled', turnId: turn.id });
    }
  }
  pruneReplyCache() {
    this.replyCache.prune(this.recentReplyIds?.(this.replyCache.limit));
  }
  clearReplyCache() {
    this.replyCache.clear();
    if (this.turn) this.turn.cache = null;
  }
  setReplyCacheSize(count) {
    this.replyCache.setLimit(count);
    if (!count && this.turn) this.turn.cache = null;
    this.pruneReplyCache();
  }
  beginTurn(turnId, preview = false) {
    this.cancel();
    if (this.error && !this.ready) return;
    if ((this.enabled || preview) && this.language !== 'off') {
      const external = this.external?.config.enabled === true;
      const native = external ? null : this.native?.(this.language);
      const mode = !preview && native ? this.deliveryMode(native) : 'stream';
      const batch = mode === 'buffered' || mode === 'synchronized';
      const turn = (this.turn = {
        id: turnId,
        language: this.language,
        external,
        native,
        deliveryMode: batch ? mode : 'stream',
        ...(batch && { batch: { text: '', bytes: 0, packets: [], deadline: null } }),
        controller: new AbortController(),
        buffer: new SentenceBuffer(),
        queue: [],
        final: false,
        sequence: 0,
        requestSequence: 0,
        segments: 0,
        started: performance.now(),
        timing: currentResponseTiming(),
        cache: !preview && this.replyCache.limit ? { bytes: 0, packets: [] } : null,
      });
      if (!this.ready && this.ensureReady) {
        // Start beside text generation and give the renderer the turn before a
        // startup failure or a fast provider can publish voice events for it.
        void Promise.resolve().then(async () => {
          if (this.turn !== turn || this.ready || this.prepareController) return;
          try {
            await this.ensureReady();
          } catch {
            // The host handles startup diagnostics and may already have failed this turn.
          }
          if (this.turn === turn && !this.ready && !this.prepareController) {
            // A busy installer or another temporary blocker can make the host
            // decline startup. Complete only this turn's voice path so the next
            // reply can try again without requiring a speaker toggle.
            this.cancel();
            this.emit({ type: 'voice.error', turnId: turn.id, message: VOICE_START_WARNING });
          }
        });
      }
    }
  }
  preview(turnId, text, replyId) {
    if (!this.ready || this.language === 'off')
      throw new Error('No spoken voice is selected for this language.');
    this.beginTurn(turnId, true);
    if (replyId && this.turn) {
      this.turn.replay = true;
      if (this.replyCache.limit) this.turn.cache = { bytes: 0, packets: [] };
    }
    this.onChat({ type: 'turn.delta', turnId, text });
    this.onChat({
      type: 'turn.completed',
      turnId,
      ...(replyId && { replyId }),
    });
  }
  hasCachedReply(id) {
    this.pruneReplyCache();
    return Boolean(this.replyCache.get(id));
  }
  replayCachedReply(turnId, id) {
    this.pruneReplyCache();
    const packets = this.replyCache.get(id);
    if (!packets) return false;
    this.cancel();
    this.turn = {
      id: turnId,
      replyId: id,
      controller: new AbortController(),
      queue: [],
      final: true,
      generated: true,
    };
    for (const [sequence, packet] of packets.entries())
      this.emit({ type: 'voice.audio', turnId, sequence, ...packet });
    this.emit({ type: 'voice.generated', turnId, replay: true });
    return true;
  }
  onChat(event) {
    if (event.type === 'turn.started') {
      this.beginTurn(event.turnId);
    }
    const turn = this.turn;
    if (!turn || turn.id !== event.turnId) return;
    if (['turn.cancelled', 'turn.failed'].includes(event.type)) {
      this.cancel();
      return;
    }
    if (event.type === 'turn.preface') {
      if (
        turn.deliveryMode !== 'stream' ||
        turn.preface ||
        turn.segments >= MAX_VOICE_SEGMENTS ||
        typeof event.text !== 'string' ||
        !event.text.trim() ||
        event.text.length > 240
      )
        return;
      turn.preface = true;
      turn.queue.push({ text: event.text, canSplit: true, preface: true });
      turn.segments++;
      this.pump().catch(() => {});
      return;
    }
    if (event.type === 'turn.delta' || event.type === 'turn.completed') {
      if (turn.final && turn.deliveryMode !== 'stream') return;
      if (event.text && !turn.textReceived) {
        turn.textReceived = true;
        if (turn.timing) markResponseTiming('voice_text', {}, { turn: turn.timing });
      }
      turn.final = event.type === 'turn.completed';
      if (turn.final) turn.replyId = event.replyId;
      if (turn.batch) {
        const text = event.text || '';
        if (turn.batch.text.length + text.length <= MAX_BUFFERED_TEXT) {
          turn.batch.text += text;
          if (!turn.final) return;
          const parts = bufferedSpeech(turn.batch.text, turn.language);
          if (parts) {
            turn.batch.text = '';
            turn.segments = parts.length;
            turn.queue.push(...parts.map((part) => ({ text: part, canSplit: true })));
            this.pump().catch(() => {});
            return;
          }
        }
        this.cancel();
        this.emit({
          type: 'voice.warning',
          turnId: turn.id,
          message: 'This reply is too long to read aloud.',
        });
        return;
      }
      const parts = turn.buffer.push(event.text || '', turn.final);
      if (turn.external && parts.some((text) => text.length > MAX_SPEECH_SENTENCE)) {
        this.cancel();
        this.emit({
          type: 'voice.error',
          message: 'This sentence is too long to read aloud. The full text is still available.',
        });
        return;
      }
      for (const text of parts) {
        const capacity = MAX_VOICE_SEGMENTS - turn.segments;
        const limit = turn.native ? MAX_SPLIT_SPEECH_LENGTH : MAX_SPEECH_SENTENCE;
        const chunks =
          text.length > limit ? splitSpeech(text, MAX_SPLIT_SPEECH_LENGTH, capacity) : [text];
        if (!chunks || chunks.length > capacity) {
          this.cancel();
          this.emit({ type: 'voice.error', message: 'This reply is too long to read aloud.' });
          return;
        }
        turn.segments += chunks.length;
        turn.queue.push(...chunks.map((chunk) => ({ text: chunk, canSplit: true })));
      }
      this.pump().catch(() => {});
    }
  }
  async pump() {
    const queued = this.turn;
    if (queued?.queue.length && !queued.queued) {
      queued.queued = true;
      if (queued.timing)
        markResponseTiming('voice_queued', { cold: this.ready ? 0 : 1 }, { turn: queued.timing });
      if (!this.ready) {
        queued.startupTimer = setTimeout(() => {
          if (this.turn !== queued || this.ready) return;
          if (queued.timing) markResponseTiming('voice_wait_expired', {}, { turn: queued.timing });
          // Keep warming the shared service, but never play an expired reply later.
          this.cancel();
          this.emit({
            type: 'voice.warning',
            turnId: queued.id,
            message: 'Capri’s voice is loading…',
          });
        }, VOICE_START_WAIT_MS);
        queued.startupTimer.unref();
      }
    }
    if (this.running || !this.ready) return;
    this.running = true;
    try {
      while (this.turn) {
        const turn = this.turn;
        const segment = turn.queue.shift();
        if (!segment) {
          if (turn.final && !turn.generated) {
            turn.generated = true;
            const batch = turn.batch;
            turn.batch = null;
            for (const packet of batch?.packets ?? []) {
              if (this.turn !== turn) break;
              this.emit(packet);
            }
            if (this.turn !== turn) continue;
            if (turn.replyId && turn.cache && !turn.languageWarning && !turn.skippedSentence)
              this.replyCache.remember(
                turn.replyId,
                turn.cache,
                this.recentReplyIds?.(this.replyCache.limit),
              );
            turn.cache = null;
            this.emit({
              type: 'voice.generated',
              turnId: turn.id,
              ...(turn.replay && { replay: true }),
            });
          }
          break;
        }
        const { text, canSplit, preface } = segment;
        if (!turn.external && speechLanguageMismatch(text, turn.language)) {
          if (!turn.languageWarning) {
            turn.languageWarning = true;
            this.recordFailure(
              Object.assign(new Error(VOICE_LANGUAGE_WARNING), { code: VOICE_LANGUAGE_MISMATCH }),
              'synthesis',
            );
            this.emit({ type: 'voice.warning', turnId: turn.id, message: VOICE_LANGUAGE_WARNING });
          }
          continue;
        }
        try {
          const started = Date.now();
          if (turn.requestSequence === 0 && turn.timing)
            markResponseTiming(
              'voice_synthesis',
              { speechCharacters: text.length },
              { turn: turn.timing },
            );
          turn.requestId = `${turn.id}:${turn.requestSequence++}`;
          let response;
          if (turn.external) {
            response = await this.external.synthesize({ text, signal: turn.controller.signal });
          } else if (turn.native) {
            const signal = turn.batch
              ? AbortSignal.any([
                  turn.controller.signal,
                  (turn.batch.deadline ??= AbortSignal.timeout(BUFFERED_SYNTHESIS_TIMEOUT_MS)),
                ])
              : turn.controller.signal;
            response = await turn.native.synthesize({ text, signal });
          } else {
            const signal = AbortSignal.any([turn.controller.signal, AbortSignal.timeout(90000)]);
            let endpointPath = this.tokenStreaming ? '/synthesize-stream' : '/synthesize';
            do {
              response = await this.fetchImpl(`${this.url}${endpointPath}`, {
                method: 'POST',
                headers: { ...this.headers(), 'content-type': 'application/json' },
                body: JSON.stringify({ text, language: turn.language, requestId: turn.requestId }),
                redirect: 'error',
                signal,
              });
              if (response.status === 404 && endpointPath === '/synthesize-stream') {
                await response.body?.cancel();
                this.tokenStreaming = false;
                endpointPath = '/synthesize';
                continue;
              }
              if (response.status !== 409) break;
              await response.body?.cancel();
              // Use one deadline for the sentence, including time spent waiting for the worker.
              await delay(50, undefined, { signal });
              signal.throwIfAborted();
            } while (true);
          }
          if (!response.ok) throw await voiceHttpFailure(response);
          if (
            response.headers.get('content-type') !== 'application/octet-stream' ||
            response.headers.get('x-sample-rate') !== '24000'
          )
            throw new Error('Unexpected voice audio format');
          const framing = response.headers.get('x-stream-framing');
          if (framing && (framing !== 'length-prefixed-f32le' || turn.external || turn.native || turn.batch))
            throw new Error('Unexpected voice audio format');
          const streamGroup = framing ? turn.requestId : null;
          let chunkIndex = 0;
          const deliver = (pcm) => {
            if (this.turn !== turn || turn.controller.signal.aborted) return false;
            const index = chunkIndex++;
            if (!index) {
              if (turn.sequence === 0 && turn.timing)
                markResponseTiming(
                  'voice_audio',
                  {
                    requestMs: Date.now() - started,
                    tokenMs: Number(response.headers.get('x-t3-ms')),
                    decoderMs: Number(response.headers.get('x-decoder-ms')),
                    ...(!turn.external && !turn.native && localVoiceMetrics(response.headers)),
                  },
                  { turn: turn.timing },
                );
              this.emit({
                type: 'voice.timing',
                turnId: turn.id,
                sequence: turn.sequence,
                elapsedMs: performance.now() - turn.started,
                requestMs: Date.now() - started,
                tokenMs: Number(response.headers.get('x-t3-ms')),
                decoderMs: Number(response.headers.get('x-decoder-ms')),
              });
            }
            const packet = {
              text, sampleRate: 24000, pcm,
              ...(streamGroup && { streamGroup, streamIndex: index, ...(index && { streamContinuation: true }) }),
            };
            if (!preface) this.replyCache.collect(turn, packet);
            const event = {
              type: 'voice.audio',
              turnId: turn.id,
              sequence: turn.sequence++,
              ...packet,
            };
            if (turn.batch) {
              turn.batch.bytes += pcm.byteLength;
              if (turn.batch.bytes > MAX_BUFFERED_PCM_BYTES) {
                this.cancel();
                this.emit({
                  type: 'voice.warning',
                  turnId: turn.id,
                  message: 'This reply is too long to read aloud.',
                });
                return false;
              }
              turn.batch.packets.push(event);
            } else this.emit(event);
            return true;
          };
          if (framing) await readFramedVoicePcm(response, deliver);
          else deliver(await readVoicePcm(response));
          turn.requestId = null;
        } catch (error) {
          if (this.turn === turn && !turn.controller.signal.aborted) {
            if (
              !turn.external &&
              canSplit &&
              error.code === VOICE_SPEECH_LIMIT &&
              text.length >= MIN_SPEECH_RETRY_LENGTH
            ) {
              // The worker returned no audio for this request. Retry each smaller piece once.
              const chunks = splitSpeech(
                text,
                Math.min(MAX_SPLIT_SPEECH_LENGTH, Math.ceil(text.length / 2)),
                MAX_VOICE_SEGMENTS - turn.segments + 1,
              );
              if (chunks) {
                turn.requestId = null;
                turn.segments += chunks.length - 1;
                turn.queue.unshift(
                  ...chunks.map((chunk) => ({ text: chunk, canSplit: false, preface })),
                );
                continue;
              }
            }
            const failure =
              !turn.external && error.cause?.name === 'TimeoutError' ? error.cause : error;
            this.recordFailure(failure, 'synthesize');
            if (
              !turn.batch &&
              !turn.external &&
              (failure.name === 'TimeoutError' || error.code === VOICE_SPEECH_LIMIT)
            ) {
              // A bad sentence must not discard audio the player has already accepted.
              if (failure.name === 'TimeoutError') await this.cancelRequest(turn);
              else turn.requestId = null;
              if (this.turn !== turn) continue;
              if (turn.skippedSentence) {
                this.turn = null;
                this.emit({ type: 'voice.generated', turnId: turn.id });
              } else {
                turn.skippedSentence = true;
                this.emit({
                  type: 'voice.warning',
                  turnId: turn.id,
                  message: 'This sentence could not be spoken. Voice is still ready.',
                });
              }
              continue;
            }
            this.cancel();
            this.emit({
              type: 'voice.error',
              message: turn.external
                ? error.message
                : 'Capri’s voice is unavailable. Text replies are still available.',
            });
            console.error('Voice request failed:', error.message);
          }
        }
      }
    } finally {
      this.running = false;
    }
  }
}
