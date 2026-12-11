import { existsSync, readFileSync } from 'node:fs';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { writeJsonAtomic } from '../../packages/runtime/src/atomic-json.mjs';
import { historyAttachments } from './attachment-history.mjs';
import { webSources } from './web-sources.mjs';
import { PRIVATE_STORAGE_OVERHEAD, isLegacySealed } from './legacy-private-storage.mjs';
export { writeJsonAtomic };

const MAX_MESSAGES = 200;
const MAX_TEXT = 65536;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const HISTORY_HEAD = '{"schemaVersion":1,"messages":[';
const HISTORY_TAIL = ']}\n';
const RESET_PENDING_HEAD = '{"schemaVersion":1,"gatewayResetPending":true,"messages":[';
const records = new WeakMap();
const SAVE_WARNING =
  'The conversation is available now, but its local transcript could not be saved.';
const validAvatar = (value) =>
  value &&
  ['id', 'pose', 'expression'].every(
    (key) => typeof value[key] === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(value[key]),
  );

function canonicalMessage(message) {
  const result = { ...message };
  delete result.attachments;
  delete result.webSources;
  const sources = message.role === 'assistant' ? webSources(message.webSources) : [];
  if (sources.length) result.webSources = sources;
  const attachments = message.role === 'user' ? historyAttachments(message.attachments) : [];
  if (attachments.length) result.attachments = attachments;
  return result;
}
const attachmentIds = (messages) =>
  messages.flatMap((message) => (message.attachments ?? []).map(({ id }) => id)).join(',');

function record(message) {
  if (!records.has(message)) {
    const text = JSON.stringify(message);
    records.set(message, { text, bytes: Buffer.byteLength(text) });
  }
  return records.get(message);
}

function boundedHistory(messages) {
  let bytes = HISTORY_HEAD.length + HISTORY_TAIL.length + Math.max(0, messages.length - 1);
  for (const message of messages) bytes += record(message).bytes;
  let first = 0;
  while (bytes > MAX_FILE_BYTES && messages.length - first > 2)
    bytes -= record(messages[first++]).bytes + 1;
  return first ? messages.slice(first) : messages;
}

