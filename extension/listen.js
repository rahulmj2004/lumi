// Lumi voice typing window. It listens with Lumi's own microphone permission, so it works on every
// website, even ones that block or never ask for the microphone. The words go back to the form box.
const q = new URLSearchParams(location.search);
const tabId = Number(q.get('tab'));
const req = q.get('req');
const $ = (id) => document.getElementById(id);
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let alts = [], rec = null, listening = false, sent = false;

$('what').innerHTML = '';
$('what').append('Say your answer for: ', Object.assign(document.createElement('b'), { textContent: q.get('label') || 'this box' }));
$('tip').textContent = q.get('hint') || '';

const state = (t) => { $('state').textContent = t; };
function showErr(t) { $('err').textContent = t; $('err').style.display = t ? 'block' : 'none'; }
function setMic(on) { listening = on; $('mic').classList.toggle('on', on); $('mic').classList.toggle('off', !on); }
function showHeard(t, final) {
  $('heard').textContent = t || 'Your words will show here.';
  $('heard').classList.toggle('empty', !t);
  if (final) $('use').disabled = !t;
}
function send(type) {
  if (sent) return;
  sent = true;
  chrome.tabs.sendMessage(tabId, { type, req, alts }).catch(() => {});
  setTimeout(() => window.close(), 60);
}

async function start() {
  showErr('');
  if (!SR) { state('Voice typing is not available'); return showErr('Voice typing needs Google Chrome or Microsoft Edge.'); }
  try {
    // asks for the microphone once; Chrome remembers it for Lumi on every website
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
  } catch (e) {
    setMic(false);
    state('Microphone is blocked');
    return showErr(e.name === 'NotFoundError'
      ? 'Lumi could not find a microphone. Check that one is plugged in and turned on.'
      : 'Lumi needs the microphone. Click "Allow" when Chrome asks. If you clicked "Block", click the 🎤 or 🔒 icon at the top of this window and choose Allow, then press Say again.');
  }
  rec = new SR();
  rec.lang = q.get('lang') || 'en-IN';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 3;
  alts = [];
  showHeard('', true);
  rec.onstart = () => { setMic(true); state('Listening… speak now'); };
  rec.onresult = (e) => {
    let interim = '', fin = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) { fin += r[0].transcript; alts = [...r].map((a) => a.transcript.trim()).filter(Boolean); }
      else interim += r[0].transcript;
    }
    if (fin) { alts[0] = fin.trim(); showHeard(alts[0], true); }
    else showHeard(interim.trim(), false);
  };
  rec.onerror = (e) => {
    showErr({
      'no-speech': 'Lumi did not hear anything. Press Say again and speak a little louder.',
      'audio-capture': 'Lumi could not find a microphone. Check that one is plugged in and turned on.',
      'not-allowed': 'Lumi needs the microphone. Click the 🎤 or 🔒 icon at the top of this window and choose Allow.',
      network: 'Voice typing needs the internet. Check your connection and press Say again.',
      aborted: '',
    }[e.error] ?? 'Voice typing did not work. Press Say again.');
  };
  rec.onend = () => {
    setMic(false);
    state(alts[0] ? 'Is this right? Press ✓ Write it.' : 'Stopped');
  };
  try { rec.start(); } catch { /* already running */ }
}

$('mic').onclick = () => (listening ? rec?.stop() : start());
$('again').onclick = () => { rec?.abort(); setTimeout(start, 120); };
$('use').onclick = () => send('lumi-heard');
$('cancel').onclick = () => send('lumi-heard-cancel');
addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !$('use').disabled) send('lumi-heard');
  if (e.key === 'Escape') send('lumi-heard-cancel');
});
addEventListener('pagehide', () => send('lumi-heard-cancel'));
start();
