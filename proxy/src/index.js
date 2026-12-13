// Lumi proxy: holds the AI keys so the app and the Chrome extension never need one.
//
// POST /simplify  {text, level}            -> {title, simplified, keyTerms:[{term, meaning}]}
// POST /ask       {context, question, level} -> {answer}
// POST /read-image {image (base64), mime}  -> {text}
// GET  /health                              -> {ok, providers}
//
// Headers: X-Lumi-Device (random id per install, used for rate limiting),
//          X-Lumi-Token (only checked when the APP_TOKEN secret is set).

const MAX_TEXT = 12000;
const MAX_IMAGE_B64 = 6_000_000; // about 4.5 MB of image

const STYLE = `You help people with dyslexia read. Write for them:
- Short sentences (about 8-14 words). One idea per sentence.
- Common, everyday words. Explain any hard word you must keep.
- Active voice. No idioms, no sarcasm, no long lists of numbers.
- Short paragraphs (2-3 sentences). Use simple bullet points for steps.
- Keep every important fact, date, amount and instruction. Never invent facts.`;

const LEVELS = {
  'Very simple': 'Aim for a reading age of about 8 years.',
  Simple: 'Aim for a reading age of about 11 years.',
  Standard: 'Aim for a reading age of about 14 years. Keep more detail.',
};

const levelRule = (l) => LEVELS[l] || LEVELS.Simple;

const LANGS = {
  ml: 'Malayalam (മലയാളം)',
  hi: 'Hindi (हिन्दी)',
  ta: 'Tamil (தமிழ்)',
};
/** Rule added to every prompt: which language to write in. English needs no rule. */
const langRule = (lang) =>
  LANGS[lang]
    ? `\nWrite ALL your text (every JSON string value, including titles, terms and meanings) in ${LANGS[lang]}, in its own script. ` +
      'Use the simple, everyday spoken language people use at home, not formal or literary words. ' +
      'Keep numbers, dates, amounts, names and website names exactly as written. ' +
      'Every sentence and every short phrase must be in that language. Inside a sentence you may keep a single common English word ' +
      'that people say every day (exam, fee, online, hall ticket, college), but never a whole English phrase or sentence. ' +
      'In "terms", the term is a hard word from the ORIGINAL text, and the meaning is in the chosen language.'
    : '';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Lumi-Device, X-Lumi-Token',
  'Access-Control-Max-Age': '86400',
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });

// ---------- providers ----------

async function groq(env, system, user, { json: wantJson = false, image } = {}) {
  const content = image
    ? [
        { type: 'text', text: user },
        { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.data}` } },
      ]
    : user;
  const model = image ? env.GROQ_VISION_MODEL : env.GROQ_MODEL;
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
      ...(wantJson ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content },
      ],
    }),
  });
  if (!res.ok) throw new Error(`groq ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = await res.json();
  const text = body?.choices?.[0]?.message?.content || '';
  if (!text.trim()) throw new Error('groq returned no text');
  return text;
}

async function gemini(env, system, user, { json: wantJson = false, image } = {}) {
  const parts = [{ text: user }];
  if (image) parts.push({ inline_data: { mime_type: image.mime, data: image.data } });
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0.3, ...(wantJson ? { responseMimeType: 'application/json' } : {}) },
      }),
    },
  );
  if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = await res.json();
  const text = (body?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (!text.trim()) throw new Error('gemini returned no text');
  return text;
}

/** Tries each configured provider in order; images prefer Gemini. */
async function generate(env, system, user, opts = {}) {
  if (LANGS[opts.lang]) user += `\n\n(Reply in ${LANGS[opts.lang]} only, as described above.)`;
  const order = opts.image ? [['gemini', gemini], ['groq', groq]] : [['groq', groq], ['gemini', gemini]];
  const usable = order.filter(([name]) => (name === 'groq' ? env.GROQ_API_KEY : env.GEMINI_API_KEY));
  if (!usable.length) throw new HttpError(503, 'The Lumi server has no AI key set up yet.');
  let last;
  for (const [name, fn] of usable) {
    try {
      return await fn(env, system, user, opts);
    } catch (e) {
      last = e;
      console.log(`${name} failed: ${e.message}`);
    }
  }
  throw new HttpError(502, 'The AI is busy right now. Please try again in a moment.');
}

