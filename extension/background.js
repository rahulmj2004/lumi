// Lumi service worker: right-click menu, toolbar button, shortcut, and calls to the Lumi server.
import { SERVER_URL, APP_TOKEN } from './config.js';
import './i18n.js';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'lumi-selection', title: 'Simplify with Lumi', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'lumi-image', title: 'Read this image with Lumi', contexts: ['image'] });
    chrome.contextMenus.create({ id: 'lumi-page', title: 'Simplify this page with Lumi', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'lumi-explain', title: "What's on this page? (Lumi)", contexts: ['page'] });
    chrome.contextMenus.create({ id: 'lumi-link', title: 'Simplify this notice with Lumi', contexts: ['link'] });
    chrome.contextMenus.create({ id: 'lumi-remind', title: 'Remind me about this (Lumi)', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'lumi-pictures', title: 'Show as pictures (Lumi)', contexts: ['selection', 'page'] });
  });
});

async function tell(tabId, msg) {
  try {
    await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    // The page was open before Lumi was installed, or Chrome blocks extensions here (chrome:// pages, the Web Store).
    try {
      await chrome.scripting?.executeScript({ target: { tabId }, files: ['i18n.js', 'speech.js', 'numbers.js', 'content.js'] });
      await chrome.tabs.sendMessage(tabId, msg);
    } catch {}
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === 'lumi-selection') tell(tab.id, { type: 'open', mode: 'text', text: info.selectionText });
  if (info.menuItemId === 'lumi-image') tell(tab.id, { type: 'open', mode: 'image', src: info.srcUrl });
  if (info.menuItemId === 'lumi-page') tell(tab.id, { type: 'open', mode: 'page' });
  if (info.menuItemId === 'lumi-remind') tell(tab.id, { type: 'open', mode: 'remind', text: info.selectionText });
  if (info.menuItemId === 'lumi-pictures') tell(tab.id, { type: 'open', mode: 'pictures', text: info.selectionText || '' });
  if (info.menuItemId === 'lumi-explain') tell(tab.id, { type: 'open', mode: 'explain' });
  if (info.menuItemId === 'lumi-link') {
    if (isPdfTab(tab)) openNoticeTab(info.linkUrl);
    else tell(tab.id, { type: 'open', mode: 'notice', src: info.linkUrl });
  }
});

const isPdfTab = (tab) => /\.pdf($|[?#])/i.test(tab?.url || '');
const openNoticeTab = (src) =>
  chrome.tabs.create({ url: chrome.runtime.getURL(`notice.html${src ? `?src=${encodeURIComponent(src)}` : ''}`) });

chrome.action.onClicked.addListener((tab) => {
  // Chrome's own PDF viewer can't host Lumi's panel, so a PDF opens in the notice reader instead.
  if (isPdfTab(tab)) return openNoticeTab(tab.url);
  if (tab?.id) tell(tab.id, { type: 'toggle' });
});
chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd === 'simplify-selection' && tab?.id) tell(tab.id, { type: 'shortcut' });
});

// ---------- server calls ----------

async function deviceId() {
  const { device } = await chrome.storage.local.get('device');
  if (device) return device;
  const id = crypto.randomUUID();
  await chrome.storage.local.set({ device: id });
  return id;
}

async function server() {
  const { serverUrl } = await chrome.storage.sync.get('serverUrl');
  return (serverUrl || SERVER_URL || '').trim().replace(/\/+$/, '');
}

