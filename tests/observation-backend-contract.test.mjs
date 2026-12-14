// SPDX-License-Identifier: GPL-3.0-only
// AD-1.0: exercise real host observe with in-memory bridge/vision/adapter fixtures.
// No OS windows, native actions, model or network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ComputerControl } from '../apps/desktop/computer-control.mjs';

const geometry = { x: 100, y: 200, width: 400, height: 300 };
const display = { x: 0, y: 0, width: 1920, height: 1080 };
function snapshot(overrides = {}) {
  return {
    ok: true, windowId: '123', processId: '456', startedAtTicks: '789',
    untrustedTitle: 'Synthetic window', executable: 'C:/Fixture/Fixture.exe',
    applicationKind: null, modal: false, fullscreen: false,
    controlsTruncated: false, ...geometry, displayBounds: { ...display },
    desktopSurfaces: [],
    untrustedControls: [{
      id: 'fixture-control', type: 'ControlType.Edit', untrustedName: 'Draft',
      untrustedValue: 'fixture-value', editable: true, x: 120, y: 240,
      bounds: { x: 110, y: 230, width: 100, height: 30 },
    }],
    ...overrides,
  };
}
function fixture({ reads, adapter, vision = false, duringRead } = {}) {
  const state = { allowed: true, owner: true, turn: 'owner-1', calls: [], order: [],
    captured: 0, described: 0 };
  const control = new ComputerControl({
    allowed: () => state.allowed,
    canStart: () => state.owner,
    currentTurn: () => state.turn,
    bridge: async (command, options) => {
      assert.deepEqual(command, { action: 'computer_state' });
      assert(options.signal);
      options.signal.throwIfAborted();
      const index = state.calls.length;
      state.calls.push(command.action);
      state.order.push('state');
      await duringRead?.(index, state, control, options);
      return structuredClone(reads?.[index] ?? snapshot());
    },
    visionAvailable: () => vision,
    capture: async ({ displayWindow, signal }) => {
      assert.equal(displayWindow, '123');
      signal.throwIfAborted();
      state.captured++;
      state.order.push('capture');
      return { png: Buffer.from('synthetic'), width: 192, height: 108, bounds: { ...display } };
    },
    describe: async () => {
      state.described++;
      state.order.push('describe');
      return { summary: 'Synthetic vision', targets: [] };
    },
    ...(adapter && { applicationAdapter: {
      observe: async (value, signal) => {
        state.order.push('adapter');
        return adapter(value, signal, state, control);
      },
    } }),
    registerEscape: () => true,
    unregisterEscape: () => {},
    showBorder: async () => {},
    hideBorder: () => {},
  });
  return { state, control };
}
async function withSession(options, fn) {
  const { state, control } = fixture(options);
  try {
    await control.begin('Observe the synthetic fixture');
    return await fn(control, state);
  } finally {
    await control.stop();
  }
}
const observe = (control, signal) => control.execute({ action: 'observe', vision: false }, signal);
const changed = { code: 'COMPUTER_OBSERVATION_CHANGED' };

test('legacy observe without vision performs two independent state reads and publishes the second', async () => {
  const after = snapshot({ untrustedControls: [{
    id: 'new-native-id', type: 'ControlType.Button', untrustedName: 'Updated',
    clickKind: 'control', x: 130, y: 240,
  }] });
  await withSession({ reads: [snapshot(), after] }, async (control, state) => {
    const result = await observe(control);
    assert.deepEqual(state.calls, ['computer_state', 'computer_state']);
    assert.equal(state.captured, 0);
    assert.equal(result.visionStatus, 'not_requested');
    assert.equal(result.targets[0].untrustedLabel, 'Updated');
    assert.equal(control.session.target.targets.get(result.targets[0].targetId).nativeId, 'new-native-id');
    assert.equal(control.session.target.observationId, result.observationId);
  });
});

