// SPDX-License-Identifier: GPL-3.0-only
export const conversationFollowUp = (text) =>
  /^(?:how about you|what about you|а ты|а у тебя|et toi|et vous|¿?y tú)\s*[?!.]*$/iu.test(
    text.trim(),
  );

export const asksForClarification = (text) =>
  /^(?:\?+|(?:what|what do you mean|what are you talking about|wdym|что|в смысле|ты о ч[её]м)\s*[?!.]*)$/iu.test(
    text.trim(),
  );

/** These short turns have no action to delegate, even after an agent task. */
export const shortConversationFollowUp = (text) =>
  asksForClarification(text) ||
  /^(?:no(?:,?\s+nothing)?|nah|nothing|ok|okay|thanks|thank you|нет(?:,?\s+ничего)?|ничего|ладно|спасибо)\s*[?!.]*$/iu.test(
    text.trim(),
  );

export const expandShortClarification = (text) =>
  /^(?:wdym[?!.]*|\?+)$/iu.test(text.trim()) ? 'What do you mean?' : text;

// A correction addresses what was said. Require a complete short statement
// so that a second sentence requesting an action stays on the task route.
export function conversationCorrection(text) {
  if (typeof text !== 'string' || text.length > 140) return false;
  const { lead } = splitReplyFormat(text.normalize('NFKC').trim());
  const value = lead.replace(/\s+/gu, ' ');
  return [
    /^(?:no[, ]+)?i (?:never|did not|didn['’]t) (?:(?:say|said|mention(?:ed)?|ask(?:ed)?|request(?:ed)?) (?:anything|that|this|it|a thing|such a thing)|(?:say|said|ask(?:ed)?|talk(?:ed)?) (?:anything )?about (?:that|this|it)|ask(?:ed)? for (?:that|this|it|anything)|(?:bring|brought) (?:that|this|it) up)[.!]*$/iu,
    /^(?:нет[, ]+)?я (?:(?:ничего|этого|такого) не (?:сказал|говорил|упоминал|просил)[аи]?|не (?:сказал|говорил|упоминал|просил)[аи]? (?:ничего|этого|такого|об этом))[.!]*$/iu,
    /^(?:non[, ]+)?je n['’]ai rien (?:dit|demandé|mentionné)[.!]*$/iu,
    /^(?:no[, ]+)?no (?:dije|mencioné|pedí) nada[.!]*$/iu,
  ].some((pattern) => pattern.test(value));
}

const replyLength = String.raw`(?:(?:one|two|three|[1-3])(?: short)? (?:words?|lines?|sentences?|paragraphs?))`;
const englishFormat = new RegExp(
  String.raw`^(?:(?:answer|reply|respond) (?:in (?:${replyLength}|english|russian|french|spanish)|with (?:your (?:own )?name|the (?:answer|name|phrase|number|colou?r))(?: in ${replyLength})?)|(?:only |just )?(?:give|say|state) (?:(?:only|just) )?(?:(?:the )?${replyLength}|the (?:answer|name|phrase|number|colou?r)))$`,
  'iu',
);
const russianFormat =
  /^(?:ответь (?:по-(?:русски|английски|испански|французски)(?: и назови сво[её] имя)?|(?:только )?(?:одним|двумя|тремя) (?:слов(?:ом|ами)|предложениями?))|(?:назови|скажи) (?:только )?(?:(?:одно|два|три) слов[оа]|сво[её] имя|ответ|фразу|число|цвет)(?: из описания)?)$/iu;
const literalReply =
  /^(?:answer|reply|say|ответь|скажи) ["«“]?[\p{L}\p{N}_-]{1,24}["»”]?(?: if you (?:do not|don['’]t) know (?:it|the answer))?$/iu;
const russianUncertainty =
  /^если ты не знаешь(?: (?:это|ответ|(?:этот|эту|это) [\p{L}-]+))?, ответь ["«“]?[\p{L}\p{N}_-]{1,24}["»”]?$/iu;
const spokenChoices = /^say [\p{L}-]+(?:, [\p{L}-]+){1,4},? or [\p{L}-]+ if you know it$/iu;

function sentenceTail(text) {
  const parsed = /^(.*[?？.!。])\s+([^?？.!。;\r\n]+)[.!。]?$/u.exec(text);
  return parsed && { lead: parsed[1], tail: parsed[2].trim() };
}

/** Only verbal answer constraints can be peeled off for routing. The model still receives the full message. */
function splitReplyFormat(text) {
  if (text.length > 420) return { lead: text, format: false };
  const pair = sentenceTail(text);
  if (
    pair &&
    (englishFormat.test(pair.tail) ||
      russianFormat.test(pair.tail) ||
      literalReply.test(pair.tail) ||
      russianUncertainty.test(pair.tail) ||
      spokenChoices.test(pair.tail))
  )
    return { lead: pair.lead, format: true };
  return { lead: text, format: false };
}

const inConversationOnly =
  /^(?:(?:keep (?:it|that) in mind|remember (?:it|that)) (?:for the rest of|for|in) this (?:chat|conversation)(?: and (?:answer|reply) [\p{L}\p{N}_-]{1,24})?|(?:it|that) (?:supersedes|replaces) the previous [\p{L}-]+|(?:запомни|учти) (?:е[её]|это) в (?:этом разговоре|этой беседе|текущем разговоре|этом чате)(?: и ответь ["«“]?[\p{L}\p{N}_-]{1,24}["»”]?)?|он[ао]? заменяет прежн[юе]ю [\p{L}-]+)$/iu;
const ownerStatement =
  /^(?:my [\p{L}\p{N}_ -]{1,45} (?:is|was|are) [^,;?!\r\n.]{1,65}|i (?:never (?:told you|said)|(?:did not|didn['’]t) (?:tell you|say)) [^,;?!\r\n.]{1,65}|мо[йяёеи] [\p{L}\p{N}_ -]{1,45}\s*(?:—|:)\s*[^,;?!\r\n.]{1,65}|я не называл[аи]? [^,;?!\r\n.]{1,55})[.!]$/iu;

export function ownerContextStatement(text) {
  if (typeof text !== 'string' || text.length > 260) return false;
  text = text.normalize('NFKC').trim();
  const { lead, format } = splitReplyFormat(text);
  const pair = sentenceTail(lead);
  const continuity = pair && inConversationOnly.test(pair.tail);
  const statement = continuity ? pair.lead : lead;
  return Boolean(
    (continuity || format) &&
    ownerStatement.test(statement) &&
    !/\b(?:and then|then please)\b|а затем|а потом|и затем/iu.test(statement),
  );
}

/** A bounded question about an earlier utterance, not durable memory or an action.
 * Keep this separate from conversationOnly: recall must not drop prior history
 * through the standalone small-talk route.
 */
export function conversationHistoryRecall(text) {
  if (typeof text !== 'string' || text.length > 260) return false;
  const { lead } = splitReplyFormat(text.normalize('NFKC').trim());
  const value = lead.replace(/ +/gu, ' ');
  if (/(?:\b(?:and|then|or)\b|(?:^| )(?:(?:и|или|затем|потом))(?= |$))/iu.test(value))
    return false;
  return [
    /^(?:what|which)(?: [\p{L}\p{N}_ -]{1,90})? did i (?:(?:just|earlier|previously) )?(?:say|mention|name|tell you)(?: (?:earlier|before|previously|just now|in this (?:chat|conversation)))?[?？]$/iu,
    /^(?:что|како[йея]|какая|какие|какого цвета)(?: [\p{L}\p{N}_ -]{1,90})? я (?:(?:только что|ранее|раньше|до этого|в этой беседе|в этом чате) )?(?:назвал[аи]?|называл[аи]?|сказал[аи]?|говорил[аи]?|упомянул[аи]?|упоминал[аи]?)(?: (?:только что|ранее|раньше|до этого|в этой беседе|в этом чате))?[?？]$/iu,
  ].some((pattern) => pattern.test(value));
}

export function conversationOpinion(text) {
  const value = text.trim();
  return (
    value.length <= 160 &&
    /^(?:what do you think (?:about|of)|что ты думаешь (?:о|об)|как ты относишься (?:к|ко))\s+[^?!.;\r\n]+[?!]?$/iu.test(
      value,
    ) &&
    !/\s(?:and|then|затем|потом)\s|[, ]и\s/iu.test(value)
  );
}

/** Identify unambiguous social turns without swallowing commands. */
export function conversationOnly(text, routing) {
  if (routing?.mode === 'fast' && routing.reason === 'simple-dialogue') return true;
  if (typeof text !== 'string' || text.length > 260) return false;
  const value = text.normalize('NFKC').trim();
  const greeting = splitReplyFormat(value).lead.toLowerCase().replace(/\s+/gu, ' ');
  if (greeting.length > 100) return false;
  return (
    conversationFollowUp(greeting) ||
    conversationCorrection(greeting) ||
    /^(?:(?:ho[- ,.]+){2}ho[!,. ]*)?(?:merry christmas|happy holidays|happy new year|с рождеством|с новым годом)[.!]*$/u.test(
      greeting,
    ) ||
    /^(?:yeah[, ]+)?i (?:can )?hear(?: you)?[.!]*$/u.test(greeting) ||
    /^(?:(?:how are you(?: doing| feeling)?|how(?:['’]s| is) it going)(?: today| tonight| this (?:morning|afternoon|evening)| right now)?|как (?:дела|ты|жизнь)(?: сегодня| сейчас)?|comment (?:vas-tu|ça va)(?: aujourd['’]hui)?|¿?cómo estás(?: hoy)?|wie geht(?:['’]s| es dir)(?: heute)?)\s*[?!.]*$/u.test(
      greeting,
    ) ||
    /^(?:what(?: are|['’]re) you (?:doing|up to)(?: (?:right )?now)?|(?:что|чем) ты (?:сейчас )?(?:делаешь|занимаешься)(?: сейчас)?|(?:qu['’]est-ce que tu fais|que fais-tu)(?: en ce moment)?|¿?qué (?:estás haciendo|haces)(?: ahora)?)[?？!.。]*$/u.test(
      greeting,
    ) ||
    /^(?:(?:hey|hi|hello|привет|здравствуй)[,! ]+)?(?:capri|капри|johnny(?: silverhand)?|джонни(?: сильверхенд)?)[,! ]*(?:(?:how are you(?: doing)?|как (?:твои )?дела|как ты)[?!.]*)?$/u.test(
      greeting,
    ) ||
    /^(?:(?:say|скажи)\s+)?(?:hi|hello|hey|привет|здравствуй)(?:[, ]+(?:capri|капри|johnny(?: silverhand)?|джонни(?: сильверхенд)?))?(?:\s+briefly)?[?!.]*$/u.test(
      greeting,
    ) ||
    /^(?:bonjour|salut|coucou|hola|buenas|hallo|guten tag|olá|ola|oi|ciao|buongiorno|merhaba|你好|您好|こんにちは|안녕|안녕하세요|مرحبا)(?:[,，! ]*(?:capri|капри|johnny(?: silverhand)?|джонни(?: сильверхенд)?))?[?!.！。]*$/u.test(
      greeting,
    ) ||
    /^(?:are you (?:an ai|a bot|artificial intelligence)|(?:а )?ты (?:ии|бот|искусственный интеллект)|¿?(?:tú )?eres (?:una ia|un bot|inteligencia artificial)|(?:você é|és) (?:uma ia|um bot|inteligência artificial)|(?:tu es|es-tu|est-ce que tu es) (?:une ia|un bot|une intelligence artificielle))\s*[?!.]*$/u.test(
      greeting,
    ) ||
    /^(?:(?:hey|hi|hello|привет)[,! .]+)?(?:who are you|what(?:['’]s| is) your name|what should i call you|кто ты|как тебя зовут|как к тебе обращаться|¿?(?:qui es-tu|quién eres|cómo te llamas)|wer bist du|wie heißt du|你是谁|你叫什么名字|あなたは誰)[?？!.。]*$/u.test(
      greeting,
    )
  );
}

/** A read-only review of code supplied in chat needs no desktop or file tools. */
export function suppliedCodeReview(text) {
  const value = text.trim();
  const fence = /\r?\n\x60{3}[\w+-]*\r?\n[\s\S]+\r?\n\x60{3}$/u.exec(value);
  const lead = (fence ? value.slice(0, fence.index) : value)
    .trim()
    .replace(/[.!?:]$/u, '')
    .replace(/^(?:please|пожалуйста|por favor)[ ,]+/iu, '')
    .trimEnd();
  return [
    /^(?:review|explain)\s+(?:this|the following)\s+(?:code|snippet)$/iu,
    /^(?:проверь|разбери|объясни)\s+(?:этот|следующий)\s+код$/iu,
    /^(?:revise|analise|explique)\s+(?:este|esse|o seguinte)\s+c[oó]digo$/iu,
    /^(?:fa[cç]a\s+uma\s+)?revis[aã]o\s+(?:de|do)\s+c[oó]digo$/iu,
  ].some((pattern) => pattern.test(lead));
}

/** A factual question may include answer formatting. Keep compound actions on the normal route. */
export function factualQuestion(text) {
  const value = splitReplyFormat(text.trim()).lead;
  return (
    (/^(?:what (?:is|are|was|does|colou?r)|who (?:is|are|was|wrote|invented)|where (?:is|are)|when (?:is|was|did)|why (?:is|are|does)|how (?:does|do i)|что (?:такое|значит|означает)|кто (?:такой|такая|написал)|где (?:находится|расположен)|почему|как (?:работает|устроен)|как(?:ой|ая|ое|ие) (?:сейчас )?у меня|какого цвета|¿?(?:qu[eé] (?:es|significa)|d[oó]nde (?:est[aá]|queda)|c[oó]mo funciona|por qu[eé])|o que (?:é|significa)|onde fica|como funciona|por que)\s+[^?？.!;\r\n]+[?？]$/iu.test(
      value,
    ) ||
      /^(?:вспомни (?:мо[йюёеи]|нашу|наше|наш) [^?,.!;\r\n]{1,100}|recall (?:my|our) [^?,.!;\r\n]{1,100})[?.!]?$/iu.test(
        value,
      )) &&
    !/\s(?:and|then|e depois|y luego|а затем|и затем|после этого)\s/iu.test(value)
  );
}