async function call(path, body) {
  const base = await server();
  if (!base) throw new Error('Lumi is not connected to a server yet. Add the server address in Lumi settings (⚙).');
  let res;
  try {
    res = await fetch(base + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Lumi-Device': await deviceId(),
        ...(APP_TOKEN ? { 'X-Lumi-Token': APP_TOKEN } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the Lumi server. Check your internet connection.');
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `Lumi server error ${res.status}`);
  return j;
}

async function imageToBase64(src) {
  const res = await fetch(src);
  if (!res.ok) throw new Error('Could not load this image.');
  const blob = await res.blob();
  if (blob.size > 4_000_000) throw new Error('This image is too big to read.');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { image: btoa(bin), mime: blob.type || 'image/png' };
}

// ---------- server voice, played in an offscreen extension page (websites can't block it) ----------
const voiceCache = new Map(); // `${lang}|${text}` -> Promise<{audio, mime}>
const playing = new Map(); // id -> reply callback
function getVoice(text, lang) {
  const k = `${lang}|${text}`;
  if (!voiceCache.has(k)) {
    voiceCache.set(k, call('/speak', { text, lang }));
    voiceCache.get(k).catch(() => voiceCache.delete(k));
    if (voiceCache.size > 40) voiceCache.delete(voiceCache.keys().next().value);
  }
  return voiceCache.get(k);
}
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument?.()) return;
  try {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Read text aloud in languages the computer has no voice for.',
    });
  } catch (e) {
    if (!/single offscreen|already/i.test(e.message)) throw e;
  }
}

// Voice typing: open Lumi's small listening window next to the page (works on every site)
const listenWins = new Map();
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'lumi-listen' || !sender.tab) return;
  (async () => {
    const old = listenWins.get(sender.tab.id);
    if (old) chrome.windows.remove(old).catch(() => {});
    const w = await chrome.windows.get(sender.tab.windowId).catch(() => null);
    const width = 420, height = 470;
    const left = w ? Math.max(0, w.left + w.width - width - 24) : undefined;
    const top = w ? w.top + 90 : undefined;
    const url = chrome.runtime.getURL(`listen.html?${new URLSearchParams({ tab: sender.tab.id, req: msg.req, lang: msg.lang, label: msg.label || '', hint: msg.hint || '' })}`);
    const win = await chrome.windows.create({ url, type: 'popup', width, height, left, top, focused: true })
      .catch(() => chrome.windows.create({ url, type: 'popup', width, height, focused: true })); // position off-screen: let Chrome place it
    listenWins.set(sender.tab.id, win.id);
  })();
});
chrome.windows.onRemoved.addListener((id) => { for (const [t, w] of listenWins) if (w === id) listenWins.delete(t); });

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === 'lumi-audio-done') {
    playing.get(msg.id)?.(msg.ok ? { ok: true, data: { stopped: !!msg.stopped } } : { ok: false, error: msg.error });
    playing.delete(msg.id);
    return;
  }
  if (msg?.type === 'voice-prefetch') {
    getVoice(msg.text, msg.lang).catch(() => {});
    return;
  }
  if (msg?.type === 'voice-stop') {
    chrome.runtime.sendMessage({ target: 'offscreen', type: 'lumi-audio-stop' }).catch(() => {});
    return;
  }
  if (msg?.type === 'voice-play') {
    const id = crypto.randomUUID();
    (async () => {
      const { audio, mime } = await getVoice(msg.text, msg.lang);
      await ensureOffscreen();
      playing.set(id, reply);
      await chrome.runtime.sendMessage({ target: 'offscreen', type: 'lumi-audio-play', id, audio, mime, rate: msg.rate });
    })().catch((e) => {
      playing.delete(id);
      reply({ ok: false, error: e.message });
    });
    return true; // replies when the voice has finished
  }
  if (msg?.type === 'open-notice-tab') {
    openNoticeTab(msg.src);
    return;
  }
  if (msg?.type !== 'api') return;
  (async () => {
    if (msg.path === '/read-image' && msg.src) return call('/read-image', await imageToBase64(msg.src));
    return call(msg.path, msg.body);
  })().then(
    (data) => reply({ ok: true, data }),
    (e) => reply({ ok: false, error: e.message }),
  );
  return true; // async reply
});

// ---------- "Remember for me": deadline reminders ----------
// Each reminder fires at 9:00 the day before and at 9:00 on the last day. It shows a pop-up that stays until
// dismissed, can be read aloud, and can flash the screen (for people who can't hear it).