async function writeTranscript(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  const handle = await open(temporary, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(text, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

function validMessage(message) {
  return (
    message &&
    ['user', 'assistant'].includes(message.role) &&
    typeof message.id === 'string' &&
    message.id.length < 100 &&
    typeof message.turnId === 'string' &&
    message.turnId.length < 80 &&
    typeof message.text === 'string' &&
    message.text.length <= MAX_TEXT &&
    typeof message.createdAt === 'string' &&
    ['complete', 'streaming', 'interrupted', 'error'].includes(message.status) &&
    (message.contextExcluded === undefined || message.contextExcluded === true) &&
    (message.avatar === undefined || (message.role === 'assistant' && validAvatar(message.avatar)))
  );
}

export class TranscriptStore {
  constructor(file, { privacy, character, write = writeTranscript } = {}) {
    this.file = file;
    this.privacy = privacy;
    this.character = character;
    this.write = write;
    this.messages = [];
    this.committedMessages = this.messages;
    this.revision = 0;
    this.committedRevision = 0;
    this.attachmentRevision = 0;
    this.prunedAttachmentRevision = 0;
    this.warning = null;
    this.restoreFailed = false;
    this.gatewayResetPending = false;
    if (!existsSync(file)) return;
    try {
      let bytes = readFileSync(file);
      if (bytes.length > MAX_FILE_BYTES + PRIVATE_STORAGE_OVERHEAD)
        throw new Error('Transcript exceeds limit');
      if (isLegacySealed(bytes)) {
        if (!privacy) throw new Error('Legacy transcript key is unavailable');
        bytes = privacy.open(bytes, 'transcript');
      }
      if (bytes.length > MAX_FILE_BYTES) throw new Error('Transcript exceeds limit');
      const saved = JSON.parse(bytes.toString('utf8'));
      if (
        saved.schemaVersion !== 1 ||
        (saved.gatewayResetPending !== undefined && saved.gatewayResetPending !== true) ||
        !Array.isArray(saved.messages) ||
        !saved.messages.every(validMessage)
      )
        throw new Error('Invalid transcript');
      this.messages = saved.messages.slice(-MAX_MESSAGES).map((message) => ({
        ...canonicalMessage(message),
        status: message.status === 'streaming' ? 'interrupted' : message.status,
      }));
      for (const message of this.messages) record(message);
      this.committedMessages = this.messages;
      this.gatewayResetPending = saved.gatewayResetPending === true;
    } catch {
      // New messages must not replace recoverable history after an unreadable
      // file, wrong key or authentication failure. Only explicit clearing may.
      this.restoreFailed = true;
      this.warning =
        'The local transcript could not be restored. Capri’s shared memory is still available.';
    }
  }

  snapshot() {
    return structuredClone(this.messages.map(({ contextExcluded, ...message }) => message));
  }

  // The visible journal survives a logical new conversation. Only the host
  // may persist the exclusion marker; it is not exposed in renderer snapshots.
  contextSnapshot() {
    return structuredClone(this.messages.filter((message) => !message.contextExcluded));
  }

  excludeContext({ gatewayReset = false } = {}) {
    if (this.restoreFailed || this.clearing || this.contextResetting || this.gatewayResetPending)
      return Promise.resolve(false);
    return (this.contextResetting = this.excludeContextPending(gatewayReset === true));
  }

  async excludeContextPending(gatewayReset) {
    try {
      await this.pending;
      const messages = this.messages.map((message) => ({ ...message, contextExcluded: true }));
      // Do not prune archived messages merely to fit the new markers.
      const text =
        (gatewayReset ? RESET_PENDING_HEAD : HISTORY_HEAD) +
        messages.map((message) => record(message).text).join(',') +
        HISTORY_TAIL;
      if (Buffer.byteLength(text) > MAX_FILE_BYTES) return false;
      await this.write(this.file, text);
      this.gatewayResetPending = gatewayReset;
      this.messages = this.committedMessages = messages;
      this.committedRevision = ++this.revision;
      this.warning = null;
      if (this.attachmentRevision > this.prunedAttachmentRevision) {
        this.prunedAttachmentRevision = this.revision;
        this.attachmentsChanged();
      }
      return true;
    } catch {
      this.warning = SAVE_WARNING;
      return false;
    } finally {
      this.contextResetting = null;
    }
  }

  /** Finish an already persisted logical reset. The trusted callback must
   * confirm the native gateway reset; no new turns may enter either store
   * until the pending marker has been durably removed. Safe to resume after
   * a crash because no new transcript turns are admitted while pending. */
  finishGatewayReset(reset) {
    if (this.restoreFailed || this.clearing || this.contextResetting || typeof reset !== 'function')
      return Promise.resolve(false);
    if (!this.gatewayResetPending) return Promise.resolve(true);
    return (this.contextResetting = this.finishGatewayResetPending(reset));
  }

  async finishGatewayResetPending(reset) {
    try {
      await this.pending;
      if ((await reset()) !== true) return false;
      const text =
        HISTORY_HEAD +
        this.messages.map((message) => record(message).text).join(',') +
        HISTORY_TAIL;
      await this.write(this.file, text);
      this.gatewayResetPending = false;
      this.warning = null;
      return true;
    } catch {
      this.warning = 'Conversation reset is incomplete. Reconnect before sending a new message.';
      return false;
    } finally {
      this.contextResetting = null;
    }
  }

  get count() {
    return this.messages.length;
  }

  // Keep the images needed by either the current view or the journal on disk.
  retainedAttachmentReferences() {
    if (this.committedMessages === this.messages) return this.messages;
    return [...this.committedMessages, ...this.messages];
  }

  flush() {
    if (this.contextResetting) return this.contextResetting;
    if (this.clearing)
      return this.clearing.then(
        () => true,
        () => false,
      );
    if (this.restoreFailed) return Promise.resolve(false);
    if (this.committedRevision === this.revision) return Promise.resolve(true);
    return (this.pending ??= this.writePending());
  }

  async writePending() {
    // Let chat publish its first UI event and dispatch the model before writing.
    await setImmediate();
    try {
      while (this.committedRevision < this.revision) {
        const { revision, messages } = this;
        const text =
          HISTORY_HEAD + messages.map((message) => record(message).text).join(',') + HISTORY_TAIL;
        try {
          await this.write(this.file, text);
        } catch {
          this.warning = SAVE_WARNING;
          if (revision === this.revision) return false;
          continue;
        }
        this.committedMessages = messages;
        this.committedRevision = revision;
        this.warning = null;
        if (
          this.attachmentRevision > this.prunedAttachmentRevision &&
          this.attachmentRevision <= revision
        ) {
          this.prunedAttachmentRevision = revision;
          this.attachmentsChanged();
        }
      }
      return true;
    } finally {
      this.pending = null;
    }
  }

  clear() {
    if (this.contextResetting || this.gatewayResetPending)
      throw new Error('The conversation context reset must be completed first.');
    return (this.clearing ??= this.clearPending());
  }

  async clearPending() {
    try {
      await this.pending;
      await this.write(this.file, HISTORY_HEAD + HISTORY_TAIL);
      this.messages = this.committedMessages = [];
      this.committedRevision = ++this.revision;
      this.prunedAttachmentRevision = this.revision;
      this.warning = null;
      this.restoreFailed = false;
      this.attachmentsChanged();
    } finally {
      this.clearing = null;
    }
  }

  attachmentsChanged() {
    try {
      this.onAttachmentsChanged?.();
    } catch {
      // Attachment retention is best-effort after the transcript is durable.
    }
  }

  put(message) {
    return this.putMany([message]);
  }

  putMany(entries) {
    if (this.clearing || this.contextResetting || this.gatewayResetPending)
      throw new Error('The conversation is being cleared or reset.');
    if (!entries.every(validMessage)) throw new Error('Invalid transcript entry');
    const messages = this.messages.slice();
    for (let message of entries) {
      if (this.character && message.role === 'assistant')
        message = {
          ...message,
          characterId: this.character.id,
          characterName: this.character.name,
        };
      const index = messages.findIndex((item) => item.id === message.id);
      // Only excludeContext may mark a message; updates cannot resurrect an
      // archived row or mark a new row excluded through a caller-supplied flag.
      const { contextExcluded: _excluded, ...visible } = message;
      const next = canonicalMessage(visible);
      if (index >= 0) {
        if (messages[index].contextExcluded) next.contextExcluded = true;
        messages[index] = next;
      } else messages.push(next);
    }
    // Bound total history as well as each message; this is a display journal,
    // never an additional prompt/history replay into OpenClaw.
    const bounded = boundedHistory(messages.slice(-MAX_MESSAGES));
    this.revision++;
    if (attachmentIds(this.messages) !== attachmentIds(bounded))
      this.attachmentRevision = this.revision;
    this.messages = bounded;
    return this.flush();
  }
}
