import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const env = {
  GROQ_API_KEY: 'g', GEMINI_API_KEY: 'm', GROQ_MODEL: 'openai/gpt-oss-120b',
  GROQ_VISION_MODEL: 'vision', GEMINI_MODEL: 'gemini-2.5-flash',
};
let calls;
const realFetch = globalThis.fetch;
const reply = (status, body) => new Response(JSON.stringify(body), { status });
const groqOk = (text) => reply(200, { choices: [{ message: { content: text } }] });
const geminiOk = (text) => reply(200, { candidates: [{ content: { parts: [{ text }] } }] });
function mock(...responses) {
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), body: JSON.parse(init.body) }); return responses.shift(); };
}
beforeEach(() => { calls = []; globalThis.fetch = realFetch; });

const post = (path, body, headers = { 'X-Lumi-Device': 'dev1' }, e = env) =>
  worker.fetch(new Request(`https://x${path}`, { method: 'POST', headers, body: JSON.stringify(body) }), e);

test('simplify returns parsed JSON from Groq', async () => {
  mock(groqOk('```json\n{"title":"Plants","simplified":"Plants make food.","keyTerms":[{"term":"photosynthesis","meaning":"How plants make food."}]}\n```'));
  const res = await post('/simplify', { text: 'Photosynthesis is...', level: 'Very simple' });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.title, 'Plants');
  assert.equal(j.keyTerms[0].term, 'photosynthesis');
  assert.match(calls[0].url, /groq/);
  assert.match(calls[0].body.messages[0].content, /reading age of about 8/);
});

test('falls back to Gemini when Groq fails', async () => {
  mock(reply(500, { error: 'down' }), geminiOk('{"title":"T","simplified":"S","keyTerms":[]}'));
  const j = await (await post('/simplify', { text: 'hello' })).json();
  assert.equal(j.simplified, 'S');
  assert.match(calls[1].url, /generativelanguage/);
});

test('both providers down gives a friendly 502', async () => {
  mock(reply(500, {}), reply(429, {}));
  const res = await post('/simplify', { text: 'hello' });
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /busy/);
});

test('ask returns plain answer', async () => {
  mock(groqOk(' It is on Friday. '));
  const j = await (await post('/ask', { context: 'Due Friday', question: 'When?' })).json();
  assert.equal(j.answer, 'It is on Friday.');
});

test('read-image prefers Gemini and sends inline image', async () => {
  mock(geminiOk('STOP'));
  const j = await (await post('/read-image', { image: 'data:image/png;base64,AAAA', mime: 'image/png' })).json();
  assert.equal(j.text, 'STOP');
  assert.equal(calls[0].body.contents[0].parts[1].inline_data.data, 'AAAA');
});

test('needs device id, checks token and rate limit', async () => {
  assert.equal((await post('/simplify', { text: 'x' }, {})).status, 400);
  assert.equal((await post('/simplify', { text: 'x' }, { 'X-Lumi-Device': 'd' }, { ...env, APP_TOKEN: 't' })).status, 401);
  const limited = { ...env, PER_DEVICE: { limit: async () => ({ success: false }) } };
  assert.equal((await post('/simplify', { text: 'x' }, { 'X-Lumi-Device': 'd' }, limited)).status, 429);
});

test('no keys configured gives 503; empty text 400; CORS preflight', async () => {
  assert.equal((await post('/simplify', { text: 'x' }, undefined, { GROQ_MODEL: 'm' })).status, 503);
  assert.equal((await post('/simplify', { text: '  ' })).status, 400);
  const pre = await worker.fetch(new Request('https://x/simplify', { method: 'OPTIONS' }), env);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), '*');
  const h = await (await worker.fetch(new Request('https://x/health'), env)).json();
  assert.deepEqual(h.providers, { groq: true, gemini: true });
});