test('each successful observe creates a new observation capability rather than recycling an old target', async () => {
  await withSession({}, async (control, state) => {
    const a = await observe(control);
    const b = await observe(control);
    assert.notEqual(a.observationId, b.observationId);
    assert.notEqual(a.targets[0].targetId, b.targets[0].targetId);
    assert.equal(control.session.target.targets.has(a.targets[0].targetId), false);
    assert.equal(state.calls.length, 4);
  });
});

test('nonempty adapter result adds a third state check; empty result adds none', async () => {
  for (const application of [{ kind: 'fixture' }, null]) {
    await withSession({ adapter: async (value) => {
      assert.equal(value.windowId, '123');
      return application;
    } }, async (control, state) => {
      const result = await observe(control);
      assert.deepEqual(state.order, application
        ? ['state', 'state', 'adapter', 'state']
        : ['state', 'state', 'adapter']);
      assert.deepEqual(result.application, application ?? undefined);
    });
  }
});

for (const [field, value] of [['windowId', '124'], ['processId', '457'], ['startedAtTicks', '790']]) {
  test('legacy second state rejects changed ' + field + ' and clears a previous target', async () => {
    await withSession({ reads: [snapshot(), snapshot(), snapshot(), snapshot({ [field]: value })] },
      async (control, state) => {
        await observe(control);
        assert(control.session.target);
        await assert.rejects(observe(control), changed);
        assert.equal(control.session.target, null);
        assert.equal(state.calls.length, 4);
      });
  });
}

for (const [field, value] of [['windowId', '124'], ['startedAtTicks', '790']]) {
  test('legacy third state rejects changed ' + field + ' after adapter', async () => {
    await withSession({ adapter: async () => ({ kind: 'fixture' }),
      reads: [snapshot(), snapshot(), snapshot({ [field]: value })] }, async (control, state) => {
      await assert.rejects(observe(control), changed);
      assert.equal(state.calls.length, 3);
      assert.equal(control.session.target, null);
    });
  });
}

for (const [name, after] of [
  ['window resize', snapshot({ width: 401 })],
  ['display bounds mismatch', snapshot({ displayBounds: { ...display, x: -1920 } })],
]) {
  test('vision is discarded on ' + name + ' while fresh native controls remain', async () => {
    await withSession({ vision: true, reads: [snapshot(), after] }, async (control, state) => {
      const result = await control.execute({ action: 'observe' });
      assert.deepEqual(state.order, ['state', 'capture', 'describe', 'state']);
      assert.equal(result.visionStatus, 'unavailable');
      assert.equal(result.screenAvailable, false);
      assert.equal(result.scene, null);
      assert.equal(result.targets[0].untrustedLabel, 'Draft');
    });
  });
}

test('permission denied before dispatch makes no bridge call', async () => {
  const { control, state } = fixture();
  state.allowed = false;
  try {
    await assert.rejects(control.begin('Observe the synthetic fixture'), /Full computer access/);
    assert.equal(state.calls.length, 0);
    assert.equal(control.session, null);
  } finally { await control.stop(); }
});

test('revocation during second read prevents publishing any target', async () => {
  await withSession({ duringRead: (index, state) => {
    if (index === 1) state.allowed = false;
  } }, async (control, state) => {
    await assert.rejects(observe(control), /Computer control is stopped/);
    assert.equal(state.calls.length, 2);
    assert.equal(control.session, null);
  });
});

test('abort during first read stops before the second state and does not publish', async () => {
  const owner = new AbortController();
  await withSession({ duringRead: (index) => {
    if (index === 0) owner.abort(new Error('fixture cancellation'));
  } }, async (control, state) => {
    await assert.rejects(observe(control, owner.signal), /fixture cancellation/);
    assert.equal(state.calls.length, 1);
    assert.equal(control.session.target, null);
  });
});

