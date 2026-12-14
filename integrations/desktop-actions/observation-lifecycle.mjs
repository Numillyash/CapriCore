// SPDX-License-Identifier: GPL-3.0-only
// Owner-session-scoped resident observation lifecycle. No routing, input or fallback.
// The trusted factory owns process creation; it MUST return synchronously, with
// a handle to every spawned child, or throw before any child exists.
// Worker contract: read({signal,stillAllowed}), close(), closed===true ONLY
// after actual process closure. Both operations must be bounded by transport.
// This class does not convert an elapsed timeout into proof of closure.
const keys = ['windowId', 'processId', 'startedAtTicks'];
const reasons = new Set(['age', 'read-limit', 'target-change', 'fault', 'cancel', 'stop', 'worker-closed']);
const error = (code) => Object.assign(new Error(code), { code });
function identityOf(value) {
  if (!value || !keys.every(k => typeof value[k] === 'string' && /^[1-9]\d{0,19}$/u.test(value[k])))
    throw error('OBSERVATION_IDENTITY_INVALID');
  return Object.freeze(Object.fromEntries(keys.map(k => [k, value[k]])));
}
const same = (a, b) => keys.every(k => a[k] === b[k]);
function authorized(callback) {
  try { return callback() === true; } catch { return false; }
}
function checkedPolicy(p) {
  const limits = ['maxAgeMs', 'maxReads', 'faultBaseMs', 'maxBackoffMs', 'historyLimit'];
  if (!p || !limits.every(k => Number.isSafeInteger(p[k]) && p[k] > 0) ||
      p.maxBackoffMs < p.faultBaseMs || p.historyLimit > 256)
    throw error('OBSERVATION_POLICY_INVALID');
  return Object.freeze(Object.fromEntries(limits.map(k => [k, p[k]])));
}
export class ResidentObservationLifecycle {
  #open;
  #now;
  #policy;
  #slot = null;
  #active = null;
  #stopped = false;
  #quarantined = false;
  #generation = 0;
  #failures = 0;
  #retryAt = 0;
  #history = [];
  #counts = { started: 0, accepted: 0, planned: 0, faults: 0, cancelled: 0, closed: 0, unconfirmed: 0 };
  constructor({ open, policy, now = () => performance.now() }) {
    if (typeof open !== 'function' || typeof now !== 'function') throw error('OBSERVATION_FACTORY_INVALID');
    this.#open = open;
    this.#now = now;
    this.#policy = checkedPolicy(policy);
  }
  #note(kind, generation) {
    this.#history.push({ kind, generation, at: this.#now() });
    if (this.#history.length > this.#policy.historyLimit) this.#history.shift();
  }
  status() {
    return { stopped: this.#stopped, quarantined: this.#quarantined,
      inFlight: Boolean(this.#active), generation: this.#generation,
      workerPresent: Boolean(this.#slot), retiring: Boolean(this.#slot?.retirement),
      consecutiveFaults: this.#failures, retryInMs: Math.max(0, this.#retryAt - this.#now()),
      counts: { ...this.#counts }, history: this.#history.map(e => ({ ...e })) };
  }
  #fault(generation) {
    this.#counts.faults++;
    this.#failures = Math.min(53, this.#failures + 1);
    const wait = Math.min(this.#policy.maxBackoffMs, this.#policy.faultBaseMs * 2 ** (this.#failures - 1));
    this.#retryAt = this.#now() + wait;
    this.#note('fault', generation);
  }
  async #retire(slot, reason) {
    if (!slot) return;
    if (!reasons.has(reason)) throw error('OBSERVATION_RETIRE_REASON');
    if (!slot.retirement) {
      this.#note(reason, slot.generation);
      // Publish the retirement promise before calling the external transport.
      slot.retirement = Promise.resolve().then(async () => {
        try {
          await slot.worker.close();
          if (slot.worker.closed !== true) throw error('OBSERVATION_CLOSE_UNCONFIRMED');
          if (this.#slot === slot) this.#slot = null;
          this.#counts.closed++;
          this.#note('closed', slot.generation);
        } catch {
          this.#quarantined = true;
          this.#counts.unconfirmed++;
          this.#note('unconfirmed-close', slot.generation);
          throw error('OBSERVATION_CLOSE_UNCONFIRMED');
        }
      });
    }
    await slot.retirement;
  }
  // Terminal for this owner session. A new manager must not be constructed by
  // its owner until this one confirms closure. Revocation is synchronous.
  async stop() {
    this.#stopped = true;
    this.#active?.controller.abort(error('OBSERVATION_STOPPED'));
    await this.#retire(this.#slot, 'stop');
  }
  // Returns an observation candidate, NOT a permission or lease for input.
  // identity and stillAllowed must come from the trusted host; the caller must
  // separately establish current foreground and verify again before publication.
  async read({ identity, stillAllowed, signal } = {}) {
    const target = identityOf(identity);
    if (typeof stillAllowed !== 'function') throw error('OBSERVATION_AUTH_REQUIRED');
    signal?.throwIfAborted();
    if (this.#stopped || this.#quarantined || !authorized(stillAllowed))
      throw error('OBSERVATION_UNAVAILABLE');
    if (this.#active) throw error('OBSERVATION_BUSY');
    if (this.#now() < this.#retryAt) throw error('OBSERVATION_BACKOFF');
    const controller = new AbortController();
    const combined = AbortSignal.any([controller.signal, ...(signal ? [signal] : [])]);
    const operation = { controller };
    this.#active = operation;
    const mayRead = () => !this.#stopped && !this.#quarantined &&
      !combined.aborted && authorized(stillAllowed);
    const check = () => {
      combined.throwIfAborted();
      if (!mayRead()) throw error('OBSERVATION_REVOKED');
    };
    try {
      check();
      let slot = this.#slot;
      if (slot?.worker.closed === true) {
        this.#fault(slot.generation);
        await this.#retire(slot, 'worker-closed');
        // Unexpected exit between requests is a fault, not a planned rotation.
        throw error('OBSERVATION_WORKER_LOST');
      }
      if (slot) {
        const reason = !same(slot.identity, target) ? 'target-change'
          : this.#now() - slot.openedAt >= this.#policy.maxAgeMs ? 'age'
          : slot.reads >= this.#policy.maxReads ? 'read-limit' : null;
        if (reason) {
          this.#counts.planned++;
          await this.#retire(slot, reason);
          slot = null;
        }
      }
      check();
      if (!slot) {
        const generation = ++this.#generation;
        const worker = this.#open({ identity: target, generation });
        // The factory contract is essential: do not call an async factory that
        // could create an untracked process after returning a promise.
        if (!worker || typeof worker.read !== 'function' || typeof worker.close !== 'function' ||
            typeof worker.closed !== 'boolean') {
          this.#quarantined = true;
          this.#note('invalid-factory', generation);
          throw error('OBSERVATION_FACTORY_INVALID');
        }
        slot = { worker, generation, identity: target, openedAt: this.#now(), reads: 0, retirement: null };
        this.#slot = slot;
        this.#counts.started++;
        this.#note('started', generation);
      }
      check();
      slot.reads++;
      const value = await slot.worker.read({ signal: combined, stillAllowed: mayRead });
      check();
      if (this.#slot !== slot || slot.worker.closed || !value || value.ok !== true ||
          !same(value, target) || !Array.isArray(value.untrustedControls))
        throw error('OBSERVATION_REPLY_INVALID');
      this.#counts.accepted++;
      this.#failures = 0;
      this.#retryAt = 0;
      return value;
    } catch (e) {
      const cancelled = combined.aborted || this.#stopped || !authorized(stillAllowed);
      if (cancelled) {
        this.#counts.cancelled++;
        this.#note('cancelled', this.#generation);
      } else if (!this.#quarantined && e?.code !== 'OBSERVATION_WORKER_LOST') {
        this.#fault(this.#generation);
      }
      await this.#retire(this.#slot, cancelled ? 'cancel' : 'fault');
      // Never retry or silently fall back in the same logical read.
      if (cancelled) throw error('OBSERVATION_CANCELLED');
      if (this.#quarantined) throw error('OBSERVATION_UNAVAILABLE');
      throw error('OBSERVATION_READ_FAILED');
    } finally {
      if (this.#active === operation) this.#active = null;
    }
  }
}
