// Lumi notice reader: turns an official notice (PDF, scanned PDF, image or web page) into
// what / who / what to do and by when, plus an easy-to-read version you can listen to.
import * as pdfjs from './lib/pdf.min.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/pdf.worker.min.mjs');

const THEMES = [
  { bg: '#FFF8E7', ink: '#2B2622', hl: '#FFD66B' },
  { bg: '#E9F7F1', ink: '#1E2B26', hl: '#A8E6CF' },
  { bg: '#E8F1FB', ink: '#1C2433', hl: '#B9D8FF' },
  { bg: '#FDEDE4', ink: '#2E221D', hl: '#FFC4A3' },
  { bg: '#1E1C26', ink: '#EDE7D9', hl: '#6B5BD6' },
];
const LEVELS = ['Very simple', 'Simple', 'Standard'];
const LANGS = [['en', 'English'], ['ml', 'മലയാളം'], ['hi', 'हिन्दी'], ['ta', 'தமிழ்']];
const DEFAULTS = { lang: 'en', level: 'Simple', theme: 0, font: 'Lexend', size: 19, letter: 0.04, rate: 1 };
let S = { ...DEFAULTS };

const params = new URLSearchParams(location.search);
const embed = params.get('embed') === '1';
if (embed) document.body.classList.add('embed');

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else n.setAttribute(k, v);
  }
  for (const c of [].concat(kids)) if (c != null) n.append(c);
  return n;
};
const show = (id, on = true) => ($(id).hidden = !on);

function applyLook() {
  const t = THEMES[S.theme] || THEMES[0];
  const r = document.documentElement.style;
  r.setProperty('--bg', t.bg);
  r.setProperty('--ink', t.ink);
  r.setProperty('--hl', t.hl);
  r.setProperty('--font', `"${S.font}",Lexend,Verdana,sans-serif`);
  r.setProperty('--size', `${S.size}px`);
  r.setProperty('--letter', `${S.letter}em`);
}

const api = (path, body) =>
  new Promise((resolve, reject) =>
    chrome.runtime.sendMessage({ type: 'api', path, body }, (r) => {
      if (chrome.runtime.lastError) return reject(new Error('Lumi is not running. Reload the extension.'));
      r?.ok ? resolve(r.data) : reject(new Error(r?.error || 'Something went wrong.'));
    }),
  );

function status(text) {
  show('pick', false);
  show('error', false);
  show('result', false);
  $('statusText').textContent = text;
  show('status');
}
function fail(msg) {
  show('status', false);
  $('error').textContent = msg;
  show('error');
}

// ---------- getting text out of the notice ----------

const toBase64 = (bytes) => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

async function pdfText(bytes) {
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false }).promise;
  const pages = Math.min(doc.numPages, 15);
  let text = '';
  for (let p = 1; p <= pages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    for (const it of tc.items) text += it.str + (it.hasEOL ? '\n' : ' ');
    text += '\n\n';
  }
  text = text.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.replace(/\s/g, '').length >= 60) return text;

  // Scanned notice: no text layer. Turn the first pages into pictures and read them.
  status('This notice is a scanned picture. Reading the words in it…');
  let out = '';
  for (let p = 1; p <= Math.min(doc.numPages, 3); p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement('canvas');
    canvas.width = vp.width;
    canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvas }).promise;
    const image = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
    const { text: t } = await api('/read-image', { image, mime: 'image/jpeg' });
    out += `${t}\n\n`;
  }
  return out.trim();
}

async function textFrom(bytes, type = '', name = '') {
  const head = new TextDecoder().decode(bytes.subarray(0, 5));
  if (head === '%PDF-' || /pdf/i.test(type) || /\.pdf$/i.test(name)) return pdfText(bytes);
  if (/^image\//.test(type) || /\.(png|jpe?g|webp|gif)$/i.test(name)) {
    status('Reading the words in this picture…');
    if (bytes.length > 4_000_000) throw new Error('This picture is too big to read.');
    return (await api('/read-image', { image: toBase64(bytes), mime: type || 'image/png' })).text;
  }
  const raw = new TextDecoder().decode(bytes);
  if (/html/i.test(type) || /<html|<body/i.test(raw.slice(0, 2000))) {
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    doc.querySelectorAll('script,style,nav,footer,header,noscript').forEach((n) => n.remove());
    return (doc.body?.innerText || doc.body?.textContent || '').trim();
  }
  return raw.trim();
}

