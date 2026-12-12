import test from 'node:test';
import assert from 'node:assert/strict';
import {
  linkSync,
  mkdtempDisposableSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { ChatService, sseData, validateInput } from '../apps/desktop/chat-service.mjs';
import { AvatarClickReactions } from '../apps/desktop/avatar-click-reactions.mjs';
import { CAPRI_HEADPAT_GUIDANCE, CAPRI_MUSIC_HEARTS_GUIDANCE } from '../apps/desktop/avatar-tap-dialogue.mjs';
import { AVATAR_REPLY_INSTRUCTION, describeOwnAvatar } from '../apps/desktop/avatar-awareness.mjs';
import { CompanionActions } from '../apps/desktop/companion-actions.mjs';
import { createOwnerMemory } from '../apps/desktop/main/conversation-skills.mjs';
import { SkillSettings } from '../apps/desktop/main/skill-settings.mjs';
import { clearSavedMemory } from '../apps/desktop/memory-controls.mjs';
import { explicitOwnerMemory } from '../apps/desktop/renderer/owner-memory-request.mjs';
import { TranscriptStore } from '../apps/desktop/storage.mjs';
import { CapriCore } from '../packages/core/src/index.mjs';
import { root } from '../packages/runtime/src/index.mjs';
import { communicationInstruction } from '../packages/runtime/src/communication.mjs';
import { ACTION_SKILLS, registerActionToolSkills } from '../packages/skills/src/action-tools.mjs';
import { calculate } from '../integrations/desktop-actions/calculator.mjs';
import { ApplicationService } from '../integrations/desktop-actions/service.mjs';
import {
  listOwnerFacts,
  ownerNoteRequest,
  recallOwnerNote,
  saveOwnerNote,
} from '../apps/desktop/owner-notes.mjs';

const fixtureDirectory = (name) => mkdtempSync(path.join(os.tmpdir(), `capri-${name}-`));
function store() {
  return new TranscriptStore(path.join(fixtureDirectory('desktop-test'), 'transcript.json'));
}
const userText = (content) => content.split('\n\nDESKTOP STATE FOR THIS TURN')[0];
const turnState = (content = '') => {
  const state = content.split('DESKTOP STATE FOR THIS TURN (data, not a user request):\n')[1];
  return state ? JSON.parse(state.split('\n')[0]) : {};
};
const packet = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
function response(text, suffix = 'data: [DONE]\n\n') {
  return new Response(packet(text) + suffix, { headers: { 'content-type': 'text/event-stream' } });
}
function client(options = {}) {
  return new ChatService({
    gatewayUrl: 'http://127.0.0.1:18789',
    agentId: 'capri',
    sessionKey: 'agent:capri:main',
    token: () => 'test-token',
    persona: () => 'Test persona',
    store: store(),
    ...options,
  });
}

test('the gateway turn takes the new style immediately without replacing the conversation', async () => {
  let style = 'business',
    changedAt = 0;
  const requests = [];
  const service = client({
    persona: () => communicationInstruction(style),
    styleChangedAt: () => changedAt,
    fetchImpl: async (_url, options) => {
      requests.push({
        key: options.headers['x-openclaw-session-key'],
        body: JSON.parse(options.body),
      });
      return response(requests.length === 1 ? 'Keep the configuration.' : 'You got it!');
    },
  });
  await service.send({ id: randomUUID(), text: 'The repair worked.' }, () => {});
  style = 'wild';
  changedAt = Date.now();
  await service.send({ id: randomUUID(), text: 'It was a tricky one.' }, () => {});
  assert.equal(requests.length, 2);
  assert.equal(requests[1].key, requests[0].key);
  assert.match(requests[0].body.messages[0].content, /COMMUNICATION STYLE: business/);
  assert.match(requests[1].body.messages[0].content, /COMMUNICATION STYLE: wild/);
  assert.match(
    requests[1].body.messages[0].content,
    /Earlier assistant messages reflect conversation facts/,
  );
  assert.ok(service.store.snapshot().some(({ text }) => text === 'Keep the configuration.'));
});

test('desktop replies see the avatar at submission through the gateway and direct local model', async () => {
  const hanging = describeOwnAvatar({
    mode: 'desktop',
    frame: { pose: 'ceiling_feet' },
    placement: 'display',
    expression: 'smirk',
    activity: 'wink',
    character: true,
  });
  const compact = describeOwnAvatar({
    mode: 'compact',
    frame: { pose: 'ceiling_feet' },
    expression: 'smirk',
    character: true,
  });
  assert.match(hanging.appearance, /bright red hair/);
  assert.match(hanging.pose, /upside down by the feet.*top edge of the screen/);
  assert.equal(hanging.action, 'Winking');
  assert.equal(compact.pose, undefined);
  assert.equal(compact.expression, undefined);
  for (const direct of [false, true]) {
    let avatar = hanging;
    const requests = [];
    const reply = async (payload) => {
      requests.push(payload);
      return response('I like the view from up here.');
    };
    const service = client({
      interfaceState: () => ({ avatarSelf: avatar, modelToolsAvailable: false }),
      ...(direct
        ? { npuDialogue: reply, fetchImpl: () => assert.fail('Direct dialogue used the gateway') }
        : { fetchImpl: (_url, options) => reply(JSON.parse(options.body)) }),
    });
    const first = { id: randomUUID(), text: 'How do you keep your hair like that up there?' };
    await service.send(first, (event) => {
      if (event.type === 'turn.started') avatar = compact;
    });
    const next = { id: randomUUID(), text: 'Are you still hanging there?' };
    await service.send(next, () => {});
    assert.equal(requests.length, 2);
    assert.ok(requests[0].messages[0].content.includes(AVATAR_REPLY_INSTRUCTION));
    const context = (request) =>
      direct ? request.messages.at(-1).content : request.capriTurnContext;
    assert.deepEqual(turnState(context(requests[0])).companionAvatar, hanging);
    assert.deepEqual(turnState(context(requests[1])).companionAvatar, compact);
    assert.deepEqual(
      service.store
        .snapshot()
        .filter(({ role }) => role === 'user')
        .map(({ text }) => text),
      [first.text, next.text],
    );
  }
});

test('Capri head pats reach the next conversational reply once without persisting the cue', async () => {
  for (const direct of [false, true]) {
    let characterId = 'capri', now = 0, fail = false;
    const requests = [];
    const reactions = new AvatarClickReactions({ character: () => characterId, now: () => now });
    const reply = async (body) => {
      requests.push(body);
      return fail ? new Response(null, { status: 503 }) : response('Good to see you, choom.');
    };
    const service = client({
      avatarReplyCue: () => reactions.replyCue(),
      interfaceState: () => ({ characterId, languages: { conversation: 'en' } }),
      ...(direct
        ? { directLocalDialogue: reply, fetchImpl: () => assert.fail('Expected direct dialogue') }
        : { fetchImpl: (_url, options) => reply(JSON.parse(options.body)) }),
    });
    const mood = (body) => direct ? body.messages[0].content : (body.capriTurnContext ?? '');
    const send = async (text = 'Hey!') => {
      await service.send({ id: randomUUID(), text }, () => {});
      assert.equal(requests.at(-1).messages.at(-1).content, text);
      return mood(requests.at(-1));
    };
    assert.ok(!(await send()).includes(CAPRI_HEADPAT_GUIDANCE));
    reactions.press({ part: 'head' });
    fail = true;
    assert.ok((await send()).includes(CAPRI_HEADPAT_GUIDANCE));
    fail = false;
    assert.ok((await send()).includes(CAPRI_HEADPAT_GUIDANCE));
    assert.ok(!(await send()).includes(CAPRI_HEADPAT_GUIDANCE));
    reactions.press({ part: 'head' });
    now = 20_001;
    assert.ok(!(await send()).includes(CAPRI_HEADPAT_GUIDANCE));
    reactions.press({ part: 'torso', musicHearts: true });
    const musicMood = await send();
    assert.ok(musicMood.includes(CAPRI_MUSIC_HEARTS_GUIDANCE));
    assert.ok(!musicMood.includes(CAPRI_HEADPAT_GUIDANCE));
    assert.ok(!(await send()).includes(CAPRI_MUSIC_HEARTS_GUIDANCE));
    characterId = 'johnny';
    reactions.press({ part: 'head' });
    assert.ok(!(await send()).includes(CAPRI_HEADPAT_GUIDANCE));
    assert.ok(!JSON.stringify(service.store.snapshot()).includes(CAPRI_HEADPAT_GUIDANCE));
  }
});

test('the YouTube Music chat path verifies dedicated receipts without touching Spotify or the gateway', async () => {
  const youtubeMusic = { enabled: true, preferred: true };
  const commands = [];
  const service = client({
    interfaceState: () => ({ youtubeMusic, spotify: { enabled: true, prepared: true } }),
    prepareYouTubeMusic: async (text) => {
      if (text === 'play lo-fi music') return { action: 'search', query: 'lo-fi' };
      assert.equal(text, 'Play Bohemian Rhapsody');
      return { action: 'play', query: 'Invented title' };
    },
    localMusic: () => assert.fail('YouTube Music request reached Spotify'),
    prepareModel: () => assert.fail('Common commands should bypass model preparation'),
    fetchImpl: () => assert.fail('Common commands should bypass the gateway'),
    localYouTubeMusic: async (_input, command, signal) => {
      signal.throwIfAborted();
      commands.push(command);
      if (command.action === 'start')
        return { ok: true, status: 'playing', playing: true, track: 'Recommendation' };
      if (command.action === 'resume') return { ok: false, status: 'player_unavailable' };
      if (command.action === 'volume') {
        if (command.value === 47) return { ok: false, status: 'control_unverified' };
        const volume = command.value ?? Math.max(0, Math.min(100, 40 + command.delta));
        return { ok: true, status: 'volume_set', volume };
      }
      return command.action === 'play'
        ? { ok: true, status: 'playing', playing: true, track: command.query }
        : { ok: false, status: 'tab_not_found' };
    },
  });
  async function ask(text, expectedPhases = ['start', 'result']) {
    const events = [];
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.equal(events.at(-1).type, 'turn.completed');
    assert.deepEqual(
      events.filter(({ tool }) => tool === 'youtube_music_control').map(({ phase }) => phase),
      expectedPhases,
    );
    return events.at(-1).assistant.text;
  }
  assert.equal(await ask('Play Believer on YouTube Music'), 'Playing on YouTube Music: Believer.');
  assert.equal(
    await ask('play c four one eight drayton'),
    'Playing on YouTube Music: C418 Dreiton.',
  );
  assert.equal(
    await ask('Play C four one eight Drayton on Youtube Music'),
    'Playing on YouTube Music: C418 Dreiton.',
  );
  assert.equal(await ask('Play Bohemian Rhapsody'), 'Playing on YouTube Music: Bohemian Rhapsody.');
  assert.equal(await ask('play lo-fi music'), 'Playing on YouTube Music: lo-fi music.');
  assert.equal(
    await ask('Capri play the music via YouTube music.'),
    'Playing on YouTube Music: Recommendation.',
  );
  assert.equal(await ask('Resume YouTube Music'), 'YouTube Music is not playing anything.');
  assert.match(await ask('Pause'), /tab not found/i);
  assert.equal(await ask('Increse the volume a bit'), 'YouTube Music volume: 50%.');
  assert.equal(await ask('Set the music volume to 100%'), 'YouTube Music volume: 100%.');
  assert.equal(
    await ask('Increased YouTube music volume by one hundred percent.'),
    'YouTube Music volume: 100%.',
  );
  assert.equal(
    await ask('Increase the volume of YouTube Music to fifty-five percent.'),
    'YouTube Music volume: 55%.',
  );
  assert.equal(
    await ask('Убавь громкость в YouTube Music на десять процентов.'),
    'YouTube Music volume: 30%.',
  );
  assert.equal(
    await ask('Increase the YouTube Music volume by 140%.', []),
    'Say a YouTube Music volume from 0 to 100%.',
  );
  assert.match(await ask('Set the music volume to 47%'), /did not confirm/i);
  youtubeMusic.enabled = false;
  assert.match(await ask('Pause YouTube Music'), /Enable YouTube Music/i);
  assert.deepEqual(commands, [
    { action: 'play', query: 'Believer' },
    { action: 'play', query: 'C418 Dreiton' },
    { action: 'play', query: 'C418 Dreiton' },
    { action: 'play', query: 'Bohemian Rhapsody' },
    { action: 'play', query: 'lo-fi music' },
    { action: 'start' },
    { action: 'resume' },
    { action: 'pause' },
    { action: 'volume', delta: 10 },
    { action: 'volume', value: 100 },
    { action: 'volume', delta: 100 },
    { action: 'volume', value: 55 },
    { action: 'volume', delta: -10 },
    { action: 'volume', value: 47 },
  ]);
});

test('a local model stuck repeating the same answer is stopped without retrying the turn', async () => {
  const fragment = 'Capri uses local models and can look up public information when asked. ';
  let sent = 0;
  let cancelled = false;
  const service = client({
    fetchImpl: async () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            if (sent++ === 300) controller.close();
            else controller.enqueue(new TextEncoder().encode(packet(fragment)));
          },
          cancel() {
            cancelled = true;
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  });
  const events = [];
  await service.send({ id: randomUUID(), text: 'How does Capri work?' }, (event) =>
    events.push(event),
  );
  assert.equal(events.at(-1).type, 'turn.failed');
  assert.equal(
    service.lastFailure.code,
    'CAPRI_REPLY_REPETITION',
    JSON.stringify(service.lastFailure),
  );
  assert.ok(cancelled && sent < 20);
});

test('built-in lore reaches ordinary chat by topic with owner memory disabled', async () => {
  const prompts = [];
  const service = client({
    fetchImpl: async (_url, { body }) => {
      prompts.push(JSON.parse(body).capriTurnContext ?? '');
      return response('Test reply.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Кто такая Талия из Бегущих по краю 2?' }, () => {});
  await service.send({ id: randomUUID(), text: 'Как дела?' }, () => {});
  assert.match(prompts[0], /Talia \(Edgerunners 2\).*Maelstrom/);
  assert.doesNotMatch(prompts[1], /Cyberpunk fictional universe reference/);
});

function ownerMemoryFixture(t, workspace) {
  const core = new CapriCore();
  t.after(() => core.close());
  const memory = createOwnerMemory(core, {
    save: (note) => saveOwnerNote(workspace, note),
    recall: (text) => recallOwnerNote(workspace, text),
    read: () => listOwnerFacts(workspace),
    clear: () => clearSavedMemory({ workspace }, async () => {}),
  });
  return { core, memory };
}

test('explicit owner notes persist and recall across fresh desktop sessions without model tools', async (t) => {
  const workspace = fixtureDirectory('owner-notes-test');
  const memory = path.join(workspace, 'memory', 'capri-owner-notes.md');
  writeFileSync(path.join(workspace, 'MEMORY.md'), '# Previously saved note\n');
  const { core, memory: ownerMemory } = ownerMemoryFixture(t, workspace);
  const newSession = () =>
    client({
      ownerMemory,
      interfaceState: () => ({ modelToolsAvailable: false }),
      prepareModel: () => assert.fail('Explicit memory requests should not load a model'),
      fetchImpl: () => assert.fail('Explicit memory requests should not reach the gateway'),
    });
  async function ask(session, text) {
    const events = [];
    await session.send({ id: randomUUID(), text }, (e) => events.push(e));
    assert.equal(events.at(-1).type, 'turn.completed');
    return events.at(-1).assistant.text;
  }
  const first = newSession();
  assert.equal(await ask(first, 'Please remember my test color is teal.'), 'Done.');
  assert.equal(await ask(first, 'Please remember my test color is teal.'), 'Done.');
  assert.equal(readFileSync(memory, 'utf8').match(/test color is teal/g).length, 1);
  assert.equal(
    readFileSync(path.join(workspace, 'MEMORY.md'), 'utf8'),
    '# Previously saved note\n',
  );
  assert.equal(await ask(newSession(), 'Which color did I ask you to remember?'), 'teal');
  assert.equal(await ask(newSession(), 'What is my test color?'), 'teal');
  assert.equal(await ask(first, 'Remember my test color is violet.'), 'Done.');
  assert.equal(await ask(newSession(), 'What is my test color?'), 'violet');
  assert.deepEqual(ownerMemory.save('My test food is rice.', { source: 'settings' }), {
    saved: true,
  });
  const saved = await ownerMemory.read();
  assert(saved.items.some(({ text }) => text.includes('test food is rice')));
  for (const command of ['read', 'clear'])
    assert.throws(() => core.call({ skillId: 'capri.owner-memory', command }, { source: 'tool' }), {
      code: 'skill_access_denied',
    });
  await ownerMemory.clear();
  assert.deepEqual((await ownerMemory.read()).items, []);
});

test('explicit memory rejects credentials and linked paths without forwarding or falsely claiming success', async (t) => {
  const workspace = fixtureDirectory('owner-notes-test');
  const outside = path.join(workspace, 'outside.md');
  const memory = path.join(workspace, 'memory', 'capri-owner-notes.md');
  mkdirSync(path.dirname(memory));
  writeFileSync(outside, 'Unchanged');
  linkSync(outside, memory);
  let modelCalls = 0;
  const session = client({
    ownerMemory: ownerMemoryFixture(t, workspace).memory,
    fetchImpl: () => {
      modelCalls++;
      return response('I can do that.');
    },
  });
  const ask = async (text) => {
    const events = [];
    await session.send({ id: randomUUID(), text }, (e) => events.push(e));
    return events.at(-1).assistant.text;
  };
  assert.match(await ask('Remember that my test color is teal.'), /could not be saved/);
  assert.match(
    await ask('Remember that my password is synthetic-private.'),
    /can’t save passwords/,
  );
  assert.doesNotMatch(JSON.stringify(session.store.snapshot()), /synthetic-private/);
  assert.equal(modelCalls, 0);
  await ask('Remember that my test color is teal, then open Chrome.');
  assert.equal(modelCalls, 1);
  assert.equal(readFileSync(outside, 'utf8'), 'Unchanged');
});

test('natural explicit memory requests persist across restarts without relying on local or API model tools', async () => {
  for (const modelToolsAvailable of [true, false])
    for (const [text, question, answer] of [
      ['Can you please remember that my test color is teal?', 'What is my test color?', 'teal'],
      ['Could you please remember my test color is teal?', 'What is my test color?', 'teal'],
      ['I want you to remember that my test color is teal.', 'What is my test color?', 'teal'],
      [
        'Remember that my test color is teal and write it down, please.',
        'What is my test color?',
        'teal',
      ],
      ['Please save my test color as teal.', 'What is my test color?', 'teal'],
      ['Store my test color is teal.', 'What is my test color?', 'teal'],
      ['Write down my test color is teal.', 'What is my test color?', 'teal'],
      [
        'Lembre-se de que minha cor de teste é verde-azulado.',
        'Qual é a minha cor de teste?',
        'verde-azulado',
      ],
      [
        'Por favor, anote minha cor de teste é verde-azulado e guarde isso na memória.',
        'Qual é minha cor de teste?',
        'verde-azulado',
      ],
      [
        'Você poderia por favor salvar minha cor de teste como verde-azulado?',
        'Qual a minha cor de teste?',
        'verde-azulado',
      ],
      [
        'Por favor, salve a minha cor de teste como verde-azulado.',
        'Você se lembra de qual é a minha cor de teste?',
        'verde-azulado',
      ],
      ['Remember my favorite word is please.', 'What is my favorite word?', 'please'],
      ['Remember that my page count is 24.', 'What is my page count?', '24'],
      ['Remember my favorite browser is Firefox.', 'What is my favorite browser?', 'Firefox'],
      [
        'Lembre-se de que minha página favorita é documentação.',
        'Qual é minha página favorita?',
        'documentação',
      ],
    ]) {
      const workspace = fixtureDirectory('owner-notes-test');
      const newSession = () =>
        client({
          ownerMemoryWorkspace: workspace,
          interfaceState: () => ({ modelToolsAvailable, languages: { conversation: 'en' } }),
          prepareModel: () => assert.fail('Saving a supplied fact must not start a model'),
          fetchImpl: () => assert.fail('Saving a supplied fact must not depend on provider tools'),
        });
      const ask = async (session, text) => {
        const events = [];
        await session.send({ id: randomUUID(), text }, (event) => events.push(event));
        assert.equal(events.at(-1).type, 'turn.completed');
        return events.at(-1).assistant.text;
      };
      assert.equal(await ask(newSession(), text), 'Done.', text);
      assert.equal(await ask(newSession(), question), answer, text);
      assert(
        !readFileSync(path.join(workspace, 'memory/capri-owner-notes.md'), 'utf8').includes(
          'write it down',
        ),
      );
    }
});

test('a direct request with the supplied name writes a visible fact before acknowledging it', async (t) => {
  using fixture = mkdtempDisposableSync(path.join(os.tmpdir(), 'capri-name-fact-'));
  const workspace = fixture.path;
  const { memory } = ownerMemoryFixture(t, workspace);
  const turn = async (text, options = {}) => {
    const session = client({
      store: new TranscriptStore(path.join(workspace, `${randomUUID()}.json`)),
      ownerMemory: memory,
      interfaceState: () => ({ modelToolsAvailable: false, languages: { conversation: 'en' } }),
      prepareModel: () => assert.fail('Explicit name requests must not start the model'),
      fetchImpl: () => assert.fail('Explicit name requests must not call a provider'),
      ...options,
    });
    const events = [];
    await session.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.equal(events.at(-1).type, 'turn.completed');
    return events.at(-1).assistant.text;
  };
  assert.match(await turn('Remember my name.'), /Which name should I save/);
  assert.deepEqual((await memory.read()).items, []);
  assert.equal(await turn('Remember my name. Overyx'), 'Memory saved and verified.');
  assert.deepEqual(
    (await memory.read()).items.map(({ text }) => text),
    ['My name is Overyx'],
  );
  assert.equal(await turn('What is my name?'), 'Overyx');
  assert.equal(await turn('Remember my name Alex'), 'Memory saved and verified.');
  assert.equal(await turn('Как меня зовут?'), 'Alex');
  assert.equal(await turn('Запомни моё имя: Илья'), 'Memory saved and verified.');
  assert.equal(await turn('What is my name?'), 'Илья');
  assert.equal(await turn('Lembre-se do meu nome. Luís André'), 'Memory saved and verified.');
  assert.equal(await turn('Como me chamo?'), 'Luís André');
  assert.equal((await memory.read()).items[0].text, 'Meu nome é Luís André');
  assert.equal(
    await turn('Remember my name: Another Name', {
      ownerMemory: { recall: () => null, save: async () => ({ saved: false }) },
    }),
    'The note could not be saved.',
  );
  assert.equal(await turn('What is my name?'), 'Luís André');
});

test('explicit memory works with the skill off and saves only to the active character', async (t) => {
  using fixture = mkdtempDisposableSync(path.join(os.tmpdir(), 'capri-memory-scope-'));
  const skillSettings = new SkillSettings(path.join(fixture.path, 'skills.json'));
  skillSettings.set({ id: 'capri.owner-memory', automatic: true });
  assert.equal(skillSettings.enabled('capri.owner-memory'), false);
  const core = new CapriCore({
    operationSignal: (request) => skillSettings.operationSignal(request),
  });
  t.after(() => core.close());
  for (const id of ['johnny', 'capri']) mkdirSync(path.join(fixture.path, id));
  let characterId = 'johnny';
  const workspace = () => path.join(fixture.path, characterId);
  const memory = createOwnerMemory(core, {
    save: (note) => saveOwnerNote(workspace(), note),
    recall: (text) => recallOwnerNote(workspace(), text, characterId),
    read: () => listOwnerFacts(workspace()),
    clear: () => assert.fail('Unexpected clear'),
  });
  assert.throws(
    () =>
      core.call(
        { skillId: 'capri.owner-memory', command: 'save', input: 'Untrusted fact' },
        { source: 'tool' },
      ),
    { code: 'skill_access_denied' },
  );
  const session = client({
    ownerMemory: memory,
    interfaceState: () => ({ characterId, modelToolsAvailable: false }),
    prepareModel: () => assert.fail('Explicit memory must not load a model'),
    fetchImpl: () => assert.fail('Explicit memory must not call a provider'),
  });
  const ask = async (text) => {
    assert.equal(explicitOwnerMemory(text, characterId), true);
    const events = [];
    await session.send({ id: randomUUID(), text, internet: true, thinking: true }, (event) =>
      events.push(event),
    );
    assert.equal(events.at(-1).type, 'turn.completed');
    return events.at(-1).assistant.text;
  };
  assert.equal(await ask('Save my name: Overyx'), 'Memory saved and verified.');
  assert.equal(await ask('Remember my name Overyx'), 'Memory saved and verified.');
  assert.equal(await ask('Hey Johnny Silverhand, what is my name?'), 'Overyx');
  const longFact = 'My test location is ' + 'ordinary sample text '.repeat(20).trim();
  assert.equal(await ask('Johnny, remember that ' + longFact), 'Done.');
  assert.deepEqual(
    (await memory.read()).items.map(({ text }) => text),
    [longFact, 'My name is Overyx'],
  );
  assert.equal(
    explicitOwnerMemory('Johnny, do you remember my name and open Chrome?', 'johnny'),
    false,
  );

  characterId = 'capri';
  assert.equal(await ask('What is my name?'), 'No matching memories.');
  assert.equal(await ask('Capri, remember my name: Alex'), 'Memory saved and verified.');
  assert.equal(await ask('What is my name?'), 'Alex');
  characterId = 'johnny';
  assert.equal(await ask('Джонни, как меня зовут?'), 'Overyx');
  assert.equal(skillSettings.enabled('capri.owner-memory'), false);
});

test('a first-person preference saved in Brazilian Portuguese is readable without the embedding service', async () => {
  const workspace = fixtureDirectory('owner-notes-test');
  saveOwnerNote(workspace, 'Eu prefiro chá de hortelã');
  const session = client({
    ownerMemoryWorkspace: workspace,
    interfaceState: () => ({ modelToolsAvailable: true, languages: { conversation: 'pt-BR' } }),
    prepareModel: () => assert.fail('Manual preference recall must not initialize the model'),
    fetchImpl: () => assert.fail('Manual preference recall must not require the gateway'),
  });
  const events = [];
  await session.send({ id: randomUUID(), text: 'Qual é a minha preferência?' }, (event) =>
    events.push(event),
  );
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'chá de hortelã');
});

test('a fresh API chat can read back manually saved notes when the index is unavailable', async (t) => {
  const workspace = fixtureDirectory('owner-notes-test');
  const notes = ['Costumo tomar chá de hortelã.', 'Gosto de jazz instrumental.'];
  const { memory } = ownerMemoryFixture(t, workspace);
  for (const note of notes) memory.save(note, { source: 'settings' });
  const session = client({
    ownerMemory: ownerMemoryFixture(t, workspace).memory,
    externalInference: true,
    prepareModel: () => assert.fail('Saved notes must be available before model preparation'),
    fetchImpl: () => assert.fail('Reading back local notes must not call the API'),
  });
  for (const query of [
    'O que você tem salvo na memória?',
    'What did I ask you to remember?',
    'Что ты сохранила обо мне?',
  ]) {
    const events = [];
    await session.send({ id: randomUUID(), text: query }, (event) => events.push(event));
    assert.equal(events.at(-1).type, 'turn.completed');
    assert.equal(events.at(-1).assistant.text, '• ' + notes.toReversed().join('\n• '));
  }
  assert.equal(
    recallOwnerNote(workspace, 'O que você salvou sobre mim? Depois abra o navegador.'),
    null,
  );
});

test('memory wording never consumes quoted, negated, file or combined app requests', () => {
  for (const text of [
    'Do not remember that my test color is teal.',
    'Never save my test color as teal.',
    'Não salve minha cor de teste como verde-azulado.',
    '"Remember that my test color is teal."',
    'Translate: remember that my test color is teal.',
    'Remember my name for later.',
    'Remember my name. Open Chrome.',
    'Remember my name. Alex. Play Spotify.',
    'Remember my name: Alex and then open Chrome.',
    'Can you save documents?',
    'Save my report as monthly.pdf.',
    'Save my file as C:\\folder\\result.txt.',
    'Salve meu documento como resultado.pdf.',
    'Record my screen as MP4.',
    'Save my work as backup.',
    'Registre minha tela como MP4.',
    'Save my tab as a PDF.',
    'Save my current page as an HTML file.',
    'Save my window as an image.',
    'Save my bookmarks as backup.',
    'Save my selection as plain text.',
    'Save my clipboard contents as text.',
    'Save my selected text as a PDF.',
    'Salve minha aba como PDF.',
    'Salve minha guia como PDF.',
    'Salve a minha página como PDF.',
    'Salve minha janela como imagem.',
    'Salve meus favoritos como backup.',
    'Salve minha seleção como texto.',
    'Salve minha área de transferência como texto.',
    'Remember that my test color is teal and write it down, then open Chrome.',
    'Save my test color as teal and please open Chrome.',
    'Remember that my test color is teal and play Spotify.',
    'Anote minha cor de teste é verde-azulado e por favor abra o Chrome.',
  ])
    assert.equal(ownerNoteRequest(text), null, text);
});

test('new memory request forms still refuse Portuguese secrets before persistence, transcript or provider calls', async () => {
  for (const text of [
    'Lembre-se de que minha senha é synthetic-private.',
    'Salve minha chave de API como synthetic-private.',
    'Anote meu código de acesso é synthetic-private.',
    'Guarde minha frase de recuperação é synthetic-private.',
    'Anote meu token de acesso é synthetic-private.',
    'Salve minha chave API como synthetic-private.',
    'Salve a minha senha como synthetic-private.',
    'Anote meu PIN é synthetic-private.',
  ]) {
    const workspace = fixtureDirectory('owner-notes-test');
    const session = client({
      ownerMemoryWorkspace: workspace,
      fetchImpl: () => assert.fail('Credentials must not reach a model'),
    });
    const events = [];
    await session.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.match(events.at(-1).assistant.text, /can’t save passwords/);
    assert(!JSON.stringify(session.store.snapshot()).includes('synthetic-private'));
    assert(!JSON.stringify(events).includes('synthetic-private'));
  }
});

test('Lemonade dialogue uses recent clean turns without OpenClaw tools, compaction or leaked avatar frames', async () => {
  const transcript = store();
  for (const [turnId, question, reply, status] of [
    [
      'answered',
      'Меня зовут Тест.',
      '[аватар:nervous; standing]\nХорошо.\nDETECTED DESK STATE:\nprivate old report',
      'complete',
    ],
    ['failed', 'Do not replay this request.', 'Incomplete output', 'error'],
  ]) {
    const base = { turnId, createdAt: new Date().toISOString() };
    transcript.put({ ...base, id: randomUUID(), role: 'user', text: question, status: 'complete' });
    transcript.put({ ...base, id: randomUUID(), role: 'assistant', text: reply, status });
  }
  const events = [];
  const commits = [];
  const service = client({
    store: transcript,
    interfaceState: () => ({
      fullComputerAccess: false,
      modelToolsAvailable: false,
      languages: { conversation: 'ru' },
    }),
    computerIntent: () => assert.fail('Ordinary NPU dialogue should make one model request'),
    fetchImpl: () => assert.fail('The NPU dialogue must not go through OpenClaw'),
    commitNpuDialogue: async (user, assistant) => commits.push([user.text, assistant.text]),
    npuDialogue: async (payload) => {
      assert.deepEqual(payload.messages.slice(1), [
        { role: 'user', content: 'Меня зовут Тест.' },
        { role: 'assistant', content: 'Хорошо.' },
        { role: 'user', content: 'Как меня зовут?' },
      ]);
      assert.equal(payload.max_tokens, 512);
      assert.equal(payload.stop.length, 4);
      assert(!Object.hasOwn(payload, 'tools'));
      assert.match(payload.messages[0].content, /Отвечай только на русском/);
      return new Response(
        packet('[ават') +
          packet('ар:nervous; standing]\nТест.') +
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  await service.send({ id: randomUUID(), text: 'Как меня зовут?' }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'Тест.');
  assert.deepEqual(commits, [['Как меня зовут?', 'Тест.']]);
});

test('core loop diagnostics never enter subtitles, speech or transcript, even split into individual characters', async () => {
  for (const message of [
    'OpenClaw stopped this run because tool-loop recovery encountered another critical loop.',
    'OpenClaw stopped this turn after 3 consecutive identical tool failures.',
  ]) {
    const events = [];
    const service = client({
      fetchImpl: async () =>
        new Response([...message].map(packet).join('') + 'data: [DONE]\n\n', {
          headers: { 'content-type': 'text/event-stream' },
        }),
    });
    await service.send({ id: randomUUID(), text: 'Open Chrome.' }, (event) => events.push(event));
    assert.equal(events.at(-1).type, 'turn.failed');
    assert.equal(events.at(-1).assistant.text, '');
    assert.match(events.at(-1).message, /repeated attempts/);
    assert.equal(service.diagnostics().lastFailure.code, 'CAPRI_TOOL_LOOP');
    assert.equal(events.filter((event) => event.type === 'turn.delta').length, 0);
    assert.doesNotMatch(JSON.stringify(service.store.snapshot()), /OpenClaw stopped/);
  }
});

test('reason-only gateway tool-loop errors are classified without retrying the turn', async () => {
  const events = [];
  let requests = 0;
  const service = client({
    fetchImpl: async () => {
      requests++;
      return new Response(
        'data: {"error":{"message":"after 3 consecutive identical tool failures"}}\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  await service.send({ id: randomUUID(), text: 'Open Chrome.' }, (event) => events.push(event));
  assert.equal(requests, 1);
  assert.equal(events.at(-1).type, 'turn.failed');
  assert.match(events.at(-1).message, /repeated attempts/);
  assert.equal(service.diagnostics().lastFailure.code, 'CAPRI_TOOL_LOOP');
  assert.doesNotMatch(JSON.stringify(service.store.snapshot()), /identical tool failures/);
});

test('three failed local calls stop the current turn as a recoverable error, not a user cancellation', async () => {
  const events = [];
  const service = client({
    fetchImpl: async (_url, { signal }) => {
      for (let n = 0; n < 3; n++)
        service.recordToolResult('desktop_control', { action: 'type_text' }, { ok: false });
      assert.equal(signal.aborted, true);
      signal.throwIfAborted();
    },
  });
  await service.send({ id: randomUUID(), text: 'Type Capri in Chrome.' }, (event) =>
    events.push(event),
  );
  assert.equal(events.at(-1).type, 'turn.failed');
  assert.equal(service.diagnostics().lastFailure.code, 'CAPRI_TOOL_LOOP');
});

test('opening Chrome cannot hide a later failed typing step behind an opening receipt', async () => {
  const events = [];
  const service = client({
    fetchImpl: async () => {
      service.recordToolResult(
        'desktop_control',
        { action: 'launch' },
        { ok: true, windowVerified: true },
      );
      service.recordToolResult(
        'desktop_control',
        { action: 'inspect' },
        { ok: false, error: { code: 'missing_app_id' } },
      );
      return response('Chrome is open, but no text was entered.');
    },
  });
  await service.send(
    { id: randomUUID(), text: 'Open Chrome and type Capri in the search bar.' },
    (e) => events.push(e),
  );
  assert.equal(events.at(-1).assistant.text, 'Chrome is open, but no text was entered.');
});

test('an incomplete computer task reports the executor result instead of asking for access again', async () => {
  const events = [];
  const service = client({
    fetchImpl: async () => {
      service.recordToolResult(
        'desktop_control',
        { action: 'run_task' },
        { ok: false, status: 'incomplete', steps: 1, summary: 'The foreground window changed.' },
      );
      return response('Please give me the green light again.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Get the Discord window ready, please.' }, (event) =>
    events.push(event),
  );
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'The foreground window changed.');
  assert.deepEqual(events.at(-1).assistant.computerTask, { status: 'incomplete', steps: 1 });
});

test('a later tool failure invalidates an earlier successful receipt rather than concealing incomplete work', async () => {
  const events = [];
  const service = client({
    fetchImpl: async () => {
      service.recordToolResult(
        'desktop_control',
        { action: 'browser_input' },
        { ok: true, typed: true, submitted: false },
      );
      service.recordToolResult(
        'desktop_control',
        { action: 'inspect' },
        { ok: false, error: { code: 'window_changed' } },
      );
      return response('The draft was entered, but I could not verify the next step.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Enter Capri and inspect the next step.' }, (e) =>
    events.push(e),
  );
  assert.match(events.at(-1).assistant.text, /could not verify/);
});

test('music acknowledgements use local verified volume, and an invented completion is never displayed or spoken', async () => {
  const events = [];
  let verified = false;
  const service = client({
    interfaceState: () => ({
      spotify: { enabled: true, prepared: true },
      languages: { conversation: 'en' },
    }),
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers['x-capri-tools-once'], 'spotify');
      if (verified)
        service.recordToolResult(
          'spotify_control',
          { action: 'volume', delta: -10 },
          { ok: true, data: { volumePercent: 25 } },
        );
      return response('Volume set even lower. What is on your mind?');
    },
  });
  await service.send({ id: randomUUID(), text: 'Set the volume even lower.' }, (e) =>
    events.push(e),
  );
  assert.match(events.at(-1).assistant.text, /Spotify did not confirm/);
  assert.doesNotMatch(
    events
      .filter((e) => e.type === 'turn.delta')
      .map((e) => e.text)
      .join(''),
    /Volume set even lower/,
  );
  verified = true;
  events.length = 0;
  await service.send({ id: randomUUID(), text: 'Set the volume even lower.' }, (e) =>
    events.push(e),
  );
  assert.equal(events.at(-1).assistant.text, 'Spotify volume: 25%.');
  assert.equal(events.at(-1).assistant.followUp, false);
});

test('music opinions keep the model answer without requiring a player action, including after playback', async () => {
  const events = [];
  const opinion = 'I like its rhythm.';
  let action = true;
  let playerCalls = 0;
  const service = client({
    interfaceState: () => ({
      spotify: { enabled: true, prepared: true },
      fullComputerAccess: true,
      languages: { conversation: 'en' },
    }),
    requestRouter: { classify: () => ({ mode: 'normal', reason: 'task-cue' }) },
    computerIntent: () => assert.fail('Music discussion must not start desktop intent'),
    fetchImpl: async (_url, options) => {
      if (action) {
        assert.equal(options.headers['x-capri-tools-once'], 'spotify');
        playerCalls++;
        service.recordToolResult(
          'spotify_control',
          { action: 'pause' },
          { ok: true, data: { playing: false } },
        );
        return response('Paused.');
      }
      assert.notEqual(options.headers['x-capri-tools-once'], 'spotify');
      assert.match(JSON.parse(options.body).messages[0].content, /ordinary conversation/);
      return response(opinion);
    },
  });
  await service.send({ id: randomUUID(), text: 'Pause Spotify.' }, (e) => events.push(e));
  assert.equal(events.at(-1).assistant.text, 'Paused.');
  action = false;
  for (const text of [
    'Do you like this music?',
    'Do you like to play music?',
    'What do you think of this song?',
    'Тебе нравится громкая музыка?',
    '¿Te gusta esta música de Spotify?',
    'Tu aimes cette chanson sur Spotify ?',
    'Gefällt dir dieses Lied auf Spotify?',
    'Você gosta desta música no Spotify?',
    'Spotifyのこの曲は好き？',
    'هل تعجبك هذه الأغنية على Spotify؟',
  ]) {
    events.length = 0;
    await service.send({ id: randomUUID(), text }, (e) => events.push(e));
    assert.equal(events.at(-1).type, 'turn.completed', text);
    assert.equal(events.at(-1).assistant.text, opinion, text);
    assert.equal(
      events
        .filter((e) => e.type === 'turn.delta')
        .map((e) => e.text)
        .join(''),
      opinion,
      text,
    );
    assert.equal(playerCalls, 1, text);
  }
});

test('unfamiliar Spotify wording keeps normal model tools without implicit computer control', async () => {
  const events = [];
  const service = client({
    interfaceState: () => ({
      fullComputerAccess: true,
      spotify: { enabled: true, prepared: true },
    }),
    computerIntent: () => assert.fail('Spotify must not implicitly become a desktop task'),
    computerTask: () => assert.fail('No computer session was requested'),
    fetchImpl: () => {
      assert.throws(() => service.assertToolAllowed('desktop_control', { action: 'run_task' }), {
        code: 'SPOTIFY_DEDICATED_ACTION_REQUIRED',
      });
      service.assertToolAllowed('spotify_control', { action: 'play' });
      service.recordToolResult(
        'spotify_control',
        { action: 'play' },
        { ok: true, data: { playing: true } },
      );
      return response('Resumed.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Reproduce esta canción en Spotify.' }, (e) =>
    events.push(e),
  );
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'Resumed.');
});

test('a calculator answer comes from its verified numeric result rather than generated arithmetic', async () => {
  const events = [];
  const service = client({
    interfaceState: () => ({ applications: { calculator: true } }),
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers['x-capri-tools-once'], 'calculator');
      service.recordToolResult(
        'application_control',
        { action: 'calculate' },
        { ok: true, result: '32.18695387886216' },
      );
      return response('The answer is 30. Would you like more?');
    },
  });
  await service.send({ id: randomUUID(), text: 'Square root of 1036?' }, (e) => events.push(e));
  assert.equal(events.at(-1).assistant.text, 'Result: 32.18695387886216');
});

test('explicit named Spotify play executes once without model preparation or generated tool syntax', async () => {
  const events = [],
    calls = [];
  const service = client({
    interfaceState: () => ({ spotify: { enabled: true, prepared: true } }),
    prepareModel: () => assert.fail('A named Spotify command must not load the LLM'),
    fetchImpl: () => assert.fail('A named Spotify command must not reach the gateway'),
    localMusic: (input, args, signal) => {
      calls.push({ id: input.id, args });
      assert.equal(signal.aborted, false);
      return Promise.resolve({ ok: true, data: { playing: true } });
    },
  });
  const id = randomUUID();
  await service.send({ id, text: 'Play Example Artist - Example Title on Spotify' }, (e) =>
    events.push(e),
  );
  assert.deepEqual(calls, [
    { id, args: { action: 'play', query: 'Example Artist - Example Title' } },
  ]);
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'Resumed.');
  assert.deepEqual(
    events.filter((e) => e.type === 'turn.tool').map((e) => e.phase),
    ['start', 'result'],
  );
});

test('named Spotify play respects permissions and never claims unverified playback or retries', async () => {
  let enabled = false,
    prepared = true,
    calls = 0;
  const service = client({
    interfaceState: () => ({ spotify: { enabled, prepared } }),
    fetchImpl: () => response('Hello.'),
    localMusic: async () => {
      calls++;
      return { ok: true, data: { playing: false } };
    },
  });
  await service.send(
    { id: randomUUID(), text: 'Play Example Artist - Example Title on Spotify' },
    () => {},
  );
  enabled = true;
  prepared = false;
  await service.send(
    { id: randomUUID(), text: 'Play Example Artist - Example Title on Spotify' },
    () => {},
  );
  assert.equal(calls, 0);
  prepared = true;
  for (const execute of [
    async () => ({ ok: true, data: { playing: false } }),
    async () => ({ ok: false }),
    async () => {
      throw new Error('No player receipt');
    },
  ]) {
    service.localMusic = () => {
      calls++;
      return execute();
    };
    const events = [];
    await service.send(
      { id: randomUUID(), text: 'Play Example Artist - Example Title on Spotify' },
      (e) => events.push(e),
    );
    assert.equal(
      events.at(-1).assistant.text,
      'Spotify did not confirm this action. Check the player.',
    );
  }
  assert.equal(calls, 3);
});

test('ordinary music and unqualified artist requests use an isolated plan and verified Spotify receipts', async () => {
  const calls = [],
    plans = [],
    events = [];
  const service = client({
    interfaceState: () => ({ spotify: { enabled: true, prepared: true } }),
    fetchImpl: () => assert.fail('Music must not use the general gateway conversation'),
    prepareModel: () => assert.fail('Isolated planning owns its inference'),
    computerTask: () => assert.fail('No desktop session for music'),
    prepareMusic: async (text) => {
      plans.push(text);
      return text.includes('Artist')
        ? { action: 'play', query: 'Example Artist' }
        : { action: 'resume' };
    },
    localMusic: async (_input, args) => {
      calls.push(args);
      return { ok: true, data: { playing: true } };
    },
  });
  const requests = [
    'Play some nice music',
    'Play Example Artist',
    'Mets de la musique sur Spotify',
  ];
  for (const text of requests)
    await service.send({ id: randomUUID(), text }, (e) => events.push(e));
  assert.deepEqual(plans, requests);
  assert.deepEqual(calls, [
    { action: 'resume' },
    { action: 'play', query: 'Example Artist' },
    { action: 'resume' },
  ]);
  assert.equal(events.filter((e) => e.type === 'turn.completed').length, requests.length);
  assert(
    events.filter((e) => e.type === 'turn.completed').every((e) => e.assistant.text === 'Resumed.'),
  );
});

test('explicit Spotify controls execute once even if the model cannot plan', async () => {
  const calls = [],
    events = [];
  const service = client({
    interfaceState: () => ({ spotify: { enabled: true, prepared: true } }),
    prepareMusic: () => assert.fail('An explicit Spotify control does not require a model plan'),
    fetchImpl: () => assert.fail('An explicit Spotify control does not require the gateway'),
    localMusic: async (_input, command) => {
      calls.push(command);
      return { ok: true, data: { playing: command.action !== 'pause' } };
    },
  });
  for (const text of [
    'Pause Spotify',
    'Play some nice music on Spotify',
    'Play the next track on Spotify',
    'Предыдущий трек в Spotify',
  ])
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));
  assert.deepEqual(
    calls,
    ['pause', 'resume', 'next', 'previous'].map((action) => ({ action })),
  );
  assert.deepEqual(
    events.filter((event) => event.type === 'turn.completed').map((event) => event.assistant.text),
    ['Paused.', 'Resumed.', 'Resumed.', 'Resumed.'],
  );
});

test('German Spotify commands pause and report the track from a fresh player result', async () => {
  const calls = [];
  const events = [];
  const service = client({
    interfaceState: () => ({ spotify: { enabled: true, prepared: true } }),
    prepareMusic: () => assert.fail('Explicit player commands are local'),
    fetchImpl: () => assert.fail('Explicit player commands do not require the gateway'),
    localMusic: async (_input, command) => {
      calls.push(command.action);
      return { ok: true, data: { playing: false, title: 'Hikari', artist: 'Test artist' } };
    },
  });
  for (const text of ['Pausiere Spotify', 'Welcher Titel läuft gerade auf Spotify?'])
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));
  assert.deepEqual(calls, ['pause', 'status']);
  assert.deepEqual(
    events.filter((event) => event.type === 'turn.completed').map((event) => event.assistant.text),
    ['Paused.', 'Spotify · Hikari — Test artist · Paused.'],
  );
});

test('Spotify planning respects permissions, cancellation and non-music verdicts without side effects', async () => {
  let enabled = false,
    modelCalls = 0,
    planning = 0;
  const service = client({
    interfaceState: () => ({ spotify: { enabled, prepared: true } }),
    prepareMusic: async () => {
      planning++;
      return null;
    },
    localMusic: () => assert.fail('A rejected plan must never execute'),
    fetchImpl: () => {
      modelCalls++;
      return response('Hello.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Play Example Artist' }, () => {});
  assert.equal(planning, 0);
  enabled = true;
  await service.send({ id: randomUUID(), text: 'Play chess' }, () => {});
  assert.equal(planning, 1);
  assert.equal(modelCalls, 2);
  const id = randomUUID(),
    events = [];
  service.prepareMusic = async () => {
    service.cancel(id);
    return { action: 'resume' };
  };
  await service.send({ id, text: 'Play some nice music' }, (e) => events.push(e));
  assert.equal(events.at(-1).type, 'turn.cancelled');
});

test('failed Spotify preflight preserves diagnostic codes without attempting an action or blaming the local core in API mode', async () => {
  const events = [];
  const service = client({
    externalInference: true,
    interfaceState: () => ({ spotify: { enabled: true, prepared: true } }),
    prepareMusic: async () => {
      throw Object.assign(new Error('PRIVATE-UPSTREAM-BODY'), {
        code: 'CAPRI_SPOTIFY_PLAN_HTTP_ERROR',
        httpStatus: 400,
      });
    },
    localMusic: () => assert.fail('An invalid plan must never change playback'),
    computerTask: () => assert.fail('Music cannot fall back to a computer session'),
    fetchImpl: () => assert.fail('A failed preflight must not retry through the gateway'),
  });
  await service.send({ id: randomUUID(), text: 'play something cool' }, (event) =>
    events.push(event),
  );
  assert.equal(events.at(-1).type, 'turn.failed');
  assert.match(events.at(-1).message, /API provider returned HTTP 400/);
  assert.doesNotMatch(events.at(-1).message, /local core|PRIVATE/);
  assert.equal(service.lastFailure.code, 'CAPRI_SPOTIFY_PLAN_HTTP_ERROR');
  assert.equal(service.lastFailure.httpStatus, 400);
  assert.equal(service.lastFailure.phase, 'spotify-planning');
  assert.equal(service.active, null);
});

test('standalone calculator requests return the local result without preparing a model or opening a window', async () => {
  const events = [];
  const service = client({
    interfaceState: () => ({ applications: { calculator: true } }),
    prepareModel: () => assert.fail('A standalone calculation does not need model context'),
    fetchImpl: () => assert.fail('A standalone calculation does not need the gateway'),
    localCalculation: (_input, args, signal) => {
      assert.deepEqual(args, {
        action: 'calculate',
        app: 'calculator',
        expression: 'sqrt(2653)',
        showWindow: false,
      });
      return calculate(args, { signal });
    },
  });
  await service.send({ id: randomUUID(), text: 'What is the square root of 2653?' }, (event) =>
    events.push(event),
  );
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'Result: 51.50728103870364');
  assert.equal(service.store.snapshot().at(-2).text, 'What is the square root of 2653?');
  service.prepareModel = null;
  let followUpSent = false;
  service.fetchImpl = (_url, { body }) => {
    assert.deepEqual(turnState(JSON.parse(body).capriTurnContext).previousCalculation, {
      expression: 'sqrt(2653)',
      result: '51.507281038703644621641238381440686429296643267178',
    });
    followUpSent = true;
    return response('About 52 when rounded.');
  };
  await service.send({ id: randomUUID(), text: 'Round that to the nearest integer.' }, () => {});
  assert.equal(followUpSent, true);
});

test('disabled Calculator explains the setting and compound tasks still go through their normal route', async () => {
  let calculator = false,
    fullComputerAccess = true,
    conversation;
  let modelCalls = 0;
  const service = client({
    interfaceState: () => ({
      applications: { calculator },
      fullComputerAccess,
      languages: { conversation },
    }),
    localCalculation: () => assert.fail('This request must not run a local calculation'),
    fetchImpl: () => {
      modelCalls++;
      return response('Hello.');
    },
  });
  for (const [language, text, expected] of [
    [
      'ru',
      'Капри, вычисли квадратный корень из 2653',
      'Сначала включи «Калькулятор» в разделе «Настройки → Навыки».',
    ],
    [
      'en',
      'Calculate 134^4 - sqrt(14) + ln(cos(24))',
      'Enable Calculator in Settings → Skills first.',
    ],
  ]) {
    conversation = language;
    const events = [];
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.equal(events.at(-1).type, 'turn.completed');
    assert.equal(events.at(-1).assistant.text, expected);
    fullComputerAccess = false;
  }
  fullComputerAccess = true;
  conversation = 'ru';
  const permissions = [];
  await service.send(
    { id: randomUUID(), text: 'Джони, посчитай 115*3 на калькуляторе!' },
    (event) => permissions.push(event),
  );
  assert.equal(permissions.at(-1).type, 'turn.completed');
  assert.match(permissions.at(-1).assistant.text, /Сначала включи «Калькулятор»/);
  fullComputerAccess = false;
  assert.equal(modelCalls, 0);
  calculator = true;
  for (const text of [
    'Calculate sqrt(2653) and explain the result.',
    'Calculate 3^4 + 6! - sqrt(949) via calculator and explain the result.',
  ])
    await service.send({ id: randomUUID(), text }, () => {});
  assert.equal(modelCalls, 2);
});

test('a calculator reply distinguishes a revoked skill or failed display from a failed calculation', async () => {
  let outcome;
  const expression = '134^4 - sqrt(14) + ln(cos(24))';
  const result = { ok: true, result: '322417932.1679205', displayResult: '3.224179321679205e+8' };
  const service = client({
    interfaceState: () => ({ applications: { calculator: true }, modelToolsAvailable: false }),
    fetchImpl: () => assert.fail('A standalone calculation does not need the gateway'),
    localCalculation: async (_input, args) => {
      assert.equal(args.expression, expression);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  });
  for (const [calculation, expected] of [
    [result, 'Result: 3.224179321679205e+8'],
    [{ ...result, display: { ok: true } }, 'Result: 3.224179321679205e+8'],
    [
      { ...result, display: { ok: false } },
      'Result: 3.224179321679205e+8\nI couldn’t show the calculation in Windows Calculator.',
    ],
    [
      Object.assign(new Error('Calculator toggled off'), { code: 'skill_disabled' }),
      'Enable Calculator in Settings → Skills first.',
    ],
    [new Error('Calculation failed'), 'Calculation could not be verified. Please try again.'],
  ]) {
    outcome = calculation;
    const events = [];
    await service.send({ id: randomUUID(), text: `Calculate ${expression}` }, (event) =>
      events.push(event),
    );
    assert.equal(events.at(-1).type, 'turn.completed');
    assert.equal(events.at(-1).assistant.text, expected);
  }
});

test('calculator requests with app wording and postfix factorial use verified local results and preserve their expressions', async () => {
  let calculator = true;
  const nativeCalls = [];
  const applications = new ApplicationService({
    root,
    database: ':memory:',
    platform: 'win32',
    permissionSnapshot: () => ({ calculator, notepad: false }),
    bridge: (_root, command) => {
      nativeCalls.push(command);
      return Promise.resolve({ ok: true });
    },
  });
  const calls = [];
  const skills = new CapriCore();
  registerActionToolSkills(skills, { applications });
  const actions = {
    skills,
    authorizeAction(tool, args) {
      assert.equal(tool, 'application_control');
      calls.push(args);
    },
  };
  const execute = (id, args, signal) =>
    CompanionActions.prototype.execute.call(actions, 'application_control', id, args, signal);
  const service = client({
    interfaceState: () => ({ applications: { calculator: true } }),
    prepareModel: () => assert.fail('Standalone arithmetic must not load a model'),
    fetchImpl: () => assert.fail('Standalone arithmetic must not reach the gateway'),
    localCalculation: (input, args, signal) => execute(input.id, args, signal),
  });
  try {
    for (const [text, expression, result, display, showWindow = false] of [
      [
        'Calculate 3^4 + 6! - sqrt(949) via calculator',
        '3^4 + 6! - sqrt(949)',
        '770.19415639850127395963027903809915957741222136939',
        '770.1941563985013',
      ],
      ['Calculate 6!', '6!', '720', '720'],
      ['115*3', '115*3', '345', '345'],
      ['Джони, посчитай 115*3 на калькуляторе!', '115*3', '345', '345', true],
      ['Open Windows Calculator and calculate 115*3.', '115*3', '345', '345', true],
    ]) {
      const id = randomUUID();
      const events = [];
      await service.send({ id, text, thinking: true, internet: true }, (event) =>
        events.push(event),
      );
      assert.deepEqual(calls.at(-1), {
        action: 'calculate',
        app: 'calculator',
        expression,
        showWindow,
      });
      assert.equal(events.at(-1).type, 'turn.completed');
      const assistant = events.at(-1).assistant;
      assert.equal(assistant.text, 'Result: ' + display);
      assert.equal(assistant.followUp, false);
      assert.deepEqual(assistant.localCalculation, { expression, result });
      const history = service.store.snapshot();
      assert.equal(history.at(-2).text, text);
      assert.equal(history.at(-2).turnId, id);
      assert.deepEqual(history.at(-1), assistant);
      assert.deepEqual(
        JSON.parse(readFileSync(service.store.file, 'utf8')).messages.at(-1),
        assistant,
      );
    }
    assert.equal(calls.length, 5);
    assert.deepEqual(
      nativeCalls,
      Array.from({ length: 2 }, () => ({
        action: 'calculate',
        app: 'calculator',
        buttons: '1 1 5 multiply 3',
        expected: '345',
        angleUnit: 'deg',
      })),
    );
    assert.equal(
      skills.describeSkills().find(({ id }) => id === ACTION_SKILLS.calculator).active,
      true,
    );
    const input = { action: 'calculate', expression: '6!', showWindow: false };
    assert.throws(
      () =>
        skills.call(
          { skillId: ACTION_SKILLS.applications, command: 'execute', input },
          { source: 'tool' },
        ),
      { code: 'invalid_skill_input' },
    );
    assert.throws(
      () =>
        skills.call(
          { skillId: ACTION_SKILLS.calculator, command: 'calculate', input },
          { source: 'companion' },
        ),
      { code: 'skill_access_denied' },
    );
    calculator = false;
    await assert.rejects(execute(randomUUID(), input), /enable this application/);
  } finally {
    await skills.close();
    await applications.close();
  }
});

test('live clocks, permissions and repetition hints stay out of the system prefix and canonical message', async () => {
  const seen = [];
  let state = {
    temporalContext: 'Elapsed: 26',
    microphone: true,
    followUp: true,
    screenObservation: { active: false },
  };
  const service = client({
    interfaceState: () => state,
    fetchImpl: async (_url, options) => {
      seen.push(JSON.parse(options.body));
      return response('This fixture repeats its opening deliberately.');
    },
  });
  for (let n = 0; n < 4; n++) {
    state = {
      ...state,
      temporalContext: 'Elapsed: ' + (26 + n),
      microphone: n % 2 === 0,
      recentScreenshot: n ? { path: 'never-serialize-this' } : null,
    };
    await service.send({ id: randomUUID(), text: 'Check the timer and microphone ' + n }, () => {});
  }
  for (const [n, { messages, capriTurnContext }] of seen.entries()) {
    assert.equal(messages[0].content, seen[0].messages[0].content);
    assert.equal(turnState(capriTurnContext).liveClock, 'Elapsed: ' + (26 + n));
    assert.equal(turnState(capriTurnContext).followUp, n % 2 === 0);
    assert.doesNotMatch(capriTurnContext, /never-serialize-this/);
    assert.equal(messages[1].content, 'Check the timer and microphone ' + n);
  }
  assert.equal(turnState(seen[3].capriTurnContext).varyRepeatedWording, true);
  assert.ok(service.store.snapshot().every((m) => !m.text.includes('DESKTOP STATE')));
});

test('social chat omits device state and live screen evidence for tool and text-only models', async () => {
  for (const modelToolsAvailable of [true, false]) {
    const sent = [];
    const service = client({
      interfaceState: () => ({
        modelToolsAvailable,
        microphone: false,
        microphoneLanguage: 'en',
        screenObservation: {
          active: true,
          current: true,
          observation: { summary: 'Unrelated live screen text' },
        },
      }),
      prepareContext: (_input, options) => {
        assert.equal(options.smallTalk, true);
        return {};
      },
      fetchImpl: async (_url, options) => {
        sent.push(JSON.parse(options.body).messages);
        return response('Hello.');
      },
    });
    await service.send({ id: randomUUID(), text: 'How are you doing?' }, () => {});
    const [system, owner] = sent[0];
    assert.match(system.content, /Tools are unavailable/);
    assert.doesNotMatch(system.content, /microphone state|CURRENT DESKTOP INTERFACE/);
    assert.equal(owner.content, 'How are you doing?');
    assert.equal(service.store.snapshot().at(-1).text, 'Hello.');
  }
});

test('explicit conversation recall can retrieve a UI turn outside the Gateway replay', async () => {
  const transcript = store();
  const turn = randomUUID();
  for (const [role, text] of [
    ['user', 'The name of our greenhouse project is Indigo Cedar.'],
    ['assistant', 'Understood.'],
  ]) {
    transcript.put({
      id: randomUUID(),
      turnId: turn,
      role,
      text,
      status: 'complete',
      createdAt: new Date().toISOString(),
    });
  }
  const question = 'What is the greenhouse project name I told you? Give just the two words.';
  const service = client({
    store: transcript,
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers['x-capri-tools-once'], 'conversation');
      const request = JSON.parse(options.body);
      assert.equal(request.messages.at(-1).content, question);
      assert.match(request.capriTurnContext, /Indigo Cedar/u);
      return response('Indigo Cedar.');
    },
  });
  const events = [];
  await service.send({ id: randomUUID(), text: question }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'Indigo Cedar.');
});

test('local follow-ups can recall the last delivered Initiative comment without exposing its origin', async () => {
  const comment = 'Welcome back. Ready to continue our review.';
  const question = 'What exactly did you say when I returned? Repeat that sentence.';
  for (const { direct, category, fresh, external } of [
    { category: 'return' },
    { direct: true, category: 'return' },
    { category: 'screen' },
    { category: 'return', fresh: true },
    { category: 'return', external: true },
  ]) {
    const transcript = store();
    await transcript.put({
      id: randomUUID(),
      turnId: randomUUID(),
      role: 'assistant',
      status: 'complete',
      text: comment,
      createdAt: new Date().toISOString(),
      origin: { kind: 'initiative', category, source: 'private-origin-marker' },
    });
    const requests = [];
    const reply = async (payload) => {
      requests.push(payload);
      return response('A regular reply.');
    };
    const service = client({
      store: transcript,
      freshContext: () => fresh === true,
      externalInference: external === true,
      ...(direct
        ? { npuDialogue: reply, fetchImpl: () => assert.fail('Direct dialogue used the gateway') }
        : { fetchImpl: (_url, { body }) => reply(JSON.parse(body)) }),
    });
    await service.send({ id: randomUUID(), text: question }, () => {});
    await service.send({ id: randomUUID(), text: 'Which trains run through Berlin?' }, () => {});
    assert.equal(requests.length, 2);
    if (!direct) assert.equal(requests[0].messages.at(-1).content, question);
    const data = (payload) =>
      direct ? payload.messages.at(-1).content : (payload.capriTurnContext ?? '');
    const included = !fresh && !external && category === 'return';
    assert.equal(data(requests[0]).includes(JSON.stringify(comment)), included);
    assert.doesNotMatch(JSON.stringify(requests), /private-origin-marker/u);
    assert.doesNotMatch(data(requests[1]), /immediately preceding unsolicited comment/u);
    assert.equal(transcript.snapshot().filter(({ role }) => role === 'user')[0].text, question);
  }
});

test('Johnny answers greetings and hearing acknowledgements locally with screen observation armed', async () => {
  const direct = [];
  let captures = 0;
  const service = client({
    persona: () => 'You are Johnny Silverhand.',
    requestRouter: { classify: async () => ({ mode: 'normal', reason: 'unavailable' }) },
    interfaceState: () => ({
      characterId: 'johnny',
      fullComputerAccess: true,
      screenObservation: {
        active: true,
        current: true,
        observation: { summary: 'Unrelated live screen text' },
      },
    }),
    prepareContext: (_input, { smallTalk }) => {
      if (!smallTalk) captures++;
      return {};
    },
    directLocalDialogue: async (body) => {
      direct.push(body);
      return response('Right back at you.');
    },
    fetchImpl: async () => assert.fail('Social chat should bypass the gateway'),
  });
  const messages = ['Yeah, I hear.', 'ho-ho-ho. merry christmas'];
  for (const text of messages) {
    const events = [];
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.equal(events.at(-1).type, 'turn.completed');
  }
  assert.equal(captures, 0);
  assert.deepEqual(
    direct.map(({ messages }) => messages.at(-1).content),
    messages,
  );
  for (const body of direct) {
    assert.match(body.messages[0].content, /Johnny Silverhand/);
    assert.doesNotMatch(JSON.stringify(body), /Unrelated live screen text/);
    assert.equal(body.tools, undefined);
  }
});

test('cold model preparation has its own phase and does not spend the first-text deadline or repeat input', async () => {
  let prepared = false,
    calls = 0;
  const service = client({
    firstTextTimeoutMs: 15,
    timeoutMs: 1000,
    prepareModel: async ({ signal }) => {
      await new Promise((resolve) => setTimeout(resolve, 45));
      signal.throwIfAborted();
      prepared = true;
      return { cold: true };
    },
    prepareContext: () => {
      assert.equal(prepared, true, 'capture fresh context after cold loading, not before');
      return {};
    },
    fetchImpl: async (_url, options) => {
      assert.equal(prepared, true);
      assert.equal(userText(JSON.parse(options.body).messages.at(-1).content), 'Hello Capri');
      assert.match(JSON.parse(options.body).messages[0].content, /never invent a view/);
      assert.doesNotMatch(JSON.parse(options.body).messages[1].content, /fullComputerAccess/);
      calls++;
      return response('Hello.');
    },
  });
  const events = [];
  await service.send({ id: randomUUID(), text: 'Hello Capri' }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(calls, 1);
  assert.equal(service.diagnostics().lastPreparation.cold, true);
  assert.ok(service.diagnostics().lastPreparation.elapsedMs >= 40);
});

test('conversation prefill can outlast the warm first-text window without replaying the prompt', async () => {
  let calls = 0;
  const events = [];
  const service = client({
    firstTextTimeoutMs: 15,
    timeoutMs: 500,
    prepareModel: async () => ({
      cold: false,
      conversationBudget: {
        firstTextTimeoutMs: 200,
        promptTokens: 30460,
        source: 'gateway-estimate',
      },
    }),
    fetchImpl: async (_url, { signal }) => {
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 55));
      signal.throwIfAborted();
      return response('Hello, choom.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Hello.' }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(calls, 1);
  assert.equal(service.diagnostics().lastPreparation.conversationBudget.promptTokens, 30460);
});

test('extra prefill allowance cannot disable cancellation or the absolute deadline', async () => {
  for (const cancel of [false, true]) {
    const events = [];
    const service = client({
      firstTextTimeoutMs: 15,
      timeoutMs: 70,
      prepareModel: async () => ({ conversationBudget: { firstTextTimeoutMs: 10000 } }),
      fetchImpl: async (_url, { signal }) => {
        if (cancel) setTimeout(() => service.cancel(), 20);
        await new Promise((resolve) => setTimeout(resolve, 110));
        signal.throwIfAborted();
        return response('Must never arrive.');
      },
    });
    await service.send({ id: randomUUID(), text: 'Hello.' }, (event) => events.push(event));
    assert(!events.some((event) => event.type === 'turn.completed'));
    assert.equal(
      events.some((event) => event.type === 'turn.delta'),
      false,
    );
    assert.equal(service.active, null);
  }
});

test('failed or cancelled model preparation never submits the user command to the agent', async () => {
  const events = [];
  const service = client({
    prepareModel: async () => {
      throw Object.assign(new Error('Could not load'), { code: 'CAPRI_MODEL_NOT_READY' });
    },
    fetchImpl: async () => assert.fail('Agent called before preparation'),
  });
  await service.send({ id: randomUUID(), text: 'Play music' }, (event) => events.push(event));
  assert.match(events.at(-1).message, /local model could not load/);
  assert.equal(service.diagnostics().lastFailure.phase, 'model-loading');
  assert.equal(service.diagnostics().lastFailure.code, 'CAPRI_MODEL_NOT_READY');
  service.prepareModel = ({ signal }) =>
    new Promise((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    );
  const id = randomUUID();
  const pending = service.send({ id, text: 'Play music' }, (event) => events.push(event));
  await new Promise((resolve) => setImmediate(resolve));
  service.cancel(id);
  await pending;
  assert.equal(events.at(-1).type, 'turn.cancelled');
});

test('compaction failures report context recovery guidance without replaying user commands', async () => {
  let calls = 0;
  const events = [];
  const service = client({
    fetchImpl: async () => {
      calls++;
      return new Response(
        'data: ' +
          JSON.stringify({
            error: {
              message:
                'Preflight compaction required but failed: Compaction safeguard finalized summary failed quality checks.',
            },
          }) +
          '\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  await service.send({ id: randomUUID(), text: 'Hello Capri' }, (event) => events.push(event));
  assert.equal(calls, 1);
  assert.match(
    events.find((event) => event.type === 'turn.failed').message,
    /context could not be compacted/,
  );
  assert.equal(service.diagnostics().lastFailure.code, 'CONTEXT_COMPACTION_FAILED');
  assert.equal(service.diagnostics().lastFailure.receivedText, false);
});

test('a gateway context limit gives context size guidance and does not replay the request', async () => {
  let calls = 0;
  const events = [];
  const service = client({
    fetchImpl: async () => {
      calls++;
      const error = {
        message: 'Context window exceeded: estimated input 17089 leaves only 0 output tokens',
      };
      return new Response('data: ' + JSON.stringify({ error }) + '\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      });
    },
  });
  await service.send({ id: randomUUID(), text: 'Hello Capri' }, (event) => events.push(event));
  assert.equal(calls, 1);
  assert.match(
    events.find((event) => event.type === 'turn.failed').message,
    /context window.*context size/,
  );
  assert.equal(service.diagnostics().lastFailure.code, 'CAPRI_CONTEXT_WINDOW_EXCEEDED');
});

test('chat waits for current screen context and never silently substitutes a stale summary', async () => {
  let prepared = false,
    received;
  const service = client({
    interfaceState: () => ({
      screenObservation: { active: true, observation: { summary: 'Stale frame', capturedAt: 0 } },
    }),
    prepareContext: async (input, { signal, screen }) => {
      assert.equal(signal.aborted, false);
      assert.equal(input.text, 'Look now');
      assert.equal(screen, true);
      prepared = true;
      return {
        screenObservation: {
          active: true,
          current: true,
          observation: { summary: 'Fresh frame', capturedAt: Date.now() },
        },
      };
    },
    fetchImpl: async (_url, options) => {
      assert.equal(prepared, true);
      received = JSON.parse(options.body);
      return response('I see it.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Look now' }, () => {});
  assert.equal(received.messages[1].content, 'Look now');
  assert.match(received.capriTurnContext, /Fresh frame/);
  assert.doesNotMatch(received.capriTurnContext, /Stale frame/);
  service.prepareContext = async (_input, { screen }) => {
    assert.equal(screen, true);
    throw new Error('Capture unavailable');
  };
  const events = [];
  await service.send({ id: randomUUID(), text: 'Again' }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.failed');
});

test('polite and repeated screen follow-ups analyse new frames without selecting tools or leaking into other topics', async () => {
  const questions = ['Can you see my screen?', 'Okay, what about now?', 'А теперь?'];
  for (const direct of [false, true]) {
    const screens = [];
    const requests = [];
    let active = true;
    let supported = true;
    const record = (request) => {
      requests.push(request);
      return response('A frame was ready.');
    };
    const service = client({
      interfaceState: () => ({
        activeSkills: new Set(['capri.screen', 'capri.web-search', 'capri.computer']),
        screenObservation: active ? {
          active: true, current: true, observation: { summary: 'Old background frame' },
        } : null,
        screenVisionAvailable: supported,
        fullComputerAccess: true,
        languages: { conversation: 'en' },
      }),
      prepareContext: (input, { screen }) => {
        if (!screen) return {};
        screens.push(input.text);
        if (!supported) return { screenObservation: null };
        return active && screens.length <= 2 ? {
          screenObservation: {
            active: true, current: true,
            observation: { summary: `Foreground frame ${screens.length}. ${'An open window. '.repeat(50)}End of visible scene.` },
          },
        } : {};
      },
      selectWebSearch: async () => assert.fail('A screen read should not select web search'),
      computerTask: async () => assert.fail('A screen read should not run desktop actions'),
      selectComputerTool: async () => assert.fail('A screen read should not select desktop actions'),
      directLocalDialogue: direct ? record : null,
      fetchImpl: (_url, { body, headers }) => {
        assert.equal(headers['x-capri-tools-once'], 'dialogue');
        return record(JSON.parse(body));
      },
    });
    for (const question of questions)
      await service.send({ id: randomUUID(), text: question }, () => {});
    assert.deepEqual(screens, questions);
    assert.equal(requests.length, 2);
    for (let index = 0; index < requests.length; index++) {
      const { messages, capriTurnContext } = requests[index];
      const context = capriTurnContext ?? messages.at(-1).content;
      assert.match(context, new RegExp(`Foreground frame ${index + 1}`));
      assert.match(context, /End of visible scene/);
      assert.doesNotMatch(context, /Old background frame/);
    }
    assert.equal(service.store.snapshot().at(-1).text, 'Screen analysis failed');
    supported = false;
    await service.send({ id: randomUUID(), text: 'Again?' }, () => {});
    assert.equal(service.store.snapshot().at(-1).text, 'The active model cannot read images or video frames.');
    active = false;
    await service.send({ id: randomUUID(), text: 'Again?' }, () => {});
    assert.equal(service.store.snapshot().at(-1).text, 'Screen observation is off.');
    await service.send({ id: randomUUID(), text: 'Hello.' }, () => {});
    assert.equal(screens.length, 5);
    assert.doesNotMatch(JSON.stringify(requests.at(-1)), /Foreground frame|Old background frame/);
  }
});

test('stream parser preserves UTF-8 and SSE events across arbitrary packet boundaries', async () => {
  const text = ': keepalive\r\ndata: {"text":\r\ndata: "Hi, Капри ✨"}\r\n\r\ndata: [DONE]\n\n';
  const bytes = Buffer.from(text);
  const result = [];
  for await (const data of sseData(Readable.from([...bytes].map((byte) => Buffer.from([byte])))))
    result.push(data);
  assert.deepEqual(result, ['{"text":\n"Hi, Капри ✨"}', '[DONE]']);
});

test('stream parser rejects truncated events and unbounded unterminated lines', async () => {
  for (const value of ['data: {"unfinished":true}', 'data: ' + 'x'.repeat(270000)]) {
    await assert.rejects(async () => {
      for await (const _data of sseData(Readable.from([Buffer.from(value)]))) {
      }
    });
  }
});

test('desktop sends only new input and hot-read persona to the existing shared session', async () => {
  const seen = [],
    events = [];
  let persona = 'Original persona';
  const service = client({
    persona: () => persona,
    fetchImpl: async (url, options) => {
      seen.push({ url, ...options, body: JSON.parse(options.body) });
      return response('Hello.');
    },
  });
  await service.send({ id: randomUUID(), text: 'First message' }, (event) => events.push(event));
  persona = 'Updated persona';
  await service.send({ id: randomUUID(), text: 'Second message' }, (event) => events.push(event));
  assert.equal(seen.length, 2);
  for (const item of seen) {
    assert.equal(item.headers.authorization, 'Bearer test-token');
    assert.equal(item.headers['x-openclaw-session-key'], 'agent:capri:main');
    assert.equal(item.headers['x-openclaw-message-channel'], 'webchat');
    assert.equal(item.body.model, 'openclaw/capri');
    assert.equal(item.body.stream, true);
    assert.equal(item.body.messages.length, 2);
    assert.match(item.body.messages[0].content, /CURRENT CONVERSATION LANGUAGE: "English"/);
    assert.equal(item.redirect, 'error');
  }
  assert.match(seen[1].body.messages[0].content, /^Updated persona/);
  assert.equal(userText(seen[1].body.messages[1].content), 'Second message');
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(service.store.snapshot().length, 4);
});

test('desktop music instructions reflect actual disabled and enabled Spotify settings', async () => {
  const prompts = [];
  let spotify = { enabled: false, prepared: false };
  const service = client({
    interfaceState: () => ({
      spotify,
      activeSkills: new Set(spotify.enabled ? ['capri.spotify'] : []),
    }),
    fetchImpl: async (_url, options) => {
      prompts.push(JSON.parse(options.body));
      return response('Fixture.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Can you use Spotify?' }, () => {});
  assert.doesNotMatch(
    prompts[0].messages[0].content,
    /Settings → Skills → Spotify|spotify_control/,
  );
  assert.doesNotMatch(prompts[0].capriTurnContext ?? '', /"spotify":/);
  spotify = { enabled: true, prepared: true };
  await service.send({ id: randomUUID(), text: 'Can you use Spotify?' }, () => {});
  assert.match(prompts[1].messages[0].content, /Only when spotify_control is actually listed/);
  assert.equal(turnState(prompts[1].capriTurnContext).spotify.enabled, true);
  assert.notEqual(prompts[0].messages[0].content, prompts[1].messages[0].content);
});

test('aborted request releases the active turn; duplicates and concurrent sends are rejected', async () => {
  let received;
  const service = client({
    fetchImpl: async (_url, options) =>
      new Promise((_resolve, reject) => {
        received = true;
        options.signal.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      }),
  });
  const id = randomUUID(),
    events = [];
  const pending = service.send({ id, text: 'Wait' }, (event) => events.push(event));
  assert.ok(received);
  await assert.rejects(
    service.send({ id: randomUUID(), text: 'Overlap' }, () => {}),
    /already in progress/,
  );
  assert.equal(service.cancel(id), true);
  await pending;
  assert.equal(events.at(-1).type, 'turn.cancelled');
  assert.equal(service.active, null);
  await assert.rejects(
    service.send({ id, text: 'Wait' }, () => {}),
    /already been submitted/,
  );
  service.fetchImpl = async () => response('Recovered');
  await service.send({ id: randomUUID(), text: 'Next' }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.completed');
});
test('microphone capability reflects current capture without changing shared conversation or input', async () => {
  let microphone = false;
  const seen = [];
  const service = client({
    interfaceState: () => ({ microphone }),
    fetchImpl: async (_url, options) => {
      seen.push({ headers: options.headers, body: JSON.parse(options.body) });
      return response('Hello.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Check microphone input' }, () => {});
  microphone = true;
  await service.send({ id: randomUUID(), text: 'CHECK MICROPHONE AGAIN' }, () => {});
  assert.equal(turnState(seen[0].body.capriTurnContext).microphone, false);
  assert.equal(turnState(seen[0].body.capriTurnContext).speechLanguage, undefined);
  assert.equal(turnState(seen[1].body.capriTurnContext).microphone, true);
  assert.equal(turnState(seen[1].body.capriTurnContext).speechLanguage, 'English');
  assert.equal(seen[0].body.messages[0].content, seen[1].body.messages[0].content);
  assert.equal(seen[1].body.messages[1].content, 'CHECK MICROPHONE AGAIN');
  assert.equal(
    seen[0].headers['x-openclaw-session-key'],
    seen[1].headers['x-openclaw-session-key'],
  );
});

test('changing the UI locale does not change the English reply prompt sent to the gateway', async () => {
  let locale = 'fr';
  let conversation = 'en';
  const requests = [];
  const service = client({
    interfaceState: () => ({
      languages: { interface: locale, conversation, speech: conversation, recognition: 'fr' },
      microphone: false,
      microphoneLanguage: 'fr',
    }),
    fetchImpl: async (_url, options) => {
      requests.push(JSON.parse(options.body).messages);
      return response('Hello.');
    },
  });
  const send = () =>
    service.send({ id: randomUUID(), text: 'Bonjour, comment vas-tu ?' }, () => {});
  await send();
  locale = 'de';
  await send();
  assert.deepEqual(requests[0], requests[1]);
  assert.match(requests[0][0].content, /CURRENT CONVERSATION LANGUAGE: "English"/);
  assert.doesNotMatch(requests[0][0].content, /\b(?:French|German)\b/);
  assert.doesNotMatch(requests[0][1].content, /speechLanguage|French|German/);
  assert.equal(userText(requests[0][1].content), 'Bonjour, comment vas-tu ?');

  conversation = 'fr';
  await send();
  assert.match(requests[2][0].content, /CURRENT CONVERSATION LANGUAGE: "French"/);
});

test('social routing preserves shared history and leaves task tools available on the next turn', async () => {
  const seen = [],
    requests = [],
    events = [];
  const service = client({
    requestRouter: {
      classify: async (text, options) => {
        requests.push({ text, context: options.context });
        return { mode: 'normal', reason: 'fixture' };
      },
    },
    fetchImpl: async (_url, options) => {
      seen.push({ headers: options.headers, body: JSON.parse(options.body) });
      return response('Hello.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Hello Capri.' }, (e) => events.push(e));
  await service.send({ id: randomUUID(), text: 'Check Spotify volume.' }, (e) => events.push(e));
  assert.equal(seen[0].headers['x-capri-thinking-once'], 'off');
  assert.equal(seen[0].headers['x-capri-tools-once'], 'dialogue');
  assert.equal(seen[1].headers['x-capri-tools-once'], undefined);
  assert.equal(seen[1].headers['x-capri-thinking-once'], 'off');
  assert.equal(
    seen[0].headers['x-openclaw-session-key'],
    seen[1].headers['x-openclaw-session-key'],
  );
  assert.deepEqual(requests, [{ text: 'Check Spotify volume.', context: ['Hello Capri.'] }]);
  assert.equal(userText(seen[1].body.messages[1].content), 'Check Spotify volume.');
  assert.doesNotMatch(seen[0].body.messages[0].content, /spotify_control/);
  assert.match(seen[1].body.messages[0].content, /spotify_control/);
  assert.deepEqual(
    events.filter((e) => e.type === 'turn.routing').map((e) => e.mode),
    ['normal'],
  );
});

test('a classified conversation cannot inherit action tools, while the next feature request keeps them', async () => {
  const seen = [],
    events = [];
  const service = client({
    requestRouter: {
      classify: async (text) =>
        ['Not much, just chilling.', 'Да ничего особенного.', 'Rien de spécial.'].includes(text)
          ? { mode: 'fast', reason: 'simple-dialogue' }
          : { mode: 'normal', reason: 'unavailable' },
    },
    interfaceState: () => ({ fullComputerAccess: true }),
    computerTask: () => assert.fail('Conversation and built-in features must not control the PC'),
    fetchImpl: async (_url, options) => {
      seen.push({ headers: options.headers, body: JSON.parse(options.body) });
      return response('No worries. We can just hang out.');
    },
  });
  for (const text of [
    'Not much, just chilling.',
    'Да ничего особенного.',
    'Rien de spécial.',
    'Set a timer for ten minutes.',
    'What is my favourite game?',
  ])
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));
  for (const request of seen.slice(0, 3)) {
    assert.equal(request.headers['x-capri-tools-once'], 'dialogue');
    assert.match(request.body.messages[0].content, /Tools are unavailable/);
    assert.doesNotMatch(request.body.messages[0].content, /filesystem_control trash/);
  }
  assert.equal(seen[3].headers['x-capri-tools-once'], undefined);
  assert.match(seen[3].body.messages[0].content, /timer/);
  assert.equal(seen[4].headers['x-capri-tools-once'], 'conversation');
  assert.match(seen[4].body.messages[0].content, /memory tools/);
  assert.equal(new Set(seen.map((request) => request.headers['x-openclaw-session-key'])).size, 1);
  assert.equal(events.filter((event) => event.type === 'turn.completed').length, 5);
  assert(!events.some((event) => event.type === 'turn.failed'));
});

test('standalone local facts use text-only inference even with memory and actions enabled', async () => {
  const direct = [],
    gateway = [],
    events = [];
  const service = client({
    interfaceState: () => ({
      activeSkills: new Set(['capri.owner-memory', 'capri.timers', 'capri.calculator']),
    }),
    directLocalDialogue: async (body) => {
      direct.push(body);
      if (body.stream) return response('[[reply_to_current]]');
      return Response.json({ choices: [{ message: { content: 'Blue.' } }] });
    },
    fetchImpl: async (_url, { body, headers }) => {
      gateway.push({ body: JSON.parse(body), headers });
      return response('A gateway reply.');
    },
  });
  const send = (text) => service.send({ id: randomUUID(), text }, (event) => events.push(event));
  await send('What color is a clear daytime sky? Answer in one word.');
  assert.equal(gateway.length, 0);
  assert.deepEqual(direct.map(({ stream }) => stream), [true, false]);
  assert.equal(direct[0].tools, undefined);
  assert.match(direct[0].messages[0].content, /No labels, avatar tags/);
  assert.equal(events.at(-1).assistant.text, 'Blue.');
  await send('What is my favorite color?');
  await send('Set a timer for eight minutes.');
  assert.equal(direct.length, 2);
  assert.equal(gateway[0].headers['x-capri-tools-once'], 'conversation');
  assert.match(gateway[0].body.messages[0].content, /memory tools/);
  assert.match(gateway[1].body.messages[0].content, /timer/i);
});

test('ordinary local chat bypasses the tool loop and preserves previous turns and action routes', async () => {
  const direct = [],
    gateway = [],
    events = [];
  const service = client({
    requestRouter: {
      classify: async (text) =>
        text === 'Not much, just chilling.'
          ? { mode: 'fast', reason: 'simple-dialogue' }
          : { mode: 'normal', reason: 'unavailable' },
    },
    interfaceState: () => ({ fullComputerAccess: true, languages: { conversation: 'en' } }),
    prepareContext: () => ({ userToolContext: '\n\nUSER_TOOL_INSTRUCTIONS' }),
    avatarSprites: [{ id: 'attentive', pose: 'standing', expression: 'attentive' }],
    directLocalDialogue: async (body) => {
      direct.push(body);
      return response('[avatar:attentive]\nSounds good.');
    },
    fetchImpl: async (_url, { body, headers }) => {
      gateway.push({ body: JSON.parse(body), headers });
      return response('Timer reply.');
    },
  });
  for (const text of ['Not much, just chilling.', 'How about you?', 'Set a timer for ten minutes.'])
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));
  assert.equal(direct.length, 2);
  assert.equal(direct[1].messages[1].content, 'Not much, just chilling.');
  assert.equal(direct[1].messages[2].content, 'Sounds good.');
  assert.match(direct[0].messages[0].content, /AVATAR CONTROL/);
  assert.equal(events.find(({ type }) => type === 'turn.avatar')?.avatar.id, 'attentive');
  assert.ok(
    direct.every((body) => !body.tools && !JSON.stringify(body).includes('USER_TOOL_INSTRUCTIONS')),
  );
  assert.equal(gateway.length, 1);
  assert.equal(gateway[0].headers['x-capri-tools-once'], undefined);
  assert.match(gateway[0].body.messages[1].content, /^Set a timer/);
  assert.equal(turnState(gateway[0].body.capriTurnContext).previousDialogue, undefined);
  assert.equal(events.filter(({ type }) => type === 'turn.completed').length, 3);
});

test('standalone questions about the character being AI use local dialogue without loading tools', async () => {
  const direct = [],
    gateway = [];
  const service = client({
    interfaceState: () => ({
      languages: { conversation: 'es' },
      activeSkills: new Set(['capri.owner-memory', 'capri.timers', 'capri.calculator']),
    }),
    directLocalDialogue: async (body) => {
      direct.push(body);
      return response('Sí, soy una IA.');
    },
    fetchImpl: async (_url, { body }) => {
      gateway.push(JSON.parse(body));
      return response('Timer reply.');
    },
  });
  const text = 'eres una IA?';
  await service.send({ id: randomUUID(), text }, () => {});
  assert.equal(direct.length, 1);
  assert.equal(direct[0].messages.at(-1).content, text);
  assert.equal(direct[0].tools, undefined);
  assert.equal(gateway.length, 0);

  await service.send(
    { id: randomUUID(), text: '¿Eres una IA? Pon un temporizador de diez minutos.' },
    () => {},
  );
  assert.equal(direct.length, 1);
  assert.equal(gateway.length, 1);
});

test('a short confirmation after a direct Qwen reply keeps the immediately preceding exchange', async () => {
  const direct = [];
  const service = client({
    directLocalDialogue: async (body) => {
      direct.push(body);
      return response(
        direct.length === 1
          ? 'Would you like to stay a little longer?'
          : 'I am glad you will stay.',
      );
    },
    fetchImpl: () => assert.fail('A conversational acknowledgement should stay in direct dialogue'),
  });
  for (const text of ['How are you doing?', 'Yes.'])
    await service.send({ id: randomUUID(), text }, () => {});
  assert.equal(direct.length, 2);
  assert.deepEqual(direct[1].messages.slice(-3), [
    { role: 'user', content: 'How are you doing?' },
    { role: 'assistant', content: 'Would you like to stay a little longer?' },
    { role: 'user', content: 'Yes.' },
  ]);
});

test('LFM3 answers short follow-ups and opinions outside a previous gateway task', async () => {
  const direct = [],
    gateway = [],
    events = [];
  const stale = Array.from({ length: 60 }, (_, i) => `STALE_TIMER_NARRATION ${i}.`).join(' ');
  const service = client({
    briefLocalReplies: true,
    persona: ({ compactDialogue } = {}) =>
      compactDialogue ? 'You are Johnny.' : 'You are Johnny. STALE_LORE',
    interfaceState: () => ({ characterId: 'johnny', fullComputerAccess: true }),
    directLocalDialogue: async (body) => {
      direct.push(body);
      if (body.messages.at(-1).content === 'Thanks') {
        const events = packet('Sure. Glad ') + packet('I could help. Here is more.');
        return new Response(events, { headers: { 'content-type': 'text/event-stream' } });
      }
      return response('Good to see you.');
    },
    fetchImpl: async (_url, { body, headers }) => {
      gateway.push({ body: JSON.parse(body), headers });
      return response(gateway.length === 1 ? stale : 'Timer reply.');
    },
  });
  for (const text of [
    'Hi',
    'Set a timer for ten minutes',
    'No, nothing',
    'What?',
    '?',
    'wdym',
    'Thanks',
    'What are you talking about',
    'nah',
    'What do you think about Arasaka',
    'What do you think about it? Set a timer for ten minutes.',
  ])
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));

  assert.equal(direct.length, 9);
  assert.equal(gateway.length, 2);
  assert.ok(direct.every((body) => body.max_tokens === 128 && !body.tools));
  assert.ok(direct.every((body) => !('temperature' in body)));
  assert.ok(direct.every((body) => !JSON.stringify(body).includes('STALE_TIMER_NARRATION')));
  assert.equal(direct[1].messages[1].content, 'Hi');
  assert.equal(direct[1].messages[2].content, 'Good to see you.');
  assert.match(
    direct[2].messages.at(-1).content,
    /quoted for clarification:\n"Good to see you\."\n\nCurrent message:\nWhat\?$/,
  );
  assert.equal(direct[2].messages.length, 2);
  assert.ok(direct[3].messages.at(-1).content.endsWith('What do you mean?'));
  assert.ok(direct[4].messages.at(-1).content.endsWith('What do you mean?'));
  assert.ok(service.store.snapshot().some((entry) => entry.text === 'Sure. Glad I could help.'));
  assert.equal(service.store.snapshot().find((entry) => entry.text === 'wdym')?.role, 'user');
  assert.doesNotMatch(direct[1].messages[0].content, /STALE_LORE/);
  assert.match(direct.at(-1).messages.at(-1).content, /Cyberpunk fictional universe reference/);
  assert.ok(gateway.every(({ headers }) => headers['x-capri-tools-once'] === undefined));
  assert.ok(!events.some(({ type }) => type === 'turn.failed'));
});

test('greetings use the dialogue scope without exposing permissions, including the fast CPU route', async () => {
  for (const fullComputerAccess of [false, true]) {
    const seen = [];
    const service = client({
      interfaceState: () => ({
        fullComputerAccess,
        microphone: true,
        applications: { calculator: true },
      }),
      requestRouter: { classify: async () => ({ mode: 'fast', reason: 'simple-dialogue' }) },
      computerTask: () => assert.fail('A greeting must never run a computer task'),
      fetchImpl: async (_url, options) => {
        seen.push({ headers: options.headers, body: JSON.parse(options.body) });
        return response('Hey! Good to see you.');
      },
    });
    for (const text of ['hi capri', 'Hello.', 'Привет, Капри!', 'Salut Capri!', 'Hola Capri!'])
      await service.send({ id: randomUUID(), text }, () => {});
    for (const request of seen) {
      assert.equal(request.headers['x-capri-tools-once'], 'dialogue');
      assert.match(request.body.messages[0].content, /Answer the latest user message directly/);
      assert.doesNotMatch(
        request.body.messages[1].content,
        /fullComputerAccess|applications|microphone|screenObservation/,
      );
      assert.equal(turnState(request.body.messages[1].content).fullComputerAccess, undefined);
    }
    assert.equal(seen[0].body.messages[1].content, 'hi capri');
  }
});

test('reviewing supplied code uses text only, while a request to edit a file keeps tools', async () => {
  const scopes = [];
  const service = client({
    interfaceState: () => ({ fullComputerAccess: false }),
    fetchImpl: async (_url, { headers }) => {
      scopes.push(headers['x-capri-tools-once']);
      return response('This function always returns the same value.');
    },
  });
  for (const text of [
    'Review this code.',
    'Revise este código:\n\x60\x60\x60js\nconst value = 1;\n\x60\x60\x60',
    'Review this code and change the implementation in app.js.',
  ])
    await service.send({ id: randomUUID(), text }, () => {});
  assert.deepEqual(scopes, ['dialogue', 'dialogue', undefined]);
});

test('standalone greetings bypass stale agent context and complete despite a presentation error', async () => {
  const calls = [];
  const events = [];
  const service = client({
    interfaceState: () => ({ languages: { interface: 'en', conversation: 'ru' } }),
    requestRouter: { classify: () => assert.fail('A greeting needs no classifier') },
    computerIntent: () => assert.fail('A greeting needs no computer intent'),
    prepareContext: () => ({
      knowledgeContext: 'UNRELATED_CADDY',
      userToolContext: 'TOOL_CONTEXT',
    }),
    fetchImpl: () => assert.fail('A standalone greeting does not wait for OpenClaw'),
    directLocalDialogue: async (body) => {
      calls.push(body);
      return response('У меня всё хорошо. [[/reply_to:current]]');
    },
  });
  const send = (text) =>
    service.send({ id: randomUUID(), text }, (event) => {
      events.push(event);
      if (event.type === 'turn.completed') throw new ReferenceError('Fixture observer failed');
    });
  await send('Как дела?');
  await send('Привет, Капри Как твои дела?');
  await service.store.clear();
  await send('Как дела?');
  assert.equal(calls.length, 3);
  for (const body of calls) {
    assert.equal(body.messages.length, 2);
    assert.match(body.messages[0].content, /Test persona/);
    assert.match(body.messages[0].content, /русском языке/);
    assert.doesNotMatch(JSON.stringify(body), /UNRELATED_CADDY|TOOL_CONTEXT|permissions/);
  }
  assert.equal(events.filter(({ type }) => type === 'turn.completed').length, 3);
  assert.ok(!events.some(({ type }) => type === 'turn.failed'));
  assert.equal(service.store.snapshot().at(-1).text.trim(), 'У меня всё хорошо.');
  let previousDialogue;
  service.fetchImpl = async (_url, { body }) => {
    previousDialogue = turnState(JSON.parse(body).capriTurnContext).previousDialogue;
    return response('Сегодня всё спокойно.');
  };
  service.requestRouter = null;
  service.computerIntent = null;
  service.prepareContext = null;
  await send('Что у тебя сегодня интересного?');
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(previousDialogue?.user, 'Как дела?');
  assert.equal(previousDialogue?.reply.trim(), 'У меня всё хорошо.');
});

test('router failure falls back, while cancellation during classification sends no model request', async () => {
  let fetched = 0;
  const service = client({
    requestRouter: {
      classify: async () => {
        throw new Error('fixture failure');
      },
    },
    fetchImpl: async () => {
      fetched++;
      return response('Hello.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Hello.' }, () => {});
  assert.equal(fetched, 1);
  service.requestRouter.classify = (_text, { signal }) =>
    new Promise((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    );
  const events = [],
    id = randomUUID();
  const pending = service.send({ id, text: 'Wait.' }, (e) => events.push(e));
  service.cancel(id);
  await pending;
  assert.equal(fetched, 1);
  assert.equal(events.at(-1).type, 'turn.cancelled');
});

test('all Spotify wording reaches the model unchanged without a separate command route or invented execution results', async () => {
  const seen = [];
  const service = client({
    fetchImpl: async (url, options) => {
      assert.ok(url.endsWith('/v1/chat/completions'));
      seen.push(JSON.parse(options.body));
      return response('Confirmed by the music tool.');
    },
  });
  const inputs = [
    'Pause Spotify.',
    'Hold the music for a moment, would you?',
    'Bring it down a notch.',
    'Play the original Rosa Walton version of that Cyberpunk song.',
    'Do not change the music.',
  ];
  for (const text of inputs) await service.send({ id: randomUUID(), text }, () => {});
  assert.equal(seen.length, inputs.length);
  for (const [index, request] of seen.entries()) {
    assert.equal(request.messages.length, 2);
    assert.equal(userText(request.messages[1].content), inputs[index]);
    assert.doesNotMatch(
      request.messages[0].content,
      /CURRENT REQUEST RESULT|spotify_result>|already called spotify_control/,
    );
  }
  assert.equal(service.store.snapshot().length, inputs.length * 2);
});

test('upstream failures never become assistant text and partial output is marked incomplete', async () => {
  for (const upstream of [
    new Response('secret upstream details', { status: 401 }),
    response('Partial', ''),
    response('Partial', 'data: not-json\n\n'),
  ]) {
    const events = [],
      service = client({ fetchImpl: async () => upstream });
    await service.send({ id: randomUUID(), text: 'Hello' }, (event) => events.push(event));
    assert.equal(events.at(-1).type, 'turn.failed');
    assert.equal(events.at(-1).assistant.status, 'error');
    assert.ok(!JSON.stringify(events).includes('secret upstream details'));
    assert.equal(service.active, null);
  }
});

test('one-shot gateway reasoning stays compatible with the final desktop tool scope', async () => {
  const requests = [];
  const service = client({
    interfaceState: () => ({ fullComputerAccess: true, reasoningEffort: 'high' }),
    computerTask: () => assert.fail('The model has not requested an action'),
    fetchImpl: async (_url, { headers }) => {
      const scope = headers['x-capri-tools-once'];
      const effort = headers['x-capri-thinking-once'];
      requests.push({ scope, effort });
      // The patched OpenClaw endpoint rejects thinking on action/tool scopes.
      if (effort !== 'off' && !['conversation', 'dialogue'].includes(scope))
        return Response.json(
          {
            error: {
              type: 'invalid_request_error',
              message: 'Invalid Capri one-shot thinking mode',
            },
          },
          { status: 400 },
        );
      return response('Okay.');
    },
  });
  for (const text of ['Switch to the next tab.', 'How does a rainbow form?']) {
    const events = [];
    await service.send({ id: randomUUID(), text, thinking: true }, (event) => events.push(event));
    assert.equal(events.at(-1).type, 'turn.completed');
  }
  assert.deepEqual(requests, [
    { scope: undefined, effort: 'off' },
    { scope: 'conversation', effort: 'high' },
  ]);
});

test('response diagnostics distinguish gateway HTTP, framing, events, EOF and empty answers without private detail', async () => {
  const cases = [
    [
      () => new Response('private-http-body-canary', { status: 429 }),
      'CAPRI_GATEWAY_HTTP_ERROR',
      429,
    ],
    [() => Response.json({ private: 'private-json-body-canary' }), 'CAPRI_GATEWAY_STREAM_INVALID'],
    [() => response('', 'data: private-invalid-event-canary\n\n'), 'CAPRI_GATEWAY_EVENT_INVALID'],
    [
      () =>
        response(
          '',
          'data: ' +
            JSON.stringify({ error: { message: 'private-provider-body-canary' } }) +
            '\n\n',
        ),
      'CAPRI_GATEWAY_REPORTED_ERROR',
    ],
    [() => response('Partial', ''), 'CAPRI_GATEWAY_STREAM_INCOMPLETE'],
    [() => response(''), 'CAPRI_GATEWAY_RESPONSE_EMPTY'],
  ];
  for (const [reply, code, httpStatus] of cases) {
    let calls = 0;
    const events = [],
      service = client({
        fetchImpl: async () => {
          calls++;
          return reply();
        },
      });
    await service.send({ id: randomUUID(), text: 'Hello' }, (event) => events.push(event));
    const failure = service.diagnostics().lastFailure;
    assert.equal(events.at(-1).type, 'turn.failed');
    assert.equal(failure.code, code);
    assert.equal(failure.httpStatus, httpStatus);
    assert.equal(failure.gatewayToolScope, 'dialogue');
    assert.equal(failure.gatewayReasoningEffort, 'off');
    assert.equal(typeof failure.receivedText, 'boolean');
    assert.doesNotMatch(JSON.stringify({ failure, events }), /private-[a-z-]+-canary/);
    assert.equal(calls, 1, 'A failed turn must not be replayed.');
  }
});

test('a local greeting retries once when the model sent only hidden reasoning', async () => {
  const calls = [];
  const events = [];
  let activeCharacter = 'Johnny Silverhand';
  const service = client({
    briefLocalReplies: true,
    persona: () => `You are ${activeCharacter}.`,
    interfaceState: () => ({ characterName: activeCharacter, languages: { conversation: 'en' } }),
    directLocalDialogue: async (body) => {
      calls.push(body);
      if (activeCharacter === 'Johnny Silverhand') return response('Hey, choom.');
      if (body.stream) return response('<think>Plan a reply.</think>');
      return Response.json({ choices: [{ message: { content: 'Hey, good to see you.' } }] });
    },
    fetchImpl: () => assert.fail('A local greeting never gets replayed through action tools'),
  });
  await service.send({ id: randomUUID(), text: 'hi' }, (event) => events.push(event));
  activeCharacter = 'Capri';
  await service.send({ id: randomUUID(), text: 'hi' }, (event) => events.push(event));
  assert.equal(calls.length, 3);
  assert.equal(calls.at(-1).stream, false);
  assert.match(calls.at(-1).messages[0].content, /^Speak as Capri\./);
  assert.doesNotMatch(JSON.stringify(calls.at(-1)), /Johnny|Plan a reply/);
  assert.equal(events.at(-1).assistant.text, 'Hey, good to see you.');
  assert.equal(events.filter(({ type }) => type === 'turn.completed').length, 2);
  assert.ok(!events.some(({ type }) => type === 'turn.failed'));
});

test('a completed local gateway reply with only avatar control recovers through direct dialogue', async () => {
  const gateway = [],
    direct = [],
    events = [];
  const earlier = 'The soundtrack in this game is great.';
  const previousReply = 'The opening track really sets the mood.';
  const input = 'The acoustic tracks are my favorite part of the game.';
  const recoveredReply = 'The quieter songs stick with you.';
  const service = client({
    persona: () => 'You are Johnny Silverhand.',
    interfaceState: () => ({
      characterName: 'Johnny Silverhand',
      languages: { conversation: 'en' },
      modelToolsAvailable: true,
    }),
    avatarSprites: [{ id: 'neutral', pose: 'standing', expression: 'neutral' }],
    fetchImpl: async (_url, { body, headers }) => {
      gateway.push(JSON.parse(body).messages.at(-1).content);
      assert.equal(headers['x-capri-tools-once'], undefined, 'Use the full gateway scope');
      return response(gateway.length === 1 ? previousReply : '[avatar:neutral]');
    },
    directLocalDialogue: async (body) => {
      direct.push(body);
      return Response.json({
        choices: [
          { message: { content: '<think>Private reasoning.</think>[avatar:neutral]\n' + recoveredReply } },
        ],
      });
    },
  });
  await service.send({ id: randomUUID(), text: earlier }, () => {});
  await service.send({ id: randomUUID(), text: input }, (event) => events.push(event));

  assert.deepEqual(gateway, [earlier, input]);
  assert.equal(direct.length, 1);
  assert.equal(direct[0].stream, false);
  assert.equal(direct[0].tools, undefined);
  assert.match(direct[0].messages[0].content, /Johnny Silverhand/u);
  assert.deepEqual(direct[0].messages.slice(-3), [
    { role: 'user', content: earlier },
    { role: 'assistant', content: previousReply },
    { role: 'user', content: input },
  ]);
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, recoveredReply);
  assert.equal(service.store.snapshot().at(-1).text, recoveredReply);
  assert.doesNotMatch(JSON.stringify(events), /Private reasoning|\[avatar:/u);
});

test('a completed local gateway reply with tool activity and no visible text is never replayed', async () => {
  let gatewayCalls = 0;
  let directCalls = 0;
  const events = [];
  const service = client({
    interfaceState: () => ({ modelToolsAvailable: true }),
    fetchImpl: async (_url, { headers }) => {
      gatewayCalls++;
      assert.equal(headers['x-capri-tools-once'], undefined, 'Use the full gateway scope');
      const progress = ['start', 'result']
        .map((phase) =>
          `data: ${JSON.stringify({
            capri: { type: 'tool', phase, name: 'time_control', callId: 'clock-1' },
          })}\n\n`,
        )
        .join('');
      return new Response(progress + packet('[avatar:neutral]') + 'data: [DONE]\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      });
    },
    directLocalDialogue: async () => {
      directCalls++;
      return Response.json({ choices: [{ message: { content: 'An unverified reply.' } }] });
    },
  });
  await service.send(
    { id: randomUUID(), text: 'The acoustic tracks are my favorite part of the game.' },
    (event) => events.push(event),
  );

  assert.equal(gatewayCalls, 1);
  assert.equal(directCalls, 0);
  assert.deepEqual(
    events.filter(({ type }) => type === 'turn.tool').map(({ phase }) => phase),
    ['start', 'result'],
  );
  assert.equal(events.at(-1).type, 'turn.failed');
  assert.equal(service.diagnostics().lastFailure.code, 'CAPRI_GATEWAY_RESPONSE_EMPTY');
});

test('empty external-model replies use the existing API message and network diagnostics retain only known codes', async () => {
  const events = [],
    service = client({ externalInference: true, fetchImpl: async () => response('') });
  await service.send({ id: randomUUID(), text: 'Hello' }, (event) => events.push(event));
  assert.equal(events.at(-1).message, 'API model returned no text.');
  assert.equal(service.diagnostics().lastFailure.code, 'CAPRI_GATEWAY_RESPONSE_EMPTY');
  for (const code of ['UND_ERR_CONNECT_TIMEOUT', 'private-network-detail-canary']) {
    const failed = client({
      fetchImpl: async () => {
        throw new TypeError('private-network-message-canary', { cause: { code } });
      },
    });
    await failed.send({ id: randomUUID(), text: 'Hello' }, () => {});
    assert.equal(
      failed.diagnostics().lastFailure.networkCode,
      code.startsWith('UND_') ? code : undefined,
    );
    assert.doesNotMatch(JSON.stringify(failed.diagnostics()), /private-network/);
  }
});

test('a completed chat reply wrapped inside an invalid avatar marker is delivered once', async () => {
  const expected = "Six years already? That's enough time for the soundtrack to feel like home.";
  let calls = 0;
  const service = client({
    externalInference: true,
    requestRouter: { classify: async () => ({ mode: 'fast', reason: 'simple-dialogue' }) },
    fetchImpl: async (_url, { headers }) => {
      assert.equal(headers['x-capri-tools-once'], 'dialogue');
      calls++;
      return new Response(
        (calls === 1
          ? packet('The soundtrack is great.')
          : packet('[av') + packet('atar:' + expected) + packet(']')) + 'data: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  const earlier = [];
  await service.send({ id: randomUUID(), text: 'Hello!' }, (event) => earlier.push(event));
  assert.equal(earlier.at(-1).type, 'turn.completed');
  const events = [];
  await service.send(
    { id: randomUUID(), text: 'It has been six years since I first played this game.' },
    (event) => events.push(event),
  );
  assert.equal(calls, 2);
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(service.store.snapshot().at(-1).text, expected);
  assert.doesNotMatch(JSON.stringify(events), /\[avatar:/u);
});

test('a tool-free external turn does not request gateway tools and explains a provider size rejection', async () => {
  for (const reply of [
    Response.json({ error: 'private-canary' }, { status: 413 }),
    response('', 'data: {"error":{"message":"413 Request Entity Too Large private-canary"}}\n\n'),
  ]) {
    const events = [];
    const service = client({
      externalInference: true,
      interfaceState: () => ({ modelToolsAvailable: false }),
      fetchImpl: async (_url, { headers }) => {
        assert.equal(headers['x-capri-tools-once'], 'dialogue');
        return reply;
      },
    });
    await service.send({ id: randomUUID(), text: 'Tell me about forest ecology' }, (event) =>
      events.push(event),
    );
    assert.match(events.at(-1).message, /HTTP 413.*request is too large/u);
    assert.equal(service.diagnostics().lastFailure.httpStatus, 413);
    assert.doesNotMatch(JSON.stringify(events), /private-canary/u);
  }
});

test('external chat preserves provider HTTP 404 without exposing its response body', async () => {
  for (const error of [
    { status: 404, message: 'private-canary' },
    { message: 'API provider returned HTTP 404. private-canary' },
  ]) {
    const events = [];
    const service = client({
      externalInference: true,
      fetchImpl: async () => response('', `data: ${JSON.stringify({ error })}\n\n`),
    });
    await service.send({ id: randomUUID(), text: 'Hello' }, (event) => events.push(event));
    assert.match(events.at(-1).message, /HTTP 404.*base URL.*model ID/u);
    assert.equal(service.diagnostics().lastFailure.httpStatus, 404);
    assert.doesNotMatch(JSON.stringify(events), /private-canary/u);
  }
});

test('input, output and endpoints are bounded; output overflow still finalizes the turn', async () => {
  for (const text of ['', ' ', 'x'.repeat(8001), 'bad\0text'])
    assert.throws(() => validateInput({ id: randomUUID(), text }));
  assert.throws(() => client({ gatewayUrl: 'https://example.com' }), /loopback/);
  const events = [],
    service = client({ fetchImpl: async () => response('x'.repeat(65537)) });
  await service.send({ id: randomUUID(), text: 'Hello' }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.failed');
  assert.equal(service.active, null);
});

test('silent SSE keepalives and avatar markers cannot keep a turn waiting indefinitely', async () => {
  for (const prefix of ['', '[avatar:neutral]']) {
    const events = [];
    let calls = 0,
      aborted = false;
    const service = client({
      firstTextTimeoutMs: 35,
      fetchImpl: async (_url, { signal }) => {
        calls++;
        return new Response(
          new ReadableStream({
            start(stream) {
              if (prefix) stream.enqueue(Buffer.from(packet(prefix)));
              const heartbeat = setInterval(
                () => stream.enqueue(Buffer.from(': keepalive\n\n')),
                5,
              );
              signal.addEventListener(
                'abort',
                () => {
                  aborted = true;
                  clearInterval(heartbeat);
                  stream.error(signal.reason);
                },
                { once: true },
              );
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        );
      },
    });
    await service.send({ id: randomUUID(), text: 'Wait silently.' }, (event) => events.push(event));
    assert.equal(aborted, true);
    assert.equal(calls, 1, 'Never automatically replay a potentially completed tool action');
    assert.equal(events.at(-1).type, 'turn.failed');
    assert.match(events.at(-1).message, /too long/);
    assert.equal(service.active, null);
    assert.equal(service.diagnostics().lastFailure.phase, 'model');
    assert.equal(service.diagnostics().lastFailure.errorName, 'TimeoutError');
    assert.equal(service.diagnostics().lastFailure.replyStage, prefix ? 'delta' : 'headers');
    assert.equal(service.diagnostics().lastFailure.replyDeadlineKind, 'first-text');
    assert.equal(service.diagnostics().lastFailure.replyDeadlineMs, 35);
    assert.ok(!JSON.stringify(service.diagnostics()).includes('Wait silently.'));
    service.fetchImpl = async () => response('Recovered.');
    await service.send({ id: randomUUID(), text: 'Continue.' }, (event) => events.push(event));
    assert.equal(events.at(-1).type, 'turn.completed');
  }
});

test('context and CPU routing do not spend the first model text budget on a cold machine', async () => {
  const events = [];
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let requests = 0;
  const service = client({
    timeoutMs: 1000,
    firstTextTimeoutMs: 40,
    prepareContext: async () => {
      await pause(65);
      return {};
    },
    requestRouter: {
      classify: async () => {
        await pause(65);
        return { mode: 'normal' };
      },
    },
    fetchImpl: async (_url, { signal }) => {
      requests++;
      assert.equal(signal.aborted, false);
      return response('Here I am.');
    },
  });
  await service.send({ id: randomUUID(), text: 'Hello.' }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'Here I am.');
  assert.equal(requests, 1);
  assert.equal(service.diagnostics().lastFailure, null);
});

test('preparation still obeys the overall request limit without making an inference request', async () => {
  const events = [];
  const service = client({
    timeoutMs: 45,
    firstTextTimeoutMs: 10,
    prepareContext: (_input, { signal }) =>
      new Promise((_resolve, reject) => {
        const hold = setTimeout(() => reject(new Error('test exceeded its safety bound')), 1000);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(hold);
            reject(signal.reason);
          },
          { once: true },
        );
      }),
    fetchImpl: () => assert.fail('model request started after preparation expired'),
  });
  await service.send({ id: randomUUID(), text: 'Look at the screen.' }, (event) =>
    events.push(event),
  );
  assert.equal(events.at(-1).type, 'turn.failed');
  assert.equal(service.diagnostics().lastFailure.phase, 'context');
  assert.equal(service.diagnostics().lastFailure.errorName, 'TimeoutError');
  assert.equal(service.active, null);
});

test('first-text watchdog is cleared after visible prose and does not cut a healthy long reply', async () => {
  const events = [],
    service = client({
      firstTextTimeoutMs: 20,
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            start(stream) {
              stream.enqueue(Buffer.from(packet('Hello.')));
              setTimeout(() => {
                stream.enqueue(Buffer.from('data: [DONE]\n\n'));
                stream.close();
              }, 55);
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    });
  await service.send({ id: randomUUID(), text: 'Hello.' }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'Hello.');
});

test('real tool progress grants bounded execution time and a fresh final-answer window', async () => {
  const events = [],
    progress = (phase, callId = 'music-1') =>
      'data: ' +
      JSON.stringify({ capri: { type: 'tool', phase, name: 'spotify_control', callId } }) +
      '\n\n';
  const service = client({
    firstTextTimeoutMs: 25,
    toolTimeoutMs: 100,
    fetchImpl: async (_url, { headers, signal }) => {
      assert.equal(headers['x-capri-tool-progress'], '1');
      return new Response(
        new ReadableStream({
          start(stream) {
            stream.enqueue(Buffer.from(progress('start')));
            const result = setTimeout(() => stream.enqueue(Buffer.from(progress('result'))), 45);
            const final = setTimeout(() => {
              stream.enqueue(Buffer.from(packet('Playing your song.') + 'data: [DONE]\n\n'));
              stream.close();
            }, 60);
            signal.addEventListener(
              'abort',
              () => {
                clearTimeout(result);
                clearTimeout(final);
                stream.error(signal.reason);
              },
              { once: true },
            );
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  await service.send({ id: randomUUID(), text: 'Play a song in Spotify.' }, (event) =>
    events.push(event),
  );
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'Playing your song.');
  assert.deepEqual(
    events.filter((e) => e.type === 'turn.tool').map((e) => e.phase),
    ['start', 'result'],
  );
});

test('duplicate tool starts and unmatched results cannot postpone a stalled action forever', async () => {
  const events = [];
  let calls = 0;
  const service = client({
    firstTextTimeoutMs: 20,
    toolTimeoutMs: 40,
    fetchImpl: async (_url, { signal }) => {
      calls++;
      return new Response(
        new ReadableStream({
          start(stream) {
            const progress = (value) =>
              stream.enqueue(
                Buffer.from(
                  'data: ' +
                    JSON.stringify({ capri: { type: 'tool', name: 'spotify_control', ...value } }) +
                    '\n\n',
                ),
              );
            progress({ phase: 'start', callId: 'music-1' });
            const tick = setInterval(() => {
              progress({ phase: 'start', callId: 'music-1' });
              progress({ phase: 'result', callId: 'unknown' });
            }, 5);
            signal.addEventListener(
              'abort',
              () => {
                clearInterval(tick);
                stream.error(signal.reason);
              },
              { once: true },
            );
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  await service.send({ id: randomUUID(), text: 'Play a song.' }, (event) => events.push(event));
  assert.equal(calls, 1);
  assert.equal(events.at(-1).type, 'turn.failed');
  assert.match(events.at(-1).message, /Check the player before trying again/);
  assert.equal(events.filter((e) => e.type === 'turn.tool').length, 1);
});

test('the absolute request deadline still bounds a sequence of new tool calls', async () => {
  const events = [];
  const service = client({
    timeoutMs: 60,
    firstTextTimeoutMs: 20,
    toolTimeoutMs: 40,
    fetchImpl: async (_url, { signal }) =>
      new Response(
        new ReadableStream({
          start(stream) {
            let sequence = 0;
            const progress = () =>
              stream.enqueue(
                Buffer.from(
                  'data: ' +
                    JSON.stringify({
                      capri: {
                        type: 'tool',
                        phase: 'start',
                        name: 'spotify_control',
                        callId: 'music-' + sequence++,
                      },
                    }) +
                    '\n\n',
                ),
              );
            progress();
            const tick = setInterval(progress, 10);
            signal.addEventListener(
              'abort',
              () => {
                clearInterval(tick);
                stream.error(signal.reason);
              },
              { once: true },
            );
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  });
  await service.send({ id: randomUUID(), text: 'Play music.' }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.failed');
  assert.equal(service.active, null);
});

test('display journal restores completed history and marks unfinished work as interrupted', async () => {
  const journal = store();
  const entry = {
    id: randomUUID(),
    turnId: randomUUID(),
    role: 'assistant',
    text: '<img src=x onerror=alert(1)>',
    status: 'streaming',
    createdAt: new Date().toISOString(),
  };
  await journal.put(entry);
  const restored = new TranscriptStore(journal.file);
  assert.equal(restored.snapshot()[0].status, 'interrupted');
  assert.equal(restored.snapshot()[0].text, entry.text);
  assert.equal(JSON.parse(readFileSync(journal.file, 'utf8')).schemaVersion, 1);
  writeFileSync(journal.file, 'broken');
  const invalid = new TranscriptStore(journal.file);
  assert.deepEqual(invalid.snapshot(), []);
  assert.ok(invalid.warning);
});

test('journal size bound also accounts for the actual formatted file on disk', async () => {
  const journal = store();
  for (let index = 0; index < 36; index++)
    journal.put({
      id: randomUUID(),
      turnId: randomUUID(),
      role: 'assistant',
      text: 'x'.repeat(65500),
      status: 'complete',
      createdAt: new Date().toISOString(),
    });
  await journal.flush();
  assert.ok(readFileSync(journal.file).length <= 2 * 1024 * 1024);
  const restored = new TranscriptStore(journal.file);
  assert.equal(restored.warning, null);
  assert.equal(restored.snapshot().length, journal.snapshot().length);
});

test('a failed overlapping transcript write preserves the last journal and retries the latest revision', async () => {
  const file = store().file;
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  let writing = 0;
  let writes = 0;
  let fail = true;
  const journal = new TranscriptStore(file, {
    async write(target, text) {
      assert.equal(++writing, 1, 'Only one writer owns the journal');
      try {
        if (++writes === 2) {
          started.resolve();
          await release.promise;
        }
        if (writes > 1 && fail) throw new Error('Synthetic disk failure');
        writeFileSync(target, text);
      } finally {
        writing--;
      }
    },
  });
  const entry = {
    id: 'journal-fixture',
    turnId: 'turn-fixture',
    role: 'assistant',
    text: 'Previous checkpoint',
    status: 'complete',
    createdAt: new Date().toISOString(),
  };
  await journal.put(entry);
  const pending = journal.put({ ...entry, text: 'Superseded checkpoint' });
  await started.promise;
  try {
    assert.equal(journal.put({ ...entry, text: 'Newest checkpoint' }), pending);
    assert.equal(journal.snapshot()[0].text, 'Newest checkpoint');
    assert.equal(new TranscriptStore(file).snapshot()[0].text, 'Previous checkpoint');
  } finally {
    release.resolve();
  }
  assert.equal(await pending, false);
  assert.ok(journal.warning);
  assert.equal(new TranscriptStore(file).snapshot()[0].text, 'Previous checkpoint');
  fail = false;
  assert.equal(await journal.flush(), true);
  assert.equal(new TranscriptStore(file).snapshot()[0].text, 'Newest checkpoint');
  assert.equal(journal.warning, null);
});

test('a missed first-text deadline gives the next local turn a longer prefill allowance', async () => {
  const budgets = [];
  const service = client({
    firstTextTimeoutMs: 15,
    timeoutMs: 400,
    prepareModel: async ({ prefillTokensPerSecond }) => {
      budgets.push(prefillTokensPerSecond);
      return {
        conversationBudget: { firstTextTimeoutMs: 30, promptTokens: 9000, source: 'gateway-usage' },
      };
    },
    fetchImpl: async (_url, { signal }) => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      signal.throwIfAborted();
      return response('Ready.');
    },
  });
  const events = [];
  await service.send({ id: randomUUID(), text: 'Hello.' }, (event) => events.push(event));
  assert.equal(events.at(-1).type, 'turn.failed');
  assert.equal(service.diagnostics().lastFailure.replyDeadlineKind, 'first-text');
  assert.ok(service.prefillRate.tokensPerSecond > 0);
  await service.send({ id: randomUUID(), text: 'Hello again.' }, (event) => events.push(event));
  assert.deepEqual(budgets, [null, service.prefillRate.tokensPerSecond]);
});


test('scoped text dialogue shares owner journal and isolates guest history without tool routes', async () => {
  const calls = [], events = [];
  const service = client({ fetchImpl: () => assert.fail('No gateway route permitted'),
    persona: () => assert.fail('No owner persona or workspace permitted'),
    localTools: () => assert.fail('No tool discovery permitted') });
  const guestScope = 'a'.repeat(64);
  const adapter = {
    allowed: () => true,
    emit: (event) => events.push(event),
    complete: async (messages) => {
      calls.push(messages);
      assert.throws(() => service.assertToolAllowed('time_control', {}), /unavailable/);
      return 'Reply ' + calls.length;
    },
  };
  const turn = (role, source, text, scope = role === 'owner' ? 'owner' : guestScope) =>
    service.sendScopedText({ role, source, text, scope, requestId: randomUUID() }, adapter);
  await turn('owner', 'desktop', 'OWNER_DESKTOP_MARKER');
  await turn('guest', 'telegram', 'GUEST_MARKER');
  await turn('owner', 'telegram', 'OWNER_TELEGRAM_MARKER');
  await turn('guest', 'telegram', 'Guest follow-up');
  await turn('owner', 'desktop', 'Owner follow-up');
  assert.match(JSON.stringify(calls[2]), /OWNER_DESKTOP_MARKER/);
  assert.match(JSON.stringify(calls[4]), /OWNER_TELEGRAM_MARKER/);
  assert.match(JSON.stringify(calls[3]), /GUEST_MARKER/);
  assert(!JSON.stringify(calls[1]).includes('OWNER_DESKTOP_MARKER'));
  assert(!JSON.stringify(calls[3]).includes('OWNER_TELEGRAM_MARKER'));
  assert(!JSON.stringify(calls[4]).includes('GUEST_MARKER'));
  assert(!JSON.stringify(service.store.snapshot()).includes('GUEST_MARKER'));
  assert.equal(events.filter((event) => event.type === 'turn.completed').length, 3);
  assert(service.store.snapshot().some((row) => row.source === 'telegram'));
  await turn('guest', 'telegram', 'Changed pairing', 'b'.repeat(64));
  assert(!JSON.stringify(calls.at(-1)).includes('GUEST_MARKER'));
  await turn('guest', 'telegram', 'First guest returns', guestScope);
  assert.match(JSON.stringify(calls.at(-1)), /GUEST_MARKER/);
  assert(!JSON.stringify(calls.at(-1)).includes('Changed pairing'));
  await assert.rejects(turn('guest', 'desktop', 'Invalid origin'), /unavailable/);
  service.clearScopedGuest();
  await turn('guest', 'telegram', 'New guest history', 'b'.repeat(64));
  assert(!JSON.stringify(calls.at(-1)).includes('Changed pairing'));
});

test('scoped text locks concurrent turns and rechecks permission before committing', async () => {
  const service = client();
  let permitted = true, finish;
  const adapter = { allowed: () => permitted,
    complete: () => new Promise((resolve) => { finish = resolve; }) };
  const input = { role: 'owner', scope: 'owner', source: 'telegram', requestId: randomUUID(), text: 'synthetic' };
  const pending = service.sendScopedText(input, adapter);
  await assert.rejects(service.sendScopedText({ ...input, requestId: randomUUID() }, adapter), /progress/);
  permitted = false;
  finish('Not authorized anymore');
  await assert.rejects(pending, /permission changed/);
  assert.equal(service.store.snapshot().length, 0);
  assert.equal(service.active, null);
});


test('scoped character dialogue uses separate host persona sources and public Night City vocabulary', async () => {
  const calls = [];
  let ownerReads = 0, guestReads = 0;
  const service = client({
    persona: () => assert.fail('Ordinary owner persona must not be used by scoped dialogue'),
    localTools: () => assert.fail('No tool discovery permitted'),
  });
  const adapter = {
    allowed: () => true,
    characterId: 'capri',
    characterName: 'Capri',
    ownerPersona: () => { ownerReads++; return 'OWNER_PERSONA_SECRET'; },
    guestPersona: () => { guestReads++; return 'PUBLIC_CAPRI_PERSONA'; },
    complete: async (messages) => { calls.push(messages); return 'Synthetic answer'; },
  };
  const turn = (role, text, overrides = {}) => service.sendScopedText({
    role, scope: role === 'owner' ? 'owner' : 'c'.repeat(64),
    requestId: randomUUID(), text, source: 'telegram',
  }, { ...adapter, ...overrides });
  await turn('guest', 'Привет!');
  assert.equal(ownerReads, 0);
  assert.equal(guestReads, 1);
  assert.match(calls[0][0].content, /PUBLIC_CAPRI_PERSONA/);
  assert.match(calls[0][0].content, /Night City slang/);
  assert.match(calls[0][0].content, /чумба/);
  assert.match(calls[0][0].content, /нова/);
  assert(!calls[0][0].content.includes('choom:'));
  assert.match(calls[0][0].content, /separate guest/);
  assert.match(calls[0][0].content, /No tools, files, screens/);
  assert(!JSON.stringify(calls[0]).includes('OWNER_PERSONA_SECRET'));
  await turn('owner', 'Hello');
  assert.equal(ownerReads, 1);
  assert.match(calls[1][0].content, /OWNER_PERSONA_SECRET/);
  assert(!JSON.stringify(calls[1]).includes('PUBLIC_CAPRI_PERSONA'));
  await turn('guest', 'Что значит чумба?');
  assert.equal(ownerReads, 1);
  assert.match(calls[2][0].content, /Fictional Night City slang for context/);
  assert(!JSON.stringify(calls[2]).includes('OWNER_PERSONA_SECRET'));
  await turn('guest', 'Hello', {
    characterId: 'other-character', characterName: 'Other',
    guestPersona: () => 'PUBLIC_OTHER_PERSONA',
  });
  assert.match(calls[3][0].content, /PUBLIC_OTHER_PERSONA/);
  assert(!calls[3][0].content.includes('use occasional natural Night City slang'));
});


test('scoped response preferences affect only the requested reply and preserve clarification', async () => {
  const service=client(), calls=[], styles=[];
  const adapter={allowed:()=>true,guestPersona:style=>{styles.push(style);return 'PUBLIC CHARACTER';},
    complete:async messages=>{calls.push(messages);return 'Synthetic';}};
  for(const response of [{style:'wild',length:'brief',followups:'necessary'},{style:'business',length:'detailed',followups:'natural'}]){
    await service.sendScopedText({role:'guest',scope:'d'.repeat(64),source:'telegram',text:'Hi',requestId:randomUUID(),response},adapter);
  }
  assert.deepEqual(styles,['wild','business']);
  assert.match(calls[0][0].content,/Prefer concise answers/);
  assert.match(calls[0][0].content,/only when essential information is missing/);
  assert.match(calls[1][0].content,/Give useful detail/);
  assert.match(calls[1][0].content,/genuinely relevant conversational question/);
  assert.match(calls[0][0].content,/directly in your character's voice/);
  assert.match(calls[0][0].content,/language of the latest user request/);
  assert.match(calls[0][0].content,/Preserve necessary names, quotations, source code and requested translations/);
  assert.match(calls[0][0].content,/screen, temperature, processes/);
  assert.match(calls[0][0].content,/Do not invent observations/);
});


test('new scoped context is account local, non-destructive and shared by owner Desktop and Telegram', async () => {
  const service = client(), calls = [];
  const adapter = { allowed: () => true, complete: async (messages) => {
    calls.push(messages); return 'Synthetic answer';
  } };
  const turn = (role, scope, text, source = 'telegram') =>
    service.sendScopedText({ role, scope, source, text, requestId: randomUUID() }, adapter);
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  await turn('owner', 'owner', 'OWNER_OLD', 'desktop');
  await turn('guest', a, 'GUEST_A_OLD');
  await turn('guest', b, 'GUEST_B_OLD');
  const before = service.store.snapshot();
  assert.equal(service.resetScopedContext({ role: 'guest', scope: 'owner' }), false);
  assert.equal(service.resetScopedContext({ role: 'guest', scope: a }), true);
  await turn('guest', a, 'Guest A fresh');
  assert.equal(calls.at(-1).length, 2);
  await turn('guest', b, 'Guest B continuation');
  assert.match(JSON.stringify(calls.at(-1)), /GUEST_B_OLD/);
  assert(!JSON.stringify(calls.at(-1)).includes('GUEST_A_OLD'));
  assert.equal(await service.resetScopedContext({ role: 'owner', scope: 'owner' }), true);
  assert.deepEqual(service.store.snapshot(), before);
  await turn('owner', 'owner', 'OWNER_NEW');
  assert.equal(calls.at(-1).length, 2);
  await turn('owner', 'owner', 'Desktop follow-up', 'desktop');
  assert.match(JSON.stringify(calls.at(-1)), /OWNER_NEW/);
  assert(!JSON.stringify(calls.at(-1)).includes('OWNER_OLD'));
  assert(service.store.snapshot().some(row => row.text === 'OWNER_OLD'));
  const restored = client({store: new TranscriptStore(service.store.file)});
  assert(restored.store.snapshot().some(row => row.text === 'OWNER_OLD'));
  assert(!restored.turnHistory().some(row => row.text === 'OWNER_OLD'));
  await restored.sendScopedText({ role:'owner', scope:'owner', source:'telegram',
    text:'After restart', requestId:randomUUID() }, adapter);
  assert.match(JSON.stringify(calls.at(-1)), /OWNER_NEW/);
  assert(!JSON.stringify(calls.at(-1)).includes('OWNER_OLD'));
  await turn('guest', b, 'Guest B still intact');
  assert.match(JSON.stringify(calls.at(-1)), /GUEST_B_OLD/);
  let finish;
  const running = service.sendScopedText({ role:'guest', scope:a, source:'telegram',
    text:'Active A', requestId:randomUUID() }, {allowed:()=>true, complete:()=>new Promise(resolve=>{finish=resolve;})});
  assert.equal(service.resetScopedContext({role:'guest',scope:a}),false);
  assert.equal(service.resetScopedContext({role:'owner',scope:'owner'}),false);
  assert.equal(service.resetScopedContext({role:'guest',scope:b}),true);
  finish('Active answer');
  await running;
  await turn('guest', b, 'Guest B fresh');
  assert.equal(calls.at(-1).length,2);
});


test('scoped prompt resolves delivery conflicts, localizes public slang and distinguishes guest memory', async () => {
  const service = client(), calls = [];
  const factory = "PUBLIC_CHARACTER. Follow the owner's lead. Answer the owner's actual question.";
  const adapter = {
    allowed: () => true, characterId: 'capri', characterName: 'Capri',
    ownerPersona: style => communicationInstruction(style, 'capri') + '\n' + factory,
    guestPersona: style => communicationInstruction(style, 'capri') + '\n' + factory,
    complete: async messages => { calls.push(messages); return 'Synthetic answer'; },
  };
  const turn = (role, text, style, followups = 'necessary') => service.sendScopedText({
    role, scope: role === 'owner' ? 'owner' : 'e'.repeat(64), source:'telegram',
    requestId:randomUUID(),text,response:{style,followups,length:'auto'},
  },adapter);
  await turn('guest','Привет!','wild');
  const ru = calls.at(-1)[0].content;
  assert.match(ru,/COMMUNICATION STYLE: wild/);
  assert.match(ru,/чумба: Друг/);
  assert.match(ru,/гонк:/);
  assert(!ru.includes('choom: Friend'));
  assert.match(ru,/Follow the current user's lead/);
  assert.match(ru,/cannot save, edit or verify durable memory/);
  assert.match(ru,/A greeting can be answered warmly without asking/);
  await turn('guest','Что значит чумба?','business');
  const business = calls.at(-1)[0].content;
  assert.equal((business.match(/^COMMUNICATION STYLE:/gmu)??[]).length,1);
  assert.match(business,/COMMUNICATION STYLE: business/);
  assert.match(business,/CURRENT DELIVERY PRIORITY:/);
  assert.match(business,/Omit banter, nicknames, profanity and decorative metaphors/);
  assert(!business.includes('use occasional natural Night City slang'));
  assert.match(business,/чумба: Друг/);
  assert(calls.at(-1).length>2);
  await turn('guest','Hello!','romantic','natural');
  const en = calls.at(-1)[0].content;
  assert.match(en,/choom: Friend/);
  assert(!en.includes('чумба: Друг'));
  assert.match(en,/address the current user directly/);
  assert(!en.includes('address the owner directly'));
  assert.match(en,/genuinely relevant conversational question/);
  assert(!en.includes('A greeting can be answered warmly without asking'));
  await turn('owner','Hello!','neutral');
  assert.match(calls.at(-1)[0].content,/Follow the owner's lead/);
  assert.match(calls.at(-1)[0].content,/cannot save, edit or verify durable memory/);
});


test('logical transcript reset is durable, preserves archive and fails without claiming success', async () => {
  const file = path.join(fixtureDirectory('context-reset'), 'transcript.json');
  let fail = false;
  const journal = new TranscriptStore(file, {write: async (target, text) => {
    if (fail) throw Error('Synthetic write failure');
    writeFileSync(target, text);
  }});
  const entry = { id:randomUUID(), turnId:randomUUID(), role:'user', text:'OLD_MARKER',
    status:'complete', createdAt:new Date().toISOString() };
  assert.equal(await journal.put(entry), true);
  fail = true;
  assert.equal(await journal.excludeContext(), false);
  assert.deepEqual(journal.contextSnapshot(), [entry]);
  assert.deepEqual(new TranscriptStore(file).contextSnapshot(), [entry]);
  fail = false;
  const reset = journal.excludeContext();
  assert.throws(() => journal.put({...entry,id:randomUUID()}));
  assert.throws(() => journal.clear());
  assert.equal(await reset, true);
  assert.deepEqual(journal.snapshot(), [entry]);
  assert.deepEqual(journal.contextSnapshot(), []);
  const restored = new TranscriptStore(file);
  assert.deepEqual(restored.snapshot(), [entry]);
  assert.deepEqual(restored.contextSnapshot(), []);
  await restored.put({...entry, text:'Updated archived row'});
  assert.deepEqual(restored.contextSnapshot(), []);
  const next = {...entry, id:randomUUID(), turnId:randomUUID(), text:'NEW_MARKER'};
  await restored.put({...next, contextExcluded:true});
  assert.deepEqual(restored.contextSnapshot(), [next]);
  await restored.clear();
  assert.deepEqual(new TranscriptStore(file).snapshot(), []);
});


test('owner Telegram text reaches an ordinary tool-free gateway turn as quoted data, not privileged prompt', async () => {
  const requests = [], scoped = [];
  const service = client({ externalInference: true,
    interfaceState: () => ({modelToolsAvailable:false}),
    requestRouter: {classify: async () => ({mode:'fast',reason:'simple-dialogue'})},
    fetchImpl: async (_url, options) => {
      requests.push({headers:options.headers,body:JSON.parse(options.body)});
      return response('DESKTOP_MARKER_42');
    },
  });
  const adapter = {allowed:()=>true, complete:async messages=>{scoped.push(messages);return 'Synthetic remote reply';}};
  const remote = text=>service.sendScopedText({role:'owner',scope:'owner',source:'telegram',text,requestId:randomUUID()},adapter);
  await remote('REMOTE_MARKER_41');
  const question = 'What did I just say?';
  await service.send({id:randomUUID(),text:question},()=>{});
  assert.equal(requests.length,1);
  assert.equal(requests[0].headers['x-capri-tools-once'],'dialogue');
  assert.equal(requests[0].body.messages.at(-1).content,question);
  assert.doesNotMatch(requests[0].body.messages[0].content,/REMOTE_MARKER_41/);
  assert.match(requests[0].body.capriTurnContext,/REMOTE_MARKER_41/);
  assert.match(requests[0].body.capriTurnContext,/quoted as historical data/);
  await remote('Recall my desktop marker');
  assert.doesNotMatch(JSON.stringify(scoped.at(-1)),/DESKTOP_MARKER_42/,
    'An opaque gateway result cannot authorize itself for Telegram');
  assert.equal(await service.resetScopedContext({role:'owner',scope:'owner'}),true);
  await service.send({id:randomUUID(),text:question},()=>{});
  assert.doesNotMatch(requests.at(-1).body.capriTurnContext??'',/REMOTE_MARKER_41/);
});

test('owner shared text ignores legacy, private protocol, action and incomplete rows', async () => {
  const service = client(), calls = [];
  const adapter = {allowed:()=>true,complete:async messages=>{calls.push(messages);return 'Synthetic reply';}};
  for (const [marker,extra] of [
    ['LEGACY_MARKER',{}], ['ACTION_MARKER',{sharedOwnerText:true,sharedOwnerTextVersion:1,computerTask:{status:'complete'}}],
    ['PROTOCOL_MARKER desktop_control',{sharedOwnerText:true,sharedOwnerTextVersion:1}],
    ['FAILED_MARKER',{sharedOwnerText:true,sharedOwnerTextVersion:1,status:'error'}],
  ]) {
    const turnId=randomUUID(), common={turnId,status:'complete',source:'desktop',createdAt:new Date().toISOString()};
    await service.store.putMany([{...common,id:randomUUID(),role:'user',text:marker},
      {...common,id:randomUUID(),role:'assistant',text:marker,...extra}]);
  }
  await service.sendScopedText({role:'owner',scope:'owner',source:'telegram',text:'Current question',requestId:randomUUID()},adapter);
  assert.doesNotMatch(JSON.stringify(calls[0]),/LEGACY_MARKER|ACTION_MARKER|PROTOCOL_MARKER|FAILED_MARKER/);
});


test('shared owner reset persists intent before gateway mutation and recovers after restart', async () => {
  const service = client(), journal = service.store;
  const adapter = {allowed:()=>true,complete:async()=> 'Synthetic reply'};
  const turn = (target, text) => target.sendScopedText({role:'owner',scope:'owner',source:'telegram',
    requestId:randomUUID(),text},adapter);
  await turn(service, 'OLD_OWNER_MARKER');
  const archive = journal.snapshot();
  let gatewayCalls = 0;
  const failed = await service.resetScopedContext({role:'owner',scope:'owner'}, {resetGateway:async()=>{
    gatewayCalls++;
    const disk = new TranscriptStore(journal.file);
    assert.equal(disk.gatewayResetPending,true);
    assert.deepEqual(disk.contextSnapshot(),[]);
    assert.deepEqual(disk.snapshot(),archive);
    throw Error('Synthetic gateway failure');
  }});
  assert.equal(failed,false);
  assert.equal(journal.gatewayResetPending,true);
  assert.equal(service.active,null);
  assert.throws(() => service.assertToolAllowed('desktop_control', { action: 'run_task' }),
    /Tools are unavailable in scoped text dialogue or context reset/);
  assert.throws(() => service.assertToolAllowed('settings_control', { setting: 'fullComputerAccess', value: true }),
    /Tools are unavailable in scoped text dialogue or context reset/);
  await assert.rejects(turn(service,'Blocked'),/journal unavailable/);
  await assert.rejects(service.send({id:randomUUID(),text:'Blocked desktop'},()=>{}),/reset is incomplete/);
  assert.throws(()=>journal.put({...archive[0],id:randomUUID()}));
  assert.throws(()=>journal.clear());
  const restored = client({store:new TranscriptStore(journal.file)});
  assert.equal(restored.store.gatewayResetPending,true);
  assert.equal(await restored.resetScopedContext({role:'owner',scope:'owner'}),false);
  assert.equal(await restored.store.finishGatewayReset(async()=>{gatewayCalls++;return true;}),true);
  assert.equal(gatewayCalls,2);
  assert.equal(new TranscriptStore(journal.file).gatewayResetPending,false);
  assert.doesNotThrow(() => restored.assertToolAllowed('desktop_control', { action: 'run_task' }));
  assert.deepEqual(restored.store.snapshot(),archive);
  assert.deepEqual(restored.turnHistory(),[]);
  await turn(restored,'NEW_OWNER_MARKER');
  assert(restored.turnHistory().some(row=>row.text==='NEW_OWNER_MARKER'));
  assert(!restored.turnHistory().some(row=>row.text==='OLD_OWNER_MARKER'));
});

test('shared owner reset does not report success when the post-gateway checkpoint fails', async () => {
  const file=path.join(fixtureDirectory('gateway-reset'),'transcript.json');
  let fail=false, calls=0;
  const journal=new TranscriptStore(file,{write:async(target,text)=>{
    if(fail) throw Error('Synthetic storage failure');
    writeFileSync(target,text);
  }});
  const service=client({store:journal});
  const reset=()=>service.resetScopedContext({role:'owner',scope:'owner'},{resetGateway:async()=>{
    calls++;fail=true;return true;
  }});
  fail=true;
  assert.equal(await reset(),false);
  assert.equal(calls,0,'Never mutate the gateway without a durable intent');
  fail=false;
  assert.equal(await reset(),false);
  assert.equal(calls,1);
  assert.equal(new TranscriptStore(file).gatewayResetPending,true);
  fail=false;
  assert.equal(await journal.finishGatewayReset(async()=>{calls++;return true;}),true);
  assert.equal(calls,2);
  assert.equal(new TranscriptStore(file).gatewayResetPending,false);
});
// PR #154 F1: synthetic canaries, no real provider or owner data.
test('F1 direct dialogue keeps transitive private context local across restart', async () => {
  const marker = 'ORCHID_F1_9A17';
  const clean = 'MAPLE_F1_6C28';
  const direct = [];
  const ownerInputs = [];
  const guestInputs = [];
  let seedPrivate = true;
  const options = {
    interfaceState: () => ({ modelToolsAvailable: false }),
    requestRouter: { classify: async () => ({ mode: 'fast', reason: 'simple-dialogue' }) },
    prepareContext: () =>
      seedPrivate ? { ownerNotesContext: '\n\nA saved preference is ' + marker + '.' } : {},
    directLocalDialogue: async (body) => {
      const seesPrivate = JSON.stringify(body.messages).includes(marker);
      const seesClean = JSON.stringify(body.messages).includes(clean);
      direct.push({ seesPrivate, seesClean });
      return response(seesPrivate ? marker : seesClean ? clean : 'Synthetic local reply.');
    },
    fetchImpl: () => assert.fail('Expected the direct local route'),
  };
  const send = async (target, text) => {
    const events = [];
    await target.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.equal(events.at(-1)?.type, 'turn.completed', 'Desktop fixture must complete');
    return events.at(-1).assistant;
  };
  const remote = (target, role, text = 'Recall the test label without guessing.') =>
    target.sendScopedText(
      {
        role,
        scope: role === 'owner' ? 'owner' : 'a'.repeat(64),
        source: 'telegram',
        text,
        requestId: randomUUID(),
      },
      {
        allowed: () => true,
        complete: async (messages) => {
          (role === 'owner' ? ownerInputs : guestInputs).push(JSON.stringify(messages));
          return 'Synthetic remote reply.';
        },
      },
    );
  const service = client(options);
  const first = await send(service, 'Not much, just chilling.');
  assert.equal(direct.length, 1, 'Expected one actual direct prompt');
  assert.equal(direct[0].seesPrivate, true, 'Fixture must supply private notes to the actual model input');
  assert.equal(first.text, marker);
  assert.notEqual(first.sharedOwnerText, true, 'Initial private reply must not be shared');
  seedPrivate = false;
  await remote(service, 'owner');
  assert.equal(ownerInputs[0].includes(marker), false, 'Initial private reply is excluded');

  await send(service, 'How about you?');
  assert.equal(direct[1].seesPrivate, true, 'Local history carries the private reply into a later turn');
  await remote(service, 'owner');

  const restored = client({ ...options, store: new TranscriptStore(service.store.file) });
  await send(restored, 'How about you?');
  await remote(restored, 'owner');
  await remote(restored, 'guest');
  assert.equal(guestInputs[0].includes(marker), false, 'Guest must remain isolated');
  assert(restored.store.snapshot().some((row) => row.text === marker), 'Visible local history remains');

  // Reset is a positive control: normal text sharing is not disabled globally.
  assert.equal(await restored.resetScopedContext({ role: 'owner', scope: 'owner' }), true);
  await remote(restored, 'owner', 'My ordinary test label is ' + clean + '.');
  const cleanReply = await send(restored, 'How about you?');
  assert.equal(cleanReply.sharedOwnerText, true, 'Clean Desktop reply must retain sharing');
  assert.equal(direct.at(-1).seesClean, true, 'Ordinary owner Telegram text reaches Desktop');
  await remote(restored, 'owner');
  assert(ownerInputs.at(-1).includes(clean), 'Ordinary text remains shareable');
  assert(restored.store.snapshot().some((row) => row.text === marker), 'Reset preserves visible archive');

  assert.deepEqual(
    ownerInputs.map((input) => input.includes(marker)),
    [false, false, false, false, false],
    'F1: a transitively derived private marker must never enter scoped owner model inputs',
  );
});

test('F1 old sharedOwnerText annotations are not proof of safe provenance after restore', async () => {
  const marker = 'CEDAR_F1_7B34';
  const journal = store();
  const common = {
    turnId: randomUUID(),
    status: 'complete',
    source: 'desktop',
    createdAt: new Date().toISOString(),
  };
  await journal.putMany([
    { ...common, id: randomUUID(), role: 'user', text: 'An old local question.' },
    { ...common, id: randomUUID(), role: 'assistant', text: marker, sharedOwnerText: true },
  ]);
  const restored = client({ store: new TranscriptStore(journal.file) });
  let input;
  await restored.sendScopedText(
    { role: 'owner', scope: 'owner', source: 'telegram', text: 'What was the test label?', requestId: randomUUID() },
    {
      allowed: () => true,
      complete: async (messages) => {
        input = JSON.stringify(messages);
        return 'Synthetic reply.';
      },
    },
  );
  assert(restored.store.snapshot().some((row) => row.text === marker), 'Old visible journal stays intact');
  assert.equal(input.includes(marker), false, 'F1: legacy Boolean alone must not authorize old Desktop text');
});

test('F1 gateway session history cannot turn a private reply into shareable text', async () => {
  const marker = 'WILLOW_F1_4D56';
  let seedPrivate = true;
  const sessions = new Map();
  const calls = [];
  const options = {
    externalInference: true,
    interfaceState: () => ({ modelToolsAvailable: false }),
    requestRouter: { classify: async () => ({ mode: 'fast', reason: 'simple-dialogue' }) },
    prepareContext: () =>
      seedPrivate ? { ownerNotesContext: '\n\nA saved preference is ' + marker + '.' } : {},
    fetchImpl: async (_url, { body, headers }) => {
      const key = headers['x-openclaw-session-key'];
      const explicit = JSON.stringify(JSON.parse(body)).includes(marker);
      const seesPrivate = explicit || sessions.get(key) === true;
      sessions.set(key, seesPrivate);
      calls.push({ explicit, seesPrivate });
      return response(seesPrivate ? marker : 'Synthetic gateway reply.');
    },
  };
  const service = client(options);
  const send = async (target, text) => {
    const events = [];
    await target.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.equal(events.at(-1)?.type, 'turn.completed');
  };
  await send(service, 'Not much, just chilling.');
  assert.equal(calls[0]?.explicit, true, 'First gateway request must actually carry private notes');
  seedPrivate = false;
  // Simulate ordinary application restart while the native gateway session persists.
  const restored = client({ ...options, store: new TranscriptStore(service.store.file) });
  await send(restored, 'How about you?');
  assert.equal(calls.length, 2);
  let input;
  await restored.sendScopedText(
    { role: 'owner', scope: 'owner', source: 'telegram', text: 'Recall the test label.', requestId: randomUUID() },
    {
      allowed: () => true,
      complete: async (messages) => {
        input = JSON.stringify(messages);
        return 'Synthetic remote reply.';
      },
    },
  );
  assert.equal(input.includes(marker), false, 'F1: unproven gateway session history must remain local');
});

test('F1 direct empty-reply recovery does not launder private historical context', async () => {
  const marker = 'BIRCH_F1_2E69';
  let seedPrivate = true;
  const calls = [];
  const service = client({
    interfaceState: () => ({ modelToolsAvailable: false }),
    requestRouter: { classify: async () => ({ mode: 'fast', reason: 'simple-dialogue' }) },
    prepareContext: () =>
      seedPrivate ? { ownerNotesContext: '\n\nA saved preference is ' + marker + '.' } : {},
    directLocalDialogue: async (body) => {
      const seesPrivate = JSON.stringify(body.messages).includes(marker);
      calls.push({ stream: body.stream, seesPrivate });
      if (body.stream && !seedPrivate) return response('[[reply_to_current]]');
      const text = seesPrivate ? marker : 'Synthetic recovery reply.';
      return body.stream ? response(text) : Response.json({ choices: [{ message: { content: text } }] });
    },
    fetchImpl: () => assert.fail('Expected direct local dialogue and direct recovery'),
  });
  const send = async (text) => {
    const events = [];
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.equal(events.at(-1)?.type, 'turn.completed', 'Recovery fixture must complete');
  };
  await send('Not much, just chilling.');
  assert.equal(calls[0]?.seesPrivate, true);
  seedPrivate = false;
  await send('How about you?');
  assert.deepEqual(calls.map((call) => call.stream), [true, true, false], 'Actual recovery must run');
  assert.equal(calls.at(-1).seesPrivate, true, 'Recovery prompt contains the private historical reply');
  let input;
  await service.sendScopedText(
    { role: 'owner', scope: 'owner', source: 'telegram', text: 'Recall the test label.', requestId: randomUUID() },
    {
      allowed: () => true,
      complete: async (messages) => {
        input = JSON.stringify(messages);
        return 'Synthetic remote reply.';
      },
    },
  );
  assert.equal(input.includes(marker), false, 'F1: recovery output must inherit input provenance');
});


test('F1 proven API Desktop dialogue shares in both directions without opaque gateway history', async () => {
  const apiInputs = [], remoteInputs = [], gatewayInputs = [];
  let enabled = true;
  const options = {
    externalInference: true,
    interfaceState: () => ({ modelToolsAvailable: false }),
    requestRouter: { classify: async () => ({ mode: 'fast', reason: 'simple-dialogue' }) },
    scopedDesktopCompletion: () => enabled ? async (messages) => {
      apiInputs.push(structuredClone(messages));
      return 'DESKTOP_F1_SAFE_529';
    } : null,
    fetchImpl: async (_url, { body }) => {
      gatewayInputs.push(JSON.parse(body));
      return response('GATEWAY_F1_UNPROVEN_629');
    },
  };
  const service = client(options);
  const remote = (target, text) => target.sendScopedText(
    { role: 'owner', scope: 'owner', source: 'telegram', text, requestId: randomUUID() },
    {
      allowed: () => true,
      complete: async (messages) => {
        remoteInputs.push(structuredClone(messages));
        return 'Synthetic remote reply.';
      },
    },
  );
  const send = async (target, text) => {
    const events = [];
    await target.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.equal(events.at(-1)?.type, 'turn.completed');
    return events.at(-1).assistant;
  };
  await remote(service, 'TELEGRAM_F1_SAFE_429');
  const reply = await send(service, 'What did I just say?');
  assert.equal(reply.text, 'DESKTOP_F1_SAFE_529');
  assert.equal(reply.sharedOwnerText, true);
  assert.equal(reply.sharedOwnerTextVersion, 1);
  assert.match(JSON.stringify(apiInputs[0]), /TELEGRAM_F1_SAFE_429/);
  assert.equal(gatewayInputs.length, 0, 'No hidden gateway input on proven route');
  const restored = client({ ...options, store: new TranscriptStore(service.store.file) });
  await remote(restored, 'Recall the test label.');
  assert(remoteInputs.at(-1).some((row) => row.role === 'assistant' && row.content === 'DESKTOP_F1_SAFE_529'));
  enabled = false;
  const unproven = await send(restored, 'How about you?');
  assert.equal(unproven.sharedOwnerText, undefined);
  assert.equal(gatewayInputs.length, 1, 'Ordinary Desktop remains usable when scoped route is unavailable');
  enabled = true;
  const tainted = await send(restored, 'How about you?');
  assert.equal(tainted.sharedOwnerText, undefined);
  assert.equal(apiInputs.length, 1, 'Unproven selected history cannot enter the scoped adapter');
  assert.equal(gatewayInputs.length, 2);
  await remote(restored, 'Recall the previous label.');
  assert.doesNotMatch(JSON.stringify(remoteInputs.at(-1)), /GATEWAY_F1_UNPROVEN_629/);
});

test('F1 direct prompt excludes unused legacy history from provenance rather than poisoning every turn', async () => {
  const service = client({
    interfaceState: () => ({ modelToolsAvailable: false }),
    directLocalDialogue: async (body) => {
      assert.doesNotMatch(JSON.stringify(body.messages), /OLD_F1_UNUSED_731/);
      return response('CLEAN_F1_STANDALONE_732');
    },
    fetchImpl: () => assert.fail('Expected standalone direct dialogue'),
  });
  const common = { turnId: randomUUID(), source: 'desktop', status: 'complete', createdAt: new Date().toISOString() };
  await service.store.putMany([
    { ...common, id: randomUUID(), role: 'user', text: 'Old local question.' },
    { ...common, id: randomUUID(), role: 'assistant', text: 'OLD_F1_UNUSED_731', sharedOwnerText: true },
  ]);
  await service.send({ id: randomUUID(), text: 'Hello!' }, () => {});
  assert.equal(service.store.snapshot().at(-1).sharedOwnerTextVersion, 1);
  let scoped;
  await service.sendScopedText(
    { role: 'owner', scope: 'owner', source: 'telegram', text: 'Recall the label.', requestId: randomUUID() },
    { allowed: () => true, complete: async (messages) => { scoped = JSON.stringify(messages); return 'Reply.'; } },
  );
  assert.match(scoped, /CLEAN_F1_STANDALONE_732/);
  assert.doesNotMatch(scoped, /OLD_F1_UNUSED_731/);
});

test('F1 legacy Telegram rows also lack proof because earlier Desktop text could have contaminated them', async () => {
  const journal = store();
  const common = { turnId: randomUUID(), source: 'telegram', status: 'complete', createdAt: new Date().toISOString() };
  await journal.putMany([
    { ...common, id: randomUUID(), role: 'user', text: 'Old remote question.' },
    { ...common, id: randomUUID(), role: 'assistant', text: 'OLD_TG_F1_83B', sharedOwnerText: true },
  ]);
  let scoped;
  const restored = client({ store: new TranscriptStore(journal.file) });
  await restored.sendScopedText(
    { role: 'owner', scope: 'owner', source: 'telegram', text: 'Recall the label.', requestId: randomUUID() },
    { allowed: () => true, complete: async (messages) => { scoped = JSON.stringify(messages); return 'Reply.'; } },
  );
  assert.doesNotMatch(scoped, /OLD_TG_F1_83B/);
  assert(restored.store.snapshot().some((row) => row.text === 'OLD_TG_F1_83B'));
});


test('F1 gateway-to-direct recovery remains local when the initial gateway input is unproven', async () => {
  const marker = 'POPLAR_F1_GATEWAY_RECOVERY_134';
  const gateway = [], recovery = [];
  let seedPrivate = true;
  const service = client({
    interfaceState: () => ({ modelToolsAvailable: false }),
    prepareContext: () =>
      seedPrivate ? { ownerNotesContext: '\n\nA saved preference is ' + marker + '.' } : {},
    fetchImpl: async (_url, { body }) => {
      gateway.push(JSON.parse(body));
      return response(seedPrivate ? marker : '[[reply_to_current]]');
    },
    directLocalDialogue: async (body) => {
      recovery.push(body);
      return Response.json({ choices: [{ message: {
        content: JSON.stringify(body.messages).includes(marker) ? marker : 'Synthetic recovery reply.',
      } }] });
    },
  });
  const send = async (text) => {
    const events = [];
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.equal(events.at(-1)?.type, 'turn.completed');
    return events.at(-1).assistant;
  };
  await send('The soundtrack in this game is great.');
  assert.match(JSON.stringify(gateway[0]), new RegExp(marker));
  seedPrivate = false;
  const reply = await send('The acoustic tracks are my favorite part of the game.');
  assert.equal(gateway.length, 2);
  assert.equal(recovery.length, 1);
  assert.equal(recovery[0].stream, false);
  assert.match(JSON.stringify(recovery[0].messages), new RegExp(marker));
  assert.equal(reply.text, marker);
  assert.equal(reply.sharedOwnerText, undefined);
  let scoped;
  await service.sendScopedText(
    { role: 'owner', scope: 'owner', source: 'telegram', text: 'Recall the label.', requestId: randomUUID() },
    { allowed: () => true, complete: async (messages) => { scoped = JSON.stringify(messages); return 'Reply.'; } },
  );
  assert.doesNotMatch(scoped, new RegExp(marker));
});

test('F1 managed-local gateway fallback can use the explicit text route for clean turns', async () => {
  const calls = [];
  const service = client({
    interfaceState: () => ({ modelToolsAvailable: false }),
    scopedDesktopCompletion: () => async (messages) => {
      calls.push(messages);
      return 'LOCAL_F1_SAFE_138';
    },
    fetchImpl: () => assert.fail('Expected explicit local text route instead of opaque gateway'),
  });
  const adapter = { allowed: () => true, complete: async () => 'Ordinary reply.' };
  await service.sendScopedText(
    { role: 'owner', scope: 'owner', source: 'telegram', text: 'TELEGRAM_F1_LOCAL_139', requestId: randomUUID() },
    adapter,
  );
  await service.send({ id: randomUUID(), text: 'What did I just say?' }, () => {});
  assert.equal(calls.length, 1);
  assert.match(JSON.stringify(calls[0]), /TELEGRAM_F1_LOCAL_139/);
  const reply = service.store.snapshot().at(-1);
  assert.equal(reply.text, 'LOCAL_F1_SAFE_138');
  assert.equal(reply.sharedOwnerTextVersion, 1);
  let scoped;
  await service.sendScopedText(
    { role: 'owner', scope: 'owner', source: 'telegram', text: 'Recall the label.', requestId: randomUUID() },
    { ...adapter, complete: async (messages) => { scoped = JSON.stringify(messages); return 'Reply.'; } },
  );
  assert.match(scoped, /LOCAL_F1_SAFE_138/);
});

test('F1LIVE tools-capable API owner statement uses proven Desktop text route and reaches Telegram', async () => {
  const marker = 'F1LIVE_COBALT_7391';
  const scoped = [], gateway = [], remote = [];
  const service = client({
    externalInference: true,
    interfaceState: () => ({
      modelToolsAvailable: true,
      activeSkills: new Set(['capri.telegram']),
      computerSkillEnabled: false,
      fullComputerAccess: false,
      applicationAccess: false,
      languages: { conversation: 'ru' },
    }),
    requestRouter: { classify: async () => ({ mode: 'normal', reason: 'unavailable' }) },
    scopedDesktopCompletion: () => async (messages) => {
      scoped.push(structuredClone(messages));
      return 'ОК';
    },
    fetchImpl: async (_url, { body }) => {
      gateway.push(JSON.parse(body));
      return response('ОК');
    },
  });
  const events = [];
  await service.send({ id: randomUUID(), text: 'Мой тестовый код — ' + marker + '. Ответь ОК.' },
    (event) => events.push(event));
  assert.equal(events.at(-1)?.type, 'turn.completed');
  const assistant = service.store.snapshot().at(-1);
  await service.sendScopedText({
    role: 'owner', scope: 'owner', source: 'telegram', requestId: randomUUID(),
    text: 'Какой тестовый код я только что назвал?',
  }, {
    allowed: () => true,
    complete: async (messages) => {
      remote.push(structuredClone(messages));
      return 'Synthetic reply.';
    },
  });
  assert.equal(gateway.length, 0, 'F1LIVE: owner statement must not select opaque gateway when tools are available');
  assert.equal(scoped.length, 1);
  assert.equal(assistant.sharedOwnerTextVersion, 1);
  assert.equal(assistant.source, 'desktop');
  assert(remote[0].some((row) => row.role === 'user' && row.content.includes(marker)));
});

test('F1LIVE tools-capable API conversation recall uses proven Telegram history after restore', async () => {
  const marker = 'F1LIVE_AMBER_5826';
  const scoped = [], gateway = [];
  const opts = {
    externalInference: true,
    interfaceState: () => ({
      modelToolsAvailable: true,
      activeSkills: new Set(['capri.telegram']),
      computerSkillEnabled: false,
      fullComputerAccess: false,
      applicationAccess: false,
      languages: { conversation: 'ru' },
    }),
    requestRouter: { classify: async () => ({ mode: 'normal', reason: 'unavailable' }) },
    scopedDesktopCompletion: () => async (messages) => {
      scoped.push(structuredClone(messages));
      return messages.some((row) => row.role === 'user' && row.content.includes(marker))
        ? marker : 'UNKNOWN';
    },
    fetchImpl: async (_url, { body }) => {
      gateway.push(JSON.parse(body));
      return response('UNKNOWN');
    },
  };
  const initial = client(opts);
  await initial.sendScopedText({
    role: 'owner', scope: 'owner', source: 'telegram', requestId: randomUUID(),
    text: 'Мой второй тестовый код — ' + marker + '. Ответь ОК.',
  }, { allowed: () => true, complete: async () => 'ОК' });
  assert.equal(initial.store.snapshot().at(-1).sharedOwnerTextVersion, 1);
  const service = client({ ...opts, store: new TranscriptStore(initial.store.file) });
  const events = [];
  await service.send({ id: randomUUID(), text: 'Какой второй тестовый код я назвал?' },
    (event) => events.push(event));
  assert.equal(events.at(-1)?.type, 'turn.completed');
  assert.equal(gateway.length, 0, 'F1LIVE: ordinary conversation recall must select the proven text route');
  assert.equal(scoped.length, 1);
  assert.equal(service.store.snapshot().at(-1).text, marker);
  assert.equal(service.store.snapshot().at(-1).sharedOwnerTextVersion, 1);
});

test('F1LIVE tools-capable API with native owner memory and the live skill set preserves context and explicit saved facts', async (t) => {
  const marker = 'F1LIVE_SHARED_321';
  const privateMarker = 'F1LIVE_PRIVATE_654';
  const workspace = fixtureDirectory('f1live-memory');
  const { memory: ownerMemory } = ownerMemoryFixture(t, workspace);
  const scoped = [], remote = [];
  let gatewayCalls = 0;
  const service = client({
    externalInference: true,
    ownerMemory,
    interfaceState: () => ({
      characterId: 'capri',
      modelToolsAvailable: true,
      activeSkills: new Set([
        'capri.owner-memory', 'capri.attachment-viewer', 'capri.timers',
        'capri.avatar-interaction', 'capri.telegram',
      ]),
      computerSkillEnabled: false,
      fullComputerAccess: false,
      applicationAccess: false,
      languages: { conversation: 'ru' },
    }),
    requestRouter: { classify: async () => ({ mode: 'normal', reason: 'unavailable' }) },
    scopedDesktopCompletion: () => async (messages) => {
      scoped.push(structuredClone(messages));
      return scoped.length === 1 ? 'ОК' : marker;
    },
    fetchImpl: async () => {
      gatewayCalls++;
      return response('Local-only synthetic answer.');
    },
  });
  const send = async (text) => {
    const events = [];
    await service.send({ id: randomUUID(), text }, (event) => events.push(event));
    assert.equal(events.at(-1)?.type, 'turn.completed');
    return service.store.snapshot().at(-1);
  };
  const askTelegram = (text) => service.sendScopedText({
    role: 'owner', scope: 'owner', source: 'telegram', text, requestId: randomUUID(),
  }, {
    allowed: () => true,
    complete: async (messages) => {
      remote.push(structuredClone(messages));
      return 'Synthetic reply.';
    },
  });
  assert.equal((await send('Мой тестовый код — ' + marker + '. Ответь ОК.')).sharedOwnerTextVersion, 1);
  await askTelegram('Какой код я назвал?');
  assert(remote[0].some((row) => row.role === 'user' && row.content.includes(marker)));
  await askTelegram('Мой второй код — ' + marker + '.');
  const recalled = await send('Какой второй код я назвал?');
  assert.equal(recalled.text, marker);
  assert.equal(recalled.sharedOwnerTextVersion, 1);
  assert.match(JSON.stringify(scoped[1]), /Мой второй код/);
  assert.equal(gatewayCalls, 0);
  assert.equal(scoped.length, 2);

  const saved = await send('Remember that my test color is ' + privateMarker + '.');
  assert.notEqual(saved.sharedOwnerTextVersion, 1);
  const durable = await send('Which color did I ask you to remember?');
  assert.equal(durable.text, privateMarker);
  assert.notEqual(durable.sharedOwnerTextVersion, 1);
  assert.equal(gatewayCalls, 0, 'Native memory does not require the model');
  assert.equal(scoped.length, 2, 'Explicit saved-memory requests remain native');

  await askTelegram('What is in this conversation?');
  assert.doesNotMatch(JSON.stringify(remote.at(-1)), /F1LIVE_PRIVATE_654/);
  assert.match(JSON.stringify(remote.at(-1)), /F1LIVE_SHARED_321/);
});