test('explain-page keeps only real link numbers', async () => {
  mock(groqOk(JSON.stringify({ purpose: 'Exam news for students.', actions: [
    { label: 'Check your results', link: 2, why: 'See marks.' }, { label: 'Fake', link: 99, why: 'x' }],
    important: [{ text: 'S5 exam starts', date: '20-12-2026' }] })));
  const j = await (await post('/explain-page', { title: 'KTU', text: 'Announcements', links: [
    { i: 0, text: 'Home' }, { i: 1, text: 'About' }, { i: 2, text: 'Results' }] })).json();
  assert.equal(j.purpose, 'Exam news for students.');
  assert.deepEqual(j.actions.map((a) => a.link), [2]);
  assert.equal(j.important[0].date, '20-12-2026');
  assert.match(calls[0].body.messages[1].content, /2: Results/);
});

test('notice returns what/who/todo/dates', async () => {
  mock(groqOk(JSON.stringify({ title: 'Exam fee', what: 'Fee for S5 exam.', who: 'S5 students.',
    todo: [{ do: 'Pay the fee', by: '15-12-2026' }], dates: [{ date: '15-12-2026', what: 'Last day to pay' }],
    simplified: 'Pay by 15 December.', keyTerms: [] })));
  const j = await (await post('/notice', { text: 'NOTIFICATION ...' })).json();
  assert.equal(j.todo[0].by, '15-12-2026');
  assert.equal(j.who, 'S5 students.');
  assert.equal((await post('/notice', { text: '' })).status, 400);
});

test('simplify-blocks keeps ids and falls back to original text', async () => {
  mock(groqOk(JSON.stringify({ blocks: [{ id: 'b1', text: 'Pay by Friday.' }, { id: 'zz', text: 'junk' }],
    terms: [{ term: 'remittance', meaning: 'Paying money.' }] })));
  const j = await (await post('/simplify-blocks', { blocks: [
    { id: 'b1', text: 'Remittance of the prescribed fee shall be effected by Friday.' },
    { id: 'b2', text: 'Contact the office.' }] })).json();
  assert.deepEqual(j.blocks.map((b) => [b.id, b.text, b.changed]), [
    ['b1', 'Pay by Friday.', true], ['b2', 'Contact the office.', false]]);
  assert.equal(j.terms[0].term, 'remittance');
  assert.equal(j.done, 2);
});

test('simplify-blocks sends at most about 6000 characters per call', async () => {
  mock(groqOk('{"blocks":[]}'));
  const big = Array.from({ length: 10 }, (_, i) => ({ id: `b${i}`, text: 'x'.repeat(1400) }));
  const j = await (await post('/simplify-blocks', { blocks: big })).json();
  assert.equal(j.done, 4);
});

test('lang adds the language rule; English adds none', async () => {
  mock(groqOk('{"title":"t","simplified":"s","keyTerms":[]}'), groqOk('{"title":"t","simplified":"s","keyTerms":[]}'));
  await post('/simplify', { text: 'hello there', lang: 'ml' });
  await post('/simplify', { text: 'hello there' });
  assert.match(calls[0].body.messages[0].content, /Malayalam/);
  assert.doesNotMatch(calls[1].body.messages[0].content, /Malayalam/);
});

test('speak returns Gemini audio and needs a Gemini key', async () => {
  mock(reply(200, { steps: [{ type: 'model_output', content: [{ type: 'audio', data: 'UklGRg==', mime_type: 'audio/wav' }] }] }));
  const j = await (await post('/speak', { text: 'നമസ്കാരം', lang: 'ml' }, undefined, { ...env, GEMINI_TTS_MODEL: 'tts', GEMINI_TTS_VOICE: 'Kore' })).json();
  assert.equal(j.audio, 'UklGRg==');
  assert.match(calls[0].url, /interactions/);
  assert.equal((await post('/speak', { text: 'x' }, undefined, { ...env, GEMINI_API_KEY: '' })).status, 503);
});