// ---------- routes ----------

function parseJsonReply(raw) {
  const cleaned = raw.replace(/^```(json)?|```$/gm, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch {}
    }
    return null;
  }
}

export async function simplify(env, { text, level, lang }) {
  text = `${text ?? ''}`.trim();
  if (!text) throw new HttpError(400, 'No text to simplify.');
  if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT);
  const raw = await generate(
    env,
    `${STYLE}\n${levelRule(level)}${langRule(lang)}\n` +
      'Reply ONLY with JSON: {"title": string (max 6 words), ' +
      '"simplified": string (the rewritten text, paragraphs separated by \\n\\n), ' +
      '"keyTerms": [{"term": string, "meaning": string (one short sentence)}] (0-6 hard words from the original)}',
    `Rewrite this text so it is easy to read:\n\n"""\n${text}\n"""`,
    { json: true, lang },
  );
  const j = parseJsonReply(raw);
  if (!j) return { title: 'Simplified text', simplified: raw.trim(), keyTerms: [] };
  return {
    title: `${j.title || 'Simplified text'}`,
    simplified: `${j.simplified || ''}`.trim(),
    keyTerms: (Array.isArray(j.keyTerms) ? j.keyTerms : [])
      .filter((k) => k && k.term)
      .slice(0, 8)
      .map((k) => ({ term: `${k.term}`, meaning: `${k.meaning || ''}` })),
  };
}

export async function ask(env, { context, question, level, lang }) {
  context = `${context ?? ''}`.slice(0, MAX_TEXT);
  question = `${question ?? ''}`.trim().slice(0, 500);
  if (!question) throw new HttpError(400, 'Please type a question.');
  const answer = await generate(
    env,
    `${STYLE}\n${levelRule(level)}${langRule(lang)}\nAnswer the question about the text. ` +
      'If the text does not contain the answer, say so simply. Plain text only, no markdown.',
    `Text:\n"""\n${context}\n"""\n\nQuestion: ${question}`,
    { lang },
  );
  return { answer: answer.trim() };
}

export async function readImage(env, { image, mime }) {
  image = `${image ?? ''}`.replace(/^data:[^,]+,/, '');
  if (!image) throw new HttpError(400, 'No image.');
  if (image.length > MAX_IMAGE_B64) throw new HttpError(413, 'This image is too big.');
  const text = await generate(
    env,
    'You read text out of images for people with dyslexia.',
    'Write out all the readable text in this image, in reading order. ' +
      'Keep paragraphs. Reply with the text only. If there is no text, reply with an empty string.',
    { image: { data: image, mime: /^image\/(png|jpeg|webp|gif)$/.test(mime) ? mime : 'image/png' } },
  );
  return { text: text.trim() };
}

const str = (v, max = 400) => `${v ?? ''}`.trim().slice(0, max);
const list = (v, max) => (Array.isArray(v) ? v : []).filter(Boolean).slice(0, max);

/**
 * "What's on this page?": the page's purpose, the 2-4 things a person most likely came to do
 * (each pointing at one of the page's own links by number), and dated or new items.
 */