async function load({ bytes, type, name, src }) {
  try {
    status('Opening the notice…');
    if (!bytes && src) {
      const res = await fetch(src, { credentials: 'include' }).catch(() => null);
      if (!res?.ok) throw new Error('Lumi could not open this notice. Download it, then choose the file here.');
      type = res.headers.get('content-type') || '';
      bytes = new Uint8Array(await res.arrayBuffer());
      name = name || decodeURIComponent(new URL(src).pathname.split('/').pop() || '');
    }
    if (!bytes?.length) throw new Error('This notice is empty.');
    if (bytes.length > 25_000_000) throw new Error('This file is too big for Lumi.');
    status('Finding the words in the notice…');
    const text = await textFrom(bytes, type, name);
    if (!text || text.replace(/\s/g, '').length < 20) throw new Error('Lumi could not find any words in this notice.');
    current = { text, name, src, qa: [] };
    await simplify();
  } catch (e) {
    fail(e.message || 'Lumi could not read this notice.');
  }
}

// ---------- simplify + show ----------

let current = null;
let showOriginal = false;

async function simplify() {
  status('Working out what this notice means for you…');
  try {
    current.result = await api('/notice', { text: current.text, level: S.level, lang: S.lang });
    current.qa = [];
    showOriginal = false;
    render();
  } catch (e) {
    fail(e.message);
  }
}

// read aloud (speech.js): device voice when it has the language, the Lumi server's voice otherwise
const synth = window.speechSynthesis;
let words = [];
const t = (k, v) => LumiT(S.lang, k, v);
globalThis.__lumiLang = 'en';
const speech = LumiSpeech.create({
  rate: () => S.rate,
  labels: () => ({ listen: `▶ ${t('Listen')}`, stop: `■ ${t('Stop')}` }),
  fetchAudio: (text, lang) => api('/speak', { text, lang }),
  onError: (m) => { const b = $('listen'); if (b) b.title = m; fail(m); show('result'); },
});
const stopSpeaking = () => speech.stop();
const speak = () => speech.speak(words, $('listen'));

/**
 * Every bit of text that Listen reads gets word spans, in reading order.
 * Numbers (money, %, dates) become tappable; phrases in `vague` get a dotted mark with their plain meaning.
 */
function readable(text, tag = 'div', cls = 'read', { vague = [], list = words } = {}) {
  const box = el(tag, { class: cls });
  for (const ptext of `${text}`.split(/\n{2,}|\n/).map((s) => s.trim()).filter(Boolean)) {
    const para = { text: ptext };
    const p = el('p');
    const marks = LumiNum.find(ptext).map((n) => ({ ...n, cls: 'lumi-num' }));
    const low = ptext.toLowerCase();
    for (const v of vague) {
      let i = low.indexOf(v.phrase.toLowerCase());
      while (i >= 0) {
        marks.push({ start: i, end: i + v.phrase.length, cls: 'vague', kind: 'vague', value: v.meaning, raw: v.phrase });
        i = low.indexOf(v.phrase.toLowerCase(), i + 1);
      }
    }
    const re = /\S+/g;
    let m, last = 0;
    while ((m = re.exec(ptext))) {
      if (m.index > last) p.append(ptext.slice(last, m.index));
      const end = m.index + m[0].length;
      const span = el('span', { class: 'w', text: m[0] });
      const mk = marks.find((x) => m.index < x.end && end > x.start);
      if (mk) {
        span.classList.add(mk.cls);
        span.dataset.kind = mk.kind;
        span.dataset.value = mk.value;
        span.dataset.raw = mk.raw;
        span.tabIndex = 0;
      }
      list.push({ el: span, para, start: m.index, end });
      p.append(span);
      last = end;
    }
    box.append(p);
  }
  return box;
}

