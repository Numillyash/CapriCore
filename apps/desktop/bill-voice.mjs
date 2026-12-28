// SPDX-License-Identifier: GPL-3.0-only
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const rate = 24000;
const maxBytes = rate * 2 * 60;
const executable = process.platform === 'win32' && process.env.SystemRoot
  ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : null;
const installed = Boolean(executable && existsSync(executable));

export function billSystemVoice(character, language) {
  return installed && character === 'bill-cipher' && ['ru', 'en'].includes(language);
}

// Keep the script constant. Only base64-encoded JSON goes over stdin, never script or SSML.
const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine())) | ConvertFrom-Json
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$audio = New-Object IO.MemoryStream
try {
  $voices = @($synth.GetInstalledVoices() | Where-Object {
    $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $request.language
  } | Sort-Object { if ($_.VoiceInfo.Gender -eq 'Male') { 0 } else { 1 } })
  if ($voices.Count -eq 0) { exit 23 }
  $synth.SelectVoice($voices[0].VoiceInfo.Name)
  if ($request.text) {
    $synth.Rate = 1
    $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(24000,
      [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
      [System.Speech.AudioFormat.AudioChannel]::Mono)
    $synth.SetOutputToAudioStream($audio, $format)
    $synth.Speak([string]$request.text)
    $audio.WriteTo([Console]::OpenStandardOutput())
  }
} finally {
  $synth.Dispose()
  $audio.Dispose()
}
`;
const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
  Buffer.from(script, 'utf16le').toString('base64')];

async function speak(language, text, signal) {
  const task = exec(executable, args, {
    windowsHide: true, signal, encoding: 'buffer', timeout: 30000, maxBuffer: maxBytes,
  });
  task.child.stdin.on('error', () => {});
  task.child.stdin.end(Buffer.from(JSON.stringify({ language, text })).toString('base64') + '\n');
  return (await task).stdout;
}

// A dry lead, a slowly detuned double and a very short reflection. No persistent audio state.
export function billSpeechPcm(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length % 2 || bytes.length > maxBytes)
    throw Error('Invalid Windows speech audio');
  const count = bytes.length / 2;
  const out = Buffer.alloc(count * 4);
  const read = i => i < 0 ? 0 : bytes.readInt16LE(i * 2) / 32768;
  for (let i = 0; i < count; i++) {
    const index = i - rate * (.024 + .0034 * Math.sin(i * 2 * Math.PI * 1.35 / rate));
    const j = Math.floor(index);
    const double = read(j) + (read(j + 1) - read(j)) * (index - j);
    const x = .8 * read(i) + .28 * double + .1 * read(i - 1656);
    out.writeFloatLE(Math.tanh(1.45 * x) * .94, 4 * i);
  }
  return out;
}

export class BillVoice {
  controller = new AbortController();
  pending = new Set();

  constructor(command = speak) { this.command = command; }

  forLanguage(language) {
    if (!['ru', 'en'].includes(language)) return null;
    return {
      backend: 'bill-sapi',
      identity: () => 'bill-sapi-v1:' + language,
      prepare: ({ signal } = {}) => this.run(language, '', signal),
      synthesize: async ({ text, signal }) => {
        if (typeof text !== 'string' || !text.trim() || text.length > 1200 || text.includes('\0'))
          throw Error('Invalid speech text');
        const pcm = billSpeechPcm(await this.run(language, text, signal));
        return new Response(pcm, { headers: {
          'content-type': 'application/octet-stream', 'x-sample-rate': String(rate),
        } });
      },
    };
  }

  async run(language, text, signal) {
    const lifetime = this.controller.signal;
    const active = signal ? AbortSignal.any([signal, lifetime]) : lifetime;
    active.throwIfAborted();
    const task = this.command(language, text, active);
    this.pending.add(task);
    try {
      const result = await task;
      active.throwIfAborted();
      return result;
    } catch (error) {
      active.throwIfAborted();
      if (error.code === 23) throw Error(language === 'ru'
        ? 'Нет русского голоса Windows SAPI. Установите голос или выберите Voice API.'
        : 'No English Windows SAPI voice. Install one or select Voice API.');
      throw Error(language === 'ru' ? 'Не удалось запустить синтез речи Windows.' : 'Windows speech failed.');
    } finally { this.pending.delete(task); }
  }

  async cancel() {
    this.controller.abort();
    this.controller = new AbortController();
    await Promise.allSettled(this.pending);
  }
}