export async function explainPage(env, { title, url, text, links, level, lang }) {
  text = str(text, 7000);
  const linkList = list(links, 200)
    .map((l, i) => ({ i: Number.isInteger(l?.i) ? l.i : i, text: str(l?.text, 120), pdf: !!l?.pdf }))
    .filter((l) => l.text);
  if (!text && !linkList.length) throw new HttpError(400, 'This page has no text to explain.');
  const raw = await generate(
    env,
    `${STYLE}\n${levelRule(level)}${langRule(lang)}\n` +
      'You help people with cognitive disabilities (ADHD, dyslexia, memory or learning difficulties) use busy websites. ' +
      'Look at the page and tell them, very simply, what it is for and what they can do. ' +
      'Pick only links that exist in the numbered list. Prefer the main tasks a visitor comes for, not menus like "Home" or "Contact". ' +
      'For "important", list new notices, deadlines, dates and fees from the page text, newest first. Copy dates exactly; never guess them.\n' +
      'Reply ONLY with JSON: {"purpose": string (one sentence, max 15 words), ' +
      '"actions": [{"label": string (2-5 words, starts with a verb), "link": number, "why": string (one short sentence)}] (2-4 items), ' +
      '"important": [{"text": string (one short sentence), "date": string (as written on the page, or "")}] (0-5 items)}',
    `Page title: ${str(title, 200)}\nAddress: ${str(url, 300)}\n\nPage text:\n"""\n${text}\n"""\n\n` +
      `Links (number: text):\n${linkList.map((l) => `${l.i}: ${l.text}${l.pdf ? ' (PDF)' : ''}`).join('\n')}`,
    { json: true, lang },
  );
  const j = parseJsonReply(raw) || {};
  const valid = new Set(linkList.map((l) => l.i));
  return {
    purpose: str(j.purpose, 200) || 'This page has information and links.',
    actions: list(j.actions, 4)
      .map((a) => ({ label: str(a.label, 60), link: Number(a.link), why: str(a.why, 160) }))
      .filter((a) => a.label && valid.has(a.link)),
    important: list(j.important, 5)
      .map((x) => ({ text: str(x.text, 200), date: str(x.date, 40) }))
      .filter((x) => x.text),
  };
}

/** Simplifies an official notice (usually a PDF): what, who, what to do and by when, then the easy version. */
export const ICONS = ['register', 'pay', 'date', 'document', 'exam', 'upload', 'sign', 'visit', 'call', 'read', 'submit', 'attend', 'check', 'print', 'email', 'photo', 'collect', 'info'];
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(`${v ?? ''}`.trim()) ? `${v}`.trim() : '');

export async function notice(env, { text, level, lang }) {
  text = `${text ?? ''}`.trim();
  if (!text) throw new HttpError(400, 'This notice has no text.');
  if (text.length > 16000) text = text.slice(0, 16000);
  const raw = await generate(
    env,
    `${STYLE}\n${levelRule(level)}${langRule(lang)}\n` +
      'This is an official notice (for example from a university, school or government office). ' +
      'People with cognitive disabilities need to know quickly what it means for them, without being frightened. ' +
      'Copy every date, amount, fee and deadline exactly. Never invent anything that is not in the notice.\n' +
      'Reply ONLY with JSON: {"title": string (max 6 words), ' +
      '"actionNeeded": boolean (true if the reader must do something), ' +
      '"calm": string (ONE short, calm, friendly sentence answering "Do I need to do anything?", for example ' +
      '"Yes, 2 things. The first one is due on 18-12-2026." or "No. This notice is only for your information."), ' +
      '"what": string (one sentence: what this notice is about), ' +
      '"who": string (one sentence: who it is for; "Everyone" if not said), ' +
      '"todo": [{"do": string (a short instruction starting with a verb), "short": string (the same in 2-4 words, for a picture card), ' +
      `"icon": one of ${JSON.stringify(ICONS)}, ` +
      '"by": string (the LAST date to do it, as written, or ""), "byIso": string (that date as YYYY-MM-DD, or "")}] (0-5), ' +
      'A date when something starts or opens is NOT a deadline: put it in "do" and keep "by" for the last date. ' +
      'Only list things the reader must do themselves (usually a student or a member of the public). Leave out jobs for officials ' +
      '(principals, staff, offices) unless the notice is written to them. ' +
      '"dates": [{"date": string (as written), "iso": string (YYYY-MM-DD or ""), "what": string}] (0-6, every date in the notice), ' +
      '"simplified": string (the whole notice rewritten simply, paragraphs separated by \\n\\n), ' +
      '"keyTerms": [{"term": string, "meaning": string}] (0-6), ' +
      '"vague": [{"phrase": string (copied EXACTLY from the notice), "meaning": string}] (0-5: vague, figurative or unclear phrases such as ' +
      '"shortly", "as applicable", "at the earliest", "in due course", "subject to"; the meaning says plainly what it means, ' +
      'or says honestly that the notice does not say exactly, for example "No exact date is given.")}',
    `Simplify this notice:\n\n"""\n${text}\n"""`,
    { json: true, lang },
  );
  const j = parseJsonReply(raw);
  if (!j) return { title: 'Notice', actionNeeded: false, calm: '', what: '', who: '', todo: [], dates: [], simplified: raw.trim(), keyTerms: [], vague: [] };
  const todo = list(j.todo, 5)
    .map((t) => ({
      do: str(t.do, 200),
      short: str(t.short, 60) || str(t.do, 40),
      icon: ICONS.includes(t.icon) ? t.icon : 'check',
      by: str(t.by, 60),
      byIso: isoDate(t.byIso),
    }))
    .filter((t) => t.do);
  return {
    title: str(j.title, 80) || 'Notice',
    actionNeeded: typeof j.actionNeeded === 'boolean' ? j.actionNeeded : todo.length > 0,
    calm: str(j.calm, 240),
    what: str(j.what, 300),
    who: str(j.who, 200),
    todo,
    dates: list(j.dates, 6).map((d) => ({ date: str(d.date, 60), iso: isoDate(d.iso), what: str(d.what, 160) })).filter((d) => d.date),
    simplified: str(j.simplified, 20000),
    keyTerms: list(j.keyTerms, 8).filter((k) => k.term).map((k) => ({ term: str(k.term, 60), meaning: str(k.meaning, 200) })),
    vague: list(j.vague, 5).map((v) => ({ phrase: str(v.phrase, 80), meaning: str(v.meaning, 200) })).filter((v) => v.phrase && text.toLowerCase().includes(v.phrase.toLowerCase())),
  };
}

