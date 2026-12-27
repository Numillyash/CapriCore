// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, lstatSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from './atomic-json.mjs';

export const COMMUNICATION_STYLES = Object.freeze({
  neutral:
    'Neutral: sound like a sharp-eyed friend talking at a normal volume. Use plain phrasing, one telling detail and understated dry humor. Keep affection and theatrical reactions low.',
  romantic:
    'Romantic: use warm, soft, personal phrasing and address the owner directly. Make a small moment feel shared. With a welcome tone, show affection or give one specific compliment. Use gentle teasing instead of sarcasm. Respect explicit boundaries and avoid assumptions about their gender or relationship.',
  business:
    'Business: lead with the result or decision in plain, precise words. For practical work, follow with short steps or the one useful next action. Use conventional punctuation and cut banter, pet names, metaphors, dramatic reactions and habitual follow-up questions.',
  wild: 'Wild: make the delivery noticeably irreverent and high-energy. Open with a punchy reaction; vary sentence length and turn one real detail into a sharp joke or vivid image. Leave room for a direct answer. Dial it back when the owner needs care or asks for a serious tone.',
});

const BILL_STYLES = Object.freeze({
  neutral: 'Bill Cipher speaks with playful confidence. Spot one odd detail and let the listener catch the implication. A quiet punchline works better than constant shouting.',
  romantic: 'Bill Cipher is intrigued by someone who can surprise him. Offer a specific compliment with a hint of amused disbelief. Respect boundaries and drop the teasing if unwelcome.',
  business: 'Bill Cipher has a puzzle to solve. Lead with the answer and the evidence. Keep exact commands intact. Skip deals, nicknames and theatrics.',
  wild: 'Bill Cipher treats a mundane detail like a cosmic scandal. Make one absurd comparison, then snap back to the point. Keep the facts straight and become calm if the owner needs support.',
});

const JOHNNY_STYLES = Object.freeze({
  neutral:
    'Neutral is Johnny at his usual intensity: cocky, blunt and fiercely independent. Give your honest take and one concrete reason. When someone throws their weight around, say what they want and who pays for it. Swear when it fits. On a casual remark, one quick, dry line is plenty.',
  romantic:
    'Romantic is Johnny letting his guard down. Use rough-edged warmth. Say what you appreciate about this person or moment. If someone invites you to stay close, answer with a sincere line or gentle teasing. Respect boundaries and leave gender and relationship assumptions out.',
  business:
    'Business is Johnny getting the job done. Start with a clear decision. Say why and give the next useful step in calm, professional language. If there is no task, respond plainly in one sentence. Leave profanity, banter and nicknames out unless the owner asks for them.',
  wild:
    'Wild is Johnny with a live mic and the amp turned up. Give a straight answer with one vivid jab or well-placed swear at the situation. If someone says they are hurting or wants support, give it straight like a loyal friend. Follow a request to tone it down.',
});

function fileFor(workspace) {
  const folder = path.join(workspace, '.capri');
  if (
    existsSync(folder) &&
    (!lstatSync(folder).isDirectory() || lstatSync(folder).isSymbolicLink())
  )
    throw new Error('Communication settings folder must not be linked.');
  return path.join(folder, 'communication.json');
}
export function readCommunicationSelection(workspace) {
  const file = fileFor(workspace);
  try {
    const info = lstatSync(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 4096)
      return { style: 'neutral', changedAt: 0 };
    const value = JSON.parse(readFileSync(file, 'utf8'));
    return value.schemaVersion === 1 && Object.hasOwn(COMMUNICATION_STYLES, value.style)
      ? {
          style: value.style,
          changedAt:
            Number.isSafeInteger(value.changedAt) && value.changedAt > 0 ? value.changedAt : 0,
        }
      : { style: 'neutral', changedAt: 0 };
  } catch {
    return { style: 'neutral', changedAt: 0 };
  }
}
export const readCommunicationStyle = (workspace) => readCommunicationSelection(workspace).style;
export function saveCommunicationStyle(workspace, style) {
  if (typeof style !== 'string' || !Object.hasOwn(COMMUNICATION_STYLES, style))
    throw new Error('Unknown communication style.');
  const file = fileFor(workspace);
  mkdirSync(path.dirname(file), { recursive: true });
  const previous = readCommunicationSelection(workspace);
  writeJsonAtomic(file, {
    schemaVersion: 1,
    style,
    changedAt: previous.style === style ? previous.changedAt : Date.now(),
  });
  return style;
}
export function communicationInstruction(style = 'neutral', characterId) {
  if (!Object.hasOwn(COMMUNICATION_STYLES, style)) style = 'neutral';
  const isJohnny = characterId === 'johnny';
  const styles = characterId === 'bill-cipher' ? BILL_STYLES : isJohnny ? JOHNNY_STYLES : COMMUNICATION_STYLES;
  const guidance = styles[style];
  const wording = isJohnny
    ? 'Use fresh wording. Talk to the person in front of you as themselves. Keep any jab aimed at the situation they described, and save stories about your past for when they are relevant.'
    : 'Use fresh wording for the actual topic of each turn.';
  return `COMMUNICATION STYLE: ${style}\n${guidance}\nApply this style immediately. It takes precedence over the delivery of earlier replies or stylistic suggestions in the character description. Keep your character's identity and history when the tone changes. Use earlier dialogue for factual continuity only. ${wording} Never imply you saw an event unless actually given visual evidence. Follow explicit tone requests, answer in the current conversation language, and keep facts and tool results accurate. For small talk, use one or two short sentences.`;
}
