// SPDX-License-Identifier: GPL-3.0-only
import { noInput, SKILL_API_VERSION } from '../../skill-sdk/src/index.mjs';
import { validConfiguration, validStatus, validCustomCommands } from './telegram/commands.mjs';

export const telegramSkill = {
  manifest: {
    id: 'capri.telegram',
    version: '1.0.0',
    apiVersion: SKILL_API_VERSION,
    requires: [
      'start',
      'stop',
      'snapshot',
      'configure',
      'disconnect',
      'test',
      'close',
      'listCommands',
      'saveCommands',
    ],
    commands: {
      start: { input: noInput, output: validStatus, sources: ['host'] },
      stop: { input: noInput, output: validStatus, sources: ['host'] },
      snapshot: { input: noInput, output: validStatus, sources: ['host', 'settings'] },
      configure: { input: validConfiguration, output: validStatus, sources: ['settings'] },
      disconnect: { input: noInput, output: validStatus, sources: ['settings'] },
      test: { input: noInput, output: validStatus, sources: ['settings'] },
      listCommands: { input: noInput, output: validCustomCommands, sources: ['settings'] },
      saveCommands: {
        input: validCustomCommands,
        output: validCustomCommands,
        sources: ['settings'],
      },
    },
    ui: { sectionId: 'telegram', labelKey: 'Telegram' },
  },
  create({ ports }) {
    return {
      invoke: (command, input, operation) => ports[command](input, operation),
      dispose: () => ports.close(),
    };
  },
};