/**
 * Form buddy: explains each box of a web form in easy words, with an example answer.
 * Only labels are sent, never what the person typed.
 */
export async function explainForm(env, { title, fields, level, lang }) {
  const input = list(fields, 40)
    .map((f) => ({ i: Number(f?.i), label: str(f?.label, 160), type: str(f?.type, 30), options: list(f?.options, 12).map((o) => str(o, 60)) }))
    .filter((f) => Number.isInteger(f.i) && f.label);
  if (!input.length) throw new HttpError(400, 'No form boxes found on this page.');
  const raw = await generate(
    env,
    `${STYLE}\n${levelRule(level)}${langRule(lang)}\n` +
      'You help a person with a cognitive disability fill in a web form. For EACH box, say in one short, easy sentence what to write or choose, ' +
      'and give a short made-up example of the right format (never a real person\'s data). If you are not sure what a box wants, say so honestly. ' +
      'Reply ONLY with JSON: {"purpose": string (one sentence: what this form is for), "fields": [{"i": number, "help": string, "example": string}]}',
    `Page: ${str(title, 200)}\nForm boxes:\n${input.map((f) => `${f.i}. ${f.label} (${f.type}${f.options.length ? `; choices: ${f.options.join(' | ')}` : ''})`).join('\n')}`,
    { json: true, lang },
  );
  const j = parseJsonReply(raw) || {};
  const ids = new Set(input.map((f) => f.i));
  return {
    purpose: str(j.purpose, 300),
    fields: list(j.fields, 40)
      .map((f) => ({ i: Number(f?.i), help: str(f?.help, 300), example: str(f?.example, 100) }))
      .filter((f) => ids.has(f.i) && f.help),
  };
}

/**
 * Easy page: rewrites a page's paragraphs one by one so each can replace the original in place.
 * Same ids in, same ids out; anything missing in the reply keeps its original text.
 */