// ---------- tap a number or a vague phrase: a small picture / plain meaning ----------
document.head.append(el('style', { text: LumiNum.CSS }));
const numtip = el('div', { class: 'numtip', role: 'dialog', hidden: '' });
document.body.append(numtip);
function showTip(target) {
  const { kind, value, raw } = target.dataset;
  numtip.replaceChildren(
    kind === 'vague'
      ? el('div', { class: 'ln-box' }, [el('div', { class: 'ln-big', text: `“${raw}”` }), el('div', { class: 'ln-words', text: value })])
      : LumiNum.explain(kind, kind === 'date' ? value : Number(value)),
  );
  numtip.hidden = false;
  const r = target.getBoundingClientRect();
  const w = numtip.offsetWidth;
  numtip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
  numtip.style.top = `${r.bottom + 8 + numtip.offsetHeight > innerHeight ? r.top - numtip.offsetHeight - 8 : r.bottom + 8}px`;
}
document.addEventListener('click', (e) => {
  const t = e.target.closest?.('.lumi-num,.vague');
  if (t) return showTip(t);
  if (!numtip.contains(e.target)) numtip.hidden = true;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') numtip.hidden = true;
  if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('.lumi-num,.vague')) { e.preventDefault(); showTip(e.target); }
});
addEventListener('scroll', () => (numtip.hidden = true), true);

// ---------- reminders ----------
const ICON = { register: '📝', pay: '💳', date: '📅', document: '📄', exam: '✍️', upload: '⬆️', sign: '✒️', visit: '🏫', call: '📞', read: '📖', submit: '📤', attend: '🙋', check: '✅', print: '🖨️', email: '✉️', photo: '📷', collect: '🎫', info: 'ℹ️' };
const isoOf = (item) => item.byIso || (() => { const d = LumiNum.parseDate(item.by); return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : ''; })();
const remindable = (item) => { const iso = isoOf(item); const dl = iso && LumiNum.daysLeft(iso); return dl && !dl.past ? iso : ''; };

function addReminders(items) {
  return new Promise((resolve) =>
    chrome.runtime.sendMessage(
      { type: 'reminder-add', items: items.map((i) => ({ what: i.do, by: i.by, iso: remindable(i), title: current.result.title, lang: S.lang })) },
      (r) => resolve(r?.added ?? 0),
    ),
  );
}