const REM_KEY = 'reminders';
const tr = (lang, k, v) => globalThis.LumiT(lang || 'en', k, v);
const at9 = (iso, daysBefore) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d - daysBefore, 9, 0, 0).getTime();
};

async function getReminders() {
  return (await chrome.storage.local.get(REM_KEY))[REM_KEY] || [];
}
async function schedule(r) {
  for (const [kind, before] of [['before', 1], ['day', 0]]) {
    const when = at9(r.iso, before);
    if (when > Date.now()) await chrome.alarms.create(`lumi-rem|${r.id}|${kind}`, { when });
  }
}
async function addReminders(items) {
  const list = await getReminders();
  let added = 0;
  for (const it of items) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(it.iso || '') || at9(it.iso, 0) < Date.now() - 86400000) continue;
    if (list.some((r) => r.iso === it.iso && r.what === it.what)) { added++; continue; }
    const r = { id: crypto.randomUUID(), what: `${it.what}`.slice(0, 200), by: `${it.by || ''}`.slice(0, 60), iso: it.iso, title: `${it.title || ''}`.slice(0, 100), lang: it.lang || 'en' };
    list.push(r);
    await schedule(r);
    added++;
  }
  list.sort((a, b) => a.iso.localeCompare(b.iso));
  await chrome.storage.local.set({ [REM_KEY]: list });
  return added;
}
async function removeReminder(id) {
  await chrome.storage.local.set({ [REM_KEY]: (await getReminders()).filter((r) => r.id !== id) });
  for (const kind of ['before', 'day']) await chrome.alarms.clear(`lumi-rem|${id}|${kind}`);
}

async function fireReminder(r, kind) {
  const { remindVoice = true, remindFlash = true } = await chrome.storage.sync.get(['remindVoice', 'remindFlash']);
  const message = tr(r.lang, kind === 'day' ? 'Today is the last day to: {x}' : 'Tomorrow is the last day to: {x}', { x: r.what });
  chrome.notifications.create(`lumi-note|${r.id}|${Date.now()}`, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: `⏰ ${tr(r.lang, 'Lumi reminder')}`,
    message,
    contextMessage: r.title,
    requireInteraction: true,
    priority: 2,
  });
  if (remindFlash) {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'lumi-flash', text: message }).catch(() => {});
  }
  if (remindVoice) {
    if ((r.lang || 'en') === 'en') chrome.tts.speak(message, { rate: 0.95 });
    else {
      try {
        const { audio, mime } = await getVoice(message, r.lang);
        await ensureOffscreen();
        await chrome.runtime.sendMessage({ target: 'offscreen', type: 'lumi-audio-play', id: crypto.randomUUID(), audio, mime, rate: 1 });
      } catch {
        chrome.tts.speak(message);
      }
    }
  }
  if (kind === 'day') setTimeout(() => removeReminder(r.id), 1000); // last one for this deadline
}

chrome.alarms.onAlarm.addListener(async (a) => {
  const [tag, id, kind] = a.name.split('|');
  if (tag !== 'lumi-rem') return;
  const r = (await getReminders()).find((x) => x.id === id);
  if (r) fireReminder(r, kind);
});
chrome.notifications.onClicked.addListener((id) => chrome.notifications.clear(id));

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === 'reminder-add') {
    addReminders(msg.items || []).then((added) => reply({ ok: true, added }));
    return true;
  }
  if (msg?.type === 'reminder-list') {
    getReminders().then((list) => reply({ ok: true, list }));
    return true;
  }
  if (msg?.type === 'reminder-remove') {
    removeReminder(msg.id).then(() => reply({ ok: true }));
    return true;
  }
  if (msg?.type === 'reminder-test') {
    // "Try it now": shows exactly what the person will get on the day, in 3 seconds
    getReminders().then((list) => {
      const r = list.find((x) => x.id === msg.id) || list[0];
      if (r) setTimeout(() => fireReminder({ ...r, id: `test-${r.id}` }, 'day'), 3000);
      reply({ ok: !!r });
    });
    return true;
  }
});