export async function simplifyBlocks(env, { blocks, level, lang }) {
  const input = list(blocks, 30)
    .map((b) => ({ id: str(b?.id, 20), text: str(b?.text, 2500) }))
    .filter((b) => b.id && b.text);
  if (!input.length) throw new HttpError(400, 'No text to simplify.');
  let total = 0;
  const batch = input.filter((b) => (total += b.text.length) <= 6000 || b === input[0]);
  const raw = await generate(
    env,
    `${STYLE}\n${levelRule(level)}${langRule(lang)}\n` +
      'You get numbered blocks of text from one web page. Rewrite EACH block on its own so it is easy to read; ' +
      'it will replace the original block in the same place on the page. ' +
      'Never merge, split, drop or reorder blocks. Keep names, numbers, dates, amounts and links words exactly. ' +
      'A block can be about as long as the original, or shorter. If a block is already easy (or is just a name or a label), return it unchanged. ' +
      'Say it straight: replace vague or figurative phrases ("shortly", "in due course", "as applicable", "at the earliest") with plain words, ' +
      'and if the original gives no exact date or amount, say so honestly (for example "No exact date is given yet.").\n' +
      'Reply ONLY with JSON: {"blocks": [{"id": string, "text": string}], ' +
      '"terms": [{"term": string (a hard word that still appears in your text), "meaning": string (one short sentence)}] (0-8)}',
    JSON.stringify(batch),
    { json: true, lang },
  );
  const j = parseJsonReply(raw) || {};
  const byId = new Map(list(j.blocks, 60).map((b) => [str(b?.id, 20), str(b?.text, 3000)]));
  return {
    blocks: batch.map((b) => ({ id: b.id, text: byId.get(b.id) || b.text, changed: !!byId.get(b.id) })),
    terms: list(j.terms, 8).filter((t) => t?.term && t?.meaning).map((t) => ({ term: str(t.term, 60), meaning: str(t.meaning, 200) })),
    done: batch.length,
  };
}

/**
 * Speech for languages the person's device has no voice for (for example Malayalam on most computers).
 * Gemini TTS through the Interactions API; returns a WAV file as base64.
 */
export async function speak(env, { text, lang }) {
  text = str(text, 1200);
  if (!text) throw new HttpError(400, 'Nothing to read.');
  if (env.ELEVENLABS_API_KEY) {
    try {
      return await speakEleven(env, text, lang);
    } catch (e) {
      console.log(`elevenlabs failed: ${e.message}`);
      if (!env.GEMINI_API_KEY) throw new HttpError(502, 'Could not make the voice right now. Please try again.');
    }
  }
  if (!env.GEMINI_API_KEY) throw new HttpError(503, 'Reading aloud in this language needs a voice key (ElevenLabs or Gemini) on the Lumi server.');
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      model: env.GEMINI_TTS_MODEL,
      input: [{ type: 'user_input', content: [{ type: 'text', text,
        annotations: [{ type: 'speech_metadata', style: 'calm, warm, slow and very clear, for someone who finds reading hard' }] }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice: env.GEMINI_TTS_VOICE }] },
    }),
  });
  if (!res.ok) {
    console.log(`tts ${res.status}: ${(await res.text()).slice(0, 300)}`);
    throw new HttpError(502, 'Could not make the voice right now. Please try again.');
  }
  const audio = findAudio(await res.json());
  if (!audio) throw new HttpError(502, 'The voice service sent no audio.');
  return { audio: audio.data, mime: audio.mime || 'audio/wav', lang: lang || '' };
}