function calendarFile(items) {
  const esc = (s) => `${s}`.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ev = items.filter(remindable).map((i, n) => {
    const iso = remindable(i);
    const d = iso.replace(/-/g, '');
    const next = new Date(new Date(iso).getTime() + 86400000).toISOString().slice(0, 10).replace(/-/g, '');
    return ['BEGIN:VEVENT', `UID:lumi-${stamp}-${n}@lumi`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`,
      `SUMMARY:${esc(`Last day: ${i.do}`)}`, `DESCRIPTION:${esc(`${current.result.title}. From Lumi.`)}`,
      'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', `DESCRIPTION:${esc(i.do)}`, 'END:VALARM', 'END:VEVENT'].join('\r\n');
  });
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lumi//Notice reader//EN', ...ev, 'END:VCALENDAR'].join('\r\n');
  const a = el('a', { href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: 'lumi-deadlines.ics' });
  document.body.append(a);
  a.click();
  a.remove();
}

function levelChips(box) {
  box.replaceChildren(
    ...LANGS.map(([code, name]) =>
      el('button', {
        class: 'chip lang',
        lang: code,
        'aria-pressed': String(S.lang === code),
        text: name,
        onclick: () => {
          S.lang = code;
          globalThis.__lumiLang = code;
          chrome.storage.sync.set({ lang: code }).catch(() => {});
          levelChips(box);
          if (current) simplify();
        },
      }),
    ),
    el('span', { class: 'gap' }),
    ...LEVELS.map((l) =>
      el('button', {
        class: 'chip',
        'aria-pressed': String(S.level === l),
        text: l,
        onclick: () => {
          S.level = l;
          chrome.storage.sync.set({ level: l }).catch(() => {});
          levelChips(box);
          if (current) simplify();
        },
      }),
    ),
  );
}

function render() {
  stopSpeaking();
  words = [];
  numtip.hidden = true;
  show('status', false);
  show('error', false);
  const r = current.result;
  const out = $('result');
  out.replaceChildren();
  if (embed) {
    const lv = el('div', { class: 'levels inline', role: 'group', 'aria-label': 'How simple' });
    levelChips(lv);
    out.append(lv);
  }
  out.append(el('h1', { text: showOriginal ? 'Original notice' : r.title }));

  if (showOriginal) {
    out.append(readable(current.text, 'div', 'read', { vague: r.vague || [] }));
  } else {
    // 1. the calm answer first
    const todo = r.todo || [];
    const need = r.actionNeeded ?? todo.length > 0;
    const soon = todo.map((i) => remindable(i)).filter(Boolean).sort()[0];
    const soonDl = soon && LumiNum.daysLeft(soon);
    out.append(
      el('section', { class: `calm ${need ? 'need' : 'none'}` }, [
        el('div', { class: 'calm-icon', 'aria-hidden': 'true', text: need ? '📌' : '😌' }),
        el('div', {}, [
          readable(r.calm || t(need ? 'Yes, you need to do something.' : 'No. This is only for your information.'), 'div', 'calm-text'),
          soonDl ? el('span', { class: `left ${soonDl.days <= 3 ? 'soon' : ''}`, text: `⏳ ${soonDl.text}` }) : null,
        ]),
      ]),
    );

    // 2. picture steps
    if (todo.length) {
      out.append(el('h2', { text: t('Steps') }));
      const steps = el('ol', { class: 'steps' });
      todo.forEach((item, n) => {
        const own = [];
        const dl = item.by && LumiNum.daysLeft(isoOf(item) || item.by);
        const say = el('button', { class: 'mini', 'aria-label': t('Listen'), text: '🔊' });
        say.onclick = () => speech.speak(own, say);
        const remind = remindable(item)
          ? el('button', { class: 'mini', text: `⏰ ${t('Remind me')}`, onclick: async (e) => { const b = e.currentTarget; await addReminders([item]); b.textContent = `✓ ${t('Reminder set')}`; b.disabled = true; } })
          : null;
        steps.append(
          el('li', { class: 'step' }, [
            el('div', { class: 'step-n', text: String(n + 1) }),
            el('div', { class: 'step-icon', 'aria-hidden': 'true', text: ICON[item.icon] || '✅' }),
            readable(item.short || item.do, 'div', 'step-short', { list: own }),
            readable(item.do, 'div', 'step-do', { list: own }),
            item.by ? el('div', { class: 'step-by' }, [el('span', { class: 'by', text: t('By {d}', { d: item.by }) }), dl ? el('span', { class: `left ${dl.past ? 'past' : dl.days <= 3 ? 'soon' : ''}`, text: dl.text }) : null]) : null,
            el('div', { class: 'step-btns' }, [say, remind]),
          ]),
        );
        words.push(...own);
      });
      out.append(steps);
      if (todo.some(remindable)) {
        out.append(el('div', { class: 'row' }, [
          el('button', { class: 'btn', text: `⏰ ${t('Remind me of everything')}`, onclick: async (e) => { const b = e.currentTarget; const n = await addReminders(todo.filter(remindable)); b.textContent = `✓ ${t('Reminder set')} (${n})`; b.disabled = true; } }),
          el('button', { class: 'btn', text: `📅 ${t('Add to my calendar')}`, onclick: () => calendarFile(todo) }),
        ]));
      }
    }

    // 3. everything else, only when asked
    out.append(el('button', { class: 'more', 'aria-expanded': String(!!current.more), text: current.more ? `▲ ${t('Show less')}` : `▼ ${t('Tell me more')}`, onclick: () => { current.more = !current.more; render(); } }));
    if (current.more) {
      const cards = el('div', { class: 'cards' });
      if (r.what) cards.append(el('div', { class: 'card' }, [el('small', { text: t('What is it?') }), readable(r.what, 'div', '')]));
      if (r.who) cards.append(el('div', { class: 'card' }, [el('small', { text: t('Who is it for?') }), readable(r.who, 'div', '')]));
      out.append(cards);
      if (r.dates?.length) {
        out.append(
          el('h2', { text: t('Dates in this notice') }),
          el('ul', { class: 'dates' }, r.dates.map((d) => {
            const dl = LumiNum.daysLeft(d.iso || d.date);
            return el('li', {}, [el('b', { text: d.date }), el('span', { text: d.what }), dl ? el('span', { class: `left ${dl.past ? 'past' : dl.days <= 3 ? 'soon' : ''}`, text: dl.text }) : null]);
          })),
        );
      }
      if (r.simplified) out.append(el('h2', { text: t('The notice, made easy') }), readable(r.simplified));
      if (r.vague?.length) {
        out.append(
          el('h2', { text: t('Say it straight') }),
          el('ul', { class: 'straight' }, r.vague.map((v) => el('li', {}, [el('b', { text: `“${v.phrase}”` }), el('span', { text: ` → ${v.meaning}` })]))),
        );
      }
      if (r.keyTerms?.length) {
        const meaning = el('div', { class: 'meaning', hidden: '' });
        out.append(
          el('h2', { text: t('Hard words') }),
          el('div', { class: 'terms' }, r.keyTerms.map((k) =>
            el('button', { class: 'term', text: k.term, onclick: () => { meaning.textContent = `${k.term}: ${k.meaning}`; meaning.hidden = false; } }),
          )),
          meaning,
        );
      }
    }
  }

  // questions
  const qa = el('div', { class: 'qa' });
  for (const x of current.qa) qa.append(el('div', { class: 'q', text: t('You asked: {q}', { q: x.q }) }), el('div', { class: 'a', text: x.a }));
  const input = el('input', { id: 'ask', type: 'text', placeholder: 'Ask about this notice, e.g. “When is the last date?”', 'aria-label': 'Ask a question' });
  const go = el('button', { class: 'btn main', text: t('Ask') });
  const askIt = async () => {
    const q = input.value.trim();
    if (!q) return;
    go.disabled = true;
    go.textContent = '…';
    try {
      current.qa.push({ q, a: (await api('/ask', { context: current.text, question: q, level: S.level, lang: S.lang })).answer });
    } catch (e) {
      current.qa.push({ q, a: e.message });
    }
    render();
    $('ask')?.focus();
  };
  go.onclick = askIt;
  input.addEventListener('keydown', (e) => e.key === 'Enter' && askIt());
  out.append(el('h2', { text: t('Ask a question') }), qa, el('div', { class: 'ask' }, [input, go]));

  const bar = el('div', { class: 'bar' }, [
    el('button', { class: 'btn main', id: 'listen', text: `▶ ${t('Listen')}`, onclick: speak }),
    el('button', { class: 'btn', text: showOriginal ? t('Easy version') : t('Original'), onclick: () => { showOriginal = !showOriginal; render(); } }),
    current.src ? el('a', { class: 'btn', href: current.src, target: '_blank', rel: 'noopener', text: 'Open the file' }) : null,
    embed ? null : el('button', { class: 'btn', text: 'Another notice', onclick: () => { current = null; show('result', false); show('pick'); } }),
  ]);
  out.append(bar);
  show('result');
}

// ---------- start ----------

function pickFile(file) {
  if (!file) return;
  file.arrayBuffer().then((buf) => load({ bytes: new Uint8Array(buf), type: file.type, name: file.name }));
}
$('file').addEventListener('change', (e) => pickFile(e.target.files[0]));
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); pickFile(e.dataTransfer.files[0]); });

chrome.storage.sync.get(DEFAULTS).then((r) => {
  S = { ...DEFAULTS, ...r };
  globalThis.__lumiLang = S.lang;
  applyLook();
  levelChips($('levels'));

  const nonce = params.get('nonce');
  if (embed && nonce) {
    // The Lumi panel on the page hands over the notice it caught.
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || d.type !== 'lumi-notice' || d.nonce !== nonce) return;
      load({ bytes: d.bytes ? new Uint8Array(d.bytes) : null, type: d.mime, name: d.name, src: d.src });
    });
    window.parent.postMessage({ type: 'lumi-notice-ready', nonce }, '*');
    status('Opening the notice…');
  } else if (params.get('src')) {
    load({ src: params.get('src') });
  } else {
    show('pick');
  }
});
