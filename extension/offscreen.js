// Plays Lumi's server voice (Malayalam and others) inside the extension, so websites' autoplay rules
// and security policies can't block it. The background script sends 'lumi-audio-play' / 'lumi-audio-stop'.
let audio = null;
let current = null; // { id, done }

function finish(result) {
  if (!current) return;
  const c = current;
  current = null;
  chrome.runtime.sendMessage({ type: 'lumi-audio-done', id: c.id, ...result }).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.target !== 'offscreen') return;
  if (msg.type === 'lumi-audio-stop') {
    if (audio) audio.pause();
    audio = null;
    finish({ ok: true, stopped: true });
    return;
  }
  if (msg.type === 'lumi-audio-play') {
    if (audio) audio.pause();
    finish({ ok: true, stopped: true });
    current = { id: msg.id };
    audio = new Audio(`data:${msg.mime || 'audio/mpeg'};base64,${msg.audio}`);
    audio.playbackRate = msg.rate || 1;
    audio.onended = () => finish({ ok: true });
    audio.onerror = () => finish({ ok: false, error: 'Could not play the voice.' });
    audio.play().catch((e) => finish({ ok: false, error: `Could not play the voice. (${e.name})` }));
  }
});