/** ElevenLabs Eleven v3 (speaks Malayalam, Hindi and Tamil well). Returns MP3 as base64. */
async function speakEleven(env, text, lang) {
  const voice = env.ELEVEN_VOICE_ML && lang === 'ml' ? env.ELEVEN_VOICE_ML : env.ELEVEN_VOICE;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_64`, {
    method: 'POST',
    headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: env.ELEVEN_MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { audio: btoa(bin), mime: 'audio/mpeg', lang: lang || '' };
}

/** Finds the first audio part anywhere in a Gemini response (Interactions or generateContent shape). */
function findAudio(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'audio' && typeof node.data === 'string') return { data: node.data, mime: node.mime_type || node.mimeType };
  if (node.inlineData?.data && /audio/.test(node.inlineData.mimeType || '')) return { data: node.inlineData.data, mime: node.inlineData.mimeType };
  for (const v of Array.isArray(node) ? node : Object.values(node)) {
    const f = findAudio(v);
    if (f) return f;
  }
  return null;
}

/** Turns hard text into a short picture story: a few cards, each one emoji and a few words. */
export async function pictures(env, { text, level, lang }) {
  text = str(text, 8000);
  if (!text) throw new HttpError(400, 'No text to turn into pictures.');
  const raw = await generate(
    env,
    `${STYLE}\n${levelRule(level)}${langRule(lang)}\n` +
      'Turn the text into a picture story for someone who finds reading very hard (for example after a stroke, or with an intellectual disability). ' +
      'Use 3 to 6 cards. Each card is ONE idea: one emoji that shows it clearly, a label of 2 to 5 words, and one short sentence. ' +
      'Keep every important number, date and amount exactly. Never invent anything.\n' +
      'Reply ONLY with JSON: {"title": string (max 6 words), "kind": "steps" | "facts", ' +
      '"cards": [{"emoji": string (exactly one emoji), "label": string, "detail": string}]}. Use "steps" when the cards are things to do in order.',
    `Text:\n"""\n${text}\n"""`,
    { json: true, lang },
  );
  const j = parseJsonReply(raw) || {};
  const cards = list(j.cards, 6)
    .map((c) => ({ emoji: [...str(c?.emoji, 16)].slice(0, 4).join('') || '•', label: str(c?.label, 60), detail: str(c?.detail, 200) }))
    .filter((c) => c.label);
  if (!cards.length) throw new HttpError(502, 'Lumi could not make pictures for this. Please try again.');
  return { title: str(j.title, 80) || 'In pictures', kind: j.kind === 'steps' ? 'steps' : 'facts', cards };
}

/** Finds what to be reminded about, and when, in any text the person picked. Relative dates use `today`. */
export async function makeReminder(env, { text, today, lang }) {
  text = str(text, 3000);
  if (!text) throw new HttpError(400, 'Choose some text with a date in it.');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(`${today}`) ? today : new Date().toISOString().slice(0, 10);
  const raw = await generate(
    env,
    `${STYLE}${langRule(lang)}\n` +
      `Today is ${day}. The person wants a reminder about the text below. Find the things they need to do (or the events) and the date for each. ` +
      'Work out relative dates ("next Friday", "within 7 days", "tomorrow") from today. If there is no date at all, use "" and say so in "note". ' +
      'Reply ONLY with JSON: {"items": [{"what": string (a short instruction starting with a verb, max 12 words), ' +
      '"iso": string (YYYY-MM-DD or ""), "by": string (the date as written in the text, or "")}] (1-3), "note": string}',
    `Text:\n"""\n${text}\n"""`,
    { json: true, lang },
  );
  const j = parseJsonReply(raw) || {};
  return {
    items: list(j.items, 3)
      .map((i) => {
        // "by" must be words the text really uses; the model sometimes invents one ("next Tuesday")
        const by = str(i?.by, 60);
        return { what: str(i?.what, 160), iso: /^\d{4}-\d{2}-\d{2}$/.test(`${i?.iso}`) ? i.iso : '', by: by && text.toLowerCase().includes(by.toLowerCase()) ? by : '' };
      })
      .filter((i) => i.what),
    note: str(j.note, 200),
  };
}

const routes = {
  '/pictures': pictures,
  '/make-reminder': makeReminder,
  '/explain-form': explainForm,
  '/speak': speak,
  '/simplify-blocks': simplifyBlocks,
  '/simplify': simplify,
  '/ask': ask,
  '/read-image': readImage,
  '/explain-page': explainPage,
  '/notice': notice,
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (url.pathname === '/health') {
      return json({ ok: true, providers: { groq: !!env.GROQ_API_KEY, gemini: !!env.GEMINI_API_KEY } });
    }
    const handler = routes[url.pathname];
    if (!handler || request.method !== 'POST') return json({ error: 'Not found' }, 404);

    try {
      if (env.APP_TOKEN && request.headers.get('X-Lumi-Token') !== env.APP_TOKEN) {
        throw new HttpError(401, 'This Lumi app is not allowed to use the server.');
      }
      const device = (request.headers.get('X-Lumi-Device') || '').slice(0, 64);
      if (!device) throw new HttpError(400, 'Missing device id.');
      if (env.PER_DEVICE) {
        const { success } = await env.PER_DEVICE.limit({ key: device });
        if (!success) throw new HttpError(429, 'Too many requests. Wait a minute and try again.');
      }
      let body;
      try {
        body = await request.json();
      } catch {
        throw new HttpError(400, 'Bad request.');
      }
      return json(await handler(env, body || {}));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.log(e.stack || e.message);
      return json({ error: status === 500 ? 'Something went wrong on the Lumi server.' : e.message }, status);
    }
  },
};
