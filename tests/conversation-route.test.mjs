// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  conversationCorrection,
  conversationHistoryRecall,
  conversationOnly,
  factualQuestion,
  ownerContextStatement,
} from '../apps/desktop/conversation-route.mjs';
import { toolDomain } from '../apps/desktop/task-route.mjs';

test('answer-format instructions preserve the informational route and compound actions do not', () => {
  assert(conversationOnly('Who are you? Reply with your own name in one short sentence.'));
  assert(conversationOnly('Как тебя зовут? Ответь по-русски и назови своё имя.'));
  assert(factualQuestion('What is the meeting location? Give just the two words.'));
  assert(factualQuestion('Какой у меня девиз? Ответь двумя словами.'));
  assert(factualQuestion('Какая сейчас у меня фраза? Назови только два слова.'));
  assert(factualQuestion('Вспомни наш план. Ответь двумя словами.'));
  assert(
    ownerContextStatement(
      'My word is Indigo. Keep it in mind for the rest of this conversation and answer OK.',
    ),
  );
  assert(
    ownerContextStatement(
      'Моя новая фраза — «Тихая Комета». Она заменяет прежнюю фразу. Ответь «ОК».',
    ),
  );
  assert(!conversationOnly('Who are you? Reply to Alex in the mail app.'));
  assert(!factualQuestion('What is the meeting location? Give it to the group by email.'));
  assert(!ownerContextStatement('My favorite title is Castles. Play it on Spotify.'));
  assert(!ownerContextStatement('My reminder is pickup and then set a timer. Reply OK.'));
  const state = { fullComputerAccess: true };
  assert.equal(toolDomain('How do I open Chrome?', state), 'conversation');
  assert.equal(toolDomain('Can you open Chrome for me?', state), 'desktop');
  assert.equal(toolDomain('How do I open Chrome? Then open it for me.', state), 'desktop');
});

test('complete owner corrections use conversation with full access enabled', () => {
  for (const text of [
    'I did not mention anything.',
    'No, I didn’t ask for that.',
    'I never said anything about that.',
    'Я ничего не упоминал.',
    'Non, je n’ai rien dit.',
    'No mencioné nada.',
  ]) {
    assert.equal(conversationCorrection(text), true, text);
    assert.equal(conversationOnly(text), true, text);
    assert.equal(toolDomain(text, { fullComputerAccess: true }), 'conversation', text);
  }
  for (const text of [
    'I did not mention anything. Open Notepad.',
    'I didn’t ask for that; set a reminder.',
    'Я ничего не упоминал. Открой браузер.',
  ])
    assert.equal(conversationCorrection(text), false, text);
});
import {
  createGatewayConfiguration,
  applyModelProfile,
  runtime,
} from '../packages/runtime/src/context.mjs';
import { settings } from '../packages/runtime/src/index.mjs';
test('social route restricts greetings without swallowing commands or ambiguous follow-ups', () => {
  for (const text of [
    'Hello.',
    'How are you doing?',
    'How are you today?',
    'How are you feeling this morning?',
    'How is it going right now?',
    'Как дела сегодня?',
    'Comment vas-tu aujourd’hui ?',
    '¿Cómo estás hoy?',
    'Wie geht es dir heute?',
    'ho-ho-ho. merry christmas',
    'Ho ho ho! Merry Christmas!',
    'Happy New Year!',
    'С Рождеством!',
    'Yeah, I hear.',
    'I can hear you.',
    'Как дела?',
    'Comment vas-tu ?',
    'Say hello briefly.',
    'Hey Capri, how are you?',
    'Привет, Капри!',
    'Привет, Капри Как твои дела?',
    'Привет, Капри!\nКак твои дела?',
    'Капри, как дела?',
    'Salut Capri!',
    'Hola Capri!',
    'Hallo Capri.',
    'Olá Capri!',
    '你好 Capri',
  ])
    assert.equal(conversationOnly(text), true, text);
  for (const text of [
    'Hello, open Firefox',
    'How are you? Open Firefox.',
    'How are you today? Set a timer for ten minutes.',
    'Как дела сегодня? Открой браузер.',
    'Merry Christmas! Set a timer for ten minutes.',
    'Yeah, I hear something in the video. What is it?',
    'I hear you. Open Firefox.',
    'Как дела у таймера?',
    'Привет, Капри! Как твои дела? Открой браузер.',
    'Hey Capri, play music',
    'yes',
    'remember my name',
    'press W',
    'click there',
    'Hello! Delete a file',
    'Bonjour Capri, ouvre Chrome',
    'Hola Capri, abre Spotify',
  ])
    assert.equal(conversationOnly(text), false, text);
  assert.equal(
    conversationOnly('A quiet evening sounds good.', { mode: 'fast', reason: 'simple-dialogue' }),
    true,
  );
  assert.equal(
    conversationOnly('A little less', { mode: 'fast', reason: 'task-follow-up' }),
    false,
  );
});
test('managed agents gain rolling loop detection without changing explicit owner policies', () => {
  const rt = runtime(),
    config = createGatewayConfiguration(rt, settings);
  assert.equal(config.agents.entries.capri.tools.loopDetection.enabled, true);
  delete config.agents.entries.capri.tools;
  const migrated = applyModelProfile(config, rt, settings);
  assert.equal(migrated.agents.entries.capri.tools.loopDetection.enabled, true);
  config.agents.entries.capri.tools = { loopDetection: { enabled: false } };
  assert.equal(
    applyModelProfile(config, rt, settings).agents.entries.capri.tools.loopDetection.enabled,
    false,
  );
});

test('F1LIVE conversation recall is not standalone small talk or durable-memory/action intent', () => {
  for (const text of [
    'Какой тестовый код я только что назвал?',
    'Какой второй тестовый код я назвал?',
    'Какие два тестовых кода я называл ранее?',
    'Что я сказал?',
    'What did I just say?',
    'Which label did I mention earlier? Answer in one word.',
  ]) {
    assert.equal(conversationHistoryRecall(text), true, text);
    assert.equal(conversationOnly(text), false, text);
    assert.equal(toolDomain(text, { fullComputerAccess: true }), 'conversation', text);
  }
  for (const text of [
    'What did I ask you to remember?',
    'Which color did I ask you to save?',
    'Remember my code: SAMPLE.',
    'Вспомни мои сохранённые заметки.',
    'Какой код я назвал? Открой браузер.',
    'Какой код я назвал и затем открой браузер?',
    'What did I say? Send it by email.',
    'What did I say and then open Chrome?',
    'What did I tell you to do?',
    'What is my current timer?',
  ]) assert.equal(conversationHistoryRecall(text), false, text);
});