test('native read failure is returned without implicit retries or legacy action dispatch', async () => {
  const error = Object.assign(new Error('fixture native failure'), { code: 'COMPUTER_APPLICATION_UNAVAILABLE' });
  await withSession({ duringRead: (index) => { if (index === 1) throw error; } },
    async (control, state) => {
      await assert.rejects(observe(control), { code: error.code });
      assert.equal(state.calls.length, 2);
      assert.equal(control.session.target, null);
    });
});

test('owner turn change before second result denies observation publication', async () => {
  await withSession({ duringRead: (index, state) => { if (index === 1) state.turn = 'owner-2'; } },
    async (control, state) => {
      await assert.rejects(observe(control), /Computer control is stopped/);
      assert.equal(state.calls.length, 2);
      assert.equal(control.session, null);
    });
});

// Previously reproduced AD-1.0 gaps: required for every backend.
test('third state must independently verify processId', async () => {
  await withSession({ adapter: async () => ({ kind: 'fixture' }),
    reads: [snapshot(), snapshot(), snapshot({ processId: '457' })] }, async (control) => {
    await assert.rejects(observe(control), changed);
    assert.equal(control.session.target, null);
  });
});
test('revocation during adapter must prevent publication after final state', async () => {
  await withSession({ adapter: async (_value, _signal, state) => {
    state.allowed = false;
    return { kind: 'fixture' };
  } }, async (control) => {
    await assert.rejects(observe(control));
    assert(!control.session?.target);
  });
});
test('abort during third read must prevent publication', async () => {
  const owner = new AbortController();
  await withSession({ adapter: async () => ({ kind: 'fixture' }), duringRead: (index) => {
    if (index === 2) owner.abort(new Error('fixture cancellation'));
  } }, async (control) => {
    await assert.rejects(observe(control, owner.signal));
    assert(!control.session?.target);
  });
});

test('revocation during a nonempty adapter prevents dispatch of the third read', async () => {
  await withSession({ adapter: async (_value, _signal, state) => {
    state.allowed = false;
    return { kind: 'fixture' };
  } }, async (control, state) => {
    await assert.rejects(observe(control), /Computer control is stopped/);
    assert.equal(state.calls.length, 2);
    assert.equal(control.session, null);
  });
});

for (const kind of ['revoke', 'owner-change', 'abort']) {
  test('empty adapter cannot bypass final ' + kind + ' check', async () => {
    const owner = new AbortController();
    await withSession({ adapter: async (_value, _signal, state) => {
      if (kind === 'revoke') state.allowed = false;
      if (kind === 'owner-change') state.turn = 'owner-2';
      if (kind === 'abort') owner.abort(new Error('fixture cancellation'));
      return null;
    } }, async (control, state) => {
      await assert.rejects(observe(control, owner.signal),
        kind === 'abort' ? /fixture cancellation/ : /Computer control is stopped/);
      assert.equal(state.calls.length, 2);
      assert(!control.session?.target);
    });
  });
}
for (const kind of ['revoke', 'owner-change']) {
  test('third read cannot publish after ' + kind, async () => {
    await withSession({ adapter: async () => ({ kind: 'fixture' }),
      duringRead: (index, state) => {
        if (index === 2) {
          if (kind === 'revoke') state.allowed = false;
          else state.turn = 'owner-2';
        }
      } }, async (control, state) => {
      await assert.rejects(observe(control), /Computer control is stopped/);
      assert.equal(state.calls.length, 3);
      assert.equal(control.session, null);
    });
  });
}
for (const [name, live] of [
  ['window resize', snapshot({ width: 401 })],
  ['display move', snapshot({ displayBounds: { ...display, x: -1920 } })],
  ['missing display bounds', snapshot({ displayBounds: undefined })],
]) {
  test('third read denies stale geometry after adapter: ' + name, async () => {
    await withSession({ adapter: async () => ({ kind: 'fixture' }), vision: true,
      reads: [snapshot(), snapshot(), live] }, async (control, state) => {
      await assert.rejects(control.execute({ action: 'observe' }), changed);
      assert.equal(state.calls.length, 3);
      assert.equal(control.session.target, null);
    });
  });
}