test('speak prefers ElevenLabs when its key is set', async () => {
  mock(new Response(new Uint8Array([73, 68, 51]), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } }));
  const e2 = { ...env, ELEVENLABS_API_KEY: 'x', ELEVEN_MODEL: 'eleven_v3', ELEVEN_VOICE: 'v1', ELEVEN_VOICE_ML: 'v2' };
  const j = await (await post('/speak', { text: 'നമസ്കാരം', lang: 'ml' }, undefined, e2)).json();
  assert.equal(j.audio, 'SUQz');
  assert.equal(j.mime, 'audio/mpeg');
  assert.match(calls[0].url, /elevenlabs\.io\/v1\/text-to-speech\/v2/);
  assert.equal(calls[0].body.model_id, 'eleven_v3');
});

test('notice: calm line, picture steps, ISO dates, vague phrases kept only if in the notice', async () => {
  mock(groqOk(JSON.stringify({
    title: 'Exam', actionNeeded: true, calm: 'Yes, 1 thing.',
    todo: [{ do: 'Pay the fee', short: 'Pay fee', icon: 'pay', by: '18-12-2026', byIso: '2026-12-18' }, { do: 'X', icon: 'rocket', byIso: '18/12' }],
    dates: [{ date: '18-12-2026', iso: '2026-12-18', what: 'last date' }],
    vague: [{ phrase: 'shortly', meaning: 'No exact date is given.' }, { phrase: 'not in text', meaning: 'm' }],
  })));
  const j = await (await post('/notice', { text: 'Results will be published shortly. Pay by 18-12-2026.' })).json();
  assert.equal(j.calm, 'Yes, 1 thing.');
  assert.equal(j.todo[0].icon, 'pay');
  assert.equal(j.todo[0].byIso, '2026-12-18');
  assert.equal(j.todo[1].icon, 'check');
  assert.equal(j.todo[1].byIso, '');
  assert.deepEqual(j.vague.map((v) => v.phrase), ['shortly']);
});

test('explain-form keeps only known boxes', async () => {
  mock(groqOk('{"purpose":"Apply","fields":[{"i":0,"help":"Your name","example":"Anu K"},{"i":9,"help":"ghost"}]}'));
  const j = await (await post('/explain-form', { title: 'T', fields: [{ i: 0, label: 'Name', type: 'text' }] })).json();
  assert.deepEqual(j.fields.map((f) => f.i), [0]);
});

test('pictures returns cards with one emoji each', async () => {
  mock(groqOk('{"title":"Exam fee","kind":"steps","cards":[{"emoji":"💳","label":"Pay fee","detail":"Pay Rs. 1,250."},{"emoji":"","label":"x"}]}'));
  const j = await (await post('/pictures', { text: 'Pay the fee of Rs. 1,250.' })).json();
  assert.equal(j.kind, 'steps');
  assert.equal(j.cards[0].emoji, '💳');
  assert.equal(j.cards[1].emoji, '•');
});

test('make-reminder sends today and keeps only ISO dates', async () => {
  mock(groqOk('{"items":[{"what":"Pay the fee","iso":"2026-12-18","by":"18-12-2026"},{"what":"Bring ID","iso":"soon"}],"note":""}'));
  const j = await (await post('/make-reminder', { text: 'Pay by 18-12-2026', today: '2026-12-13' })).json();
  assert.match(calls[0].body.messages[0].content, /Today is 2026-12-13/);
  assert.equal(j.items[0].iso, '2026-12-18');
  assert.equal(j.items[1].iso, '');
  assert.equal(j.items[0].by, '18-12-2026');
});

test('make-reminder drops deadline words the text does not contain', async () => {
  mock(groqOk('{"items":[{"what":"Submit the form","iso":"2026-12-20","by":"next Tuesday"}],"note":""}'));
  const j = await (await post('/make-reminder', { text: 'Submit the form on or before 20 December 2026', today: '2026-12-13' })).json();
  assert.equal(j.items[0].by, '');
  assert.equal(j.items[0].iso, '2026-12-20');
});
