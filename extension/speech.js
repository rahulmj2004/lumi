// Lumi read-aloud, shared by the page panel (content script) and the notice reader.
// Uses the device's own voice for the text's language (word-by-word highlight). If the device has no voice
// for that language (Malayalam on most computers), it asks the Lumi server for speech and highlights the
// whole paragraph while it plays.
(() => {
  if (globalThis.LumiSpeech) return;

  /** Which language a piece of text is written in, from its script. */
  const scriptLang = (t) =>
    /[ഀ-ൿ]/.test(t) ? 'ml' : /[ऀ-ॿ]/.test(t) ? 'hi' : /[஀-௿]/.test(t) ? 'ta' : 'en';

  function create({ rate = () => 1, fetchAudio, player = null, onLoading = () => {}, onError = () => {}, labels = () => ({ listen: '▶ Listen', stop: '■ Stop' }) }) {
    const synth = globalThis.speechSynthesis;
    let speaking = null; // the button (or item) that started it
    let list = [];
    let audio = null;
    const cache = new Map(); // text -> Promise<object URL>

    function voiceFor(code) {
      if (!synth) return null;
      const vs = synth.getVoices().filter((v) => (v.lang || '').toLowerCase().replace('_', '-').startsWith(code));
      if (code === 'en') {
        const mine = vs.filter((v) => v.lang === navigator.language);
        if (mine.length) return mine.find((v) => v.localService) || mine[0];
      }
      return vs.find((v) => v.localService) || vs[0] || null; // local voices report word boundaries
    }

    const clear = () => list.forEach((w) => w.el.classList.remove('on', 'say'));

    function stop() {
      if (speaking && 'textContent' in speaking) speaking.textContent = labels().listen;
      speaking = null;
      synth?.cancel();
      if (audio) { audio.pause(); audio = null; }
      player?.stop();
      onLoading(false);
      clear();
    }

    function cloudAudio(text, code) {
      if (!cache.has(text)) {
        cache.set(text, fetchAudio(text, code).then(({ audio: b64, mime }) => {
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return URL.createObjectURL(new Blob([bytes], { type: mime || 'audio/wav' }));
        }));
        cache.get(text).catch(() => cache.delete(text));
      }
      return cache.get(text);
    }

    function speak(words, button) {
      if (speaking) return stop();
      const paras = [...new Set(words.map((w) => w.para))];
      if (!paras.length) return;
      speaking = button;
      list = words;
      if ('textContent' in button) button.textContent = labels().stop;
      let i = 0;
      const mine = () => speaking === button;

      const next = () => {
        if (!mine()) return;
        clear();
        if (i >= paras.length) return stop();
        const p = paras[i++];
        const pw = words.filter((w) => w.para === p);
        const code = scriptLang(p.text);
        const v = voiceFor(code);
        if (!v && code !== 'en') return playCloud(p, pw, code);
        if (!synth) return stop();
        const u = new SpeechSynthesisUtterance(p.text);
        if (v) u.voice = v;
        u.lang = v?.lang || code;
        u.rate = rate();
        u.onboundary = (e) => {
          if (e.name && e.name !== 'word') return;
          clear();
          const w = pw.find((x) => e.charIndex >= x.start && e.charIndex < x.end);
          if (w) {
            w.el.classList.add('on');
            w.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }
        };
        u.onend = next;
        u.onerror = () => stop();
        synth.speak(u);
      };

      const playCloud = (p, pw, code) => {
        pw.forEach((w) => w.el.classList.add('say'));
        pw[0]?.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        const after = paras[i];
        const failed = (e) => {
          if (!mine()) return;
          onError(e?.message || 'Could not read this aloud.');
          stop();
        };
        if (player) {
          // the extension plays it, so the website can't block the sound
          onLoading(true);
          if (after && scriptLang(after.text) === code) player.prefetch(after.text, code);
          player.play(p.text, code, rate()).then((r) => {
            onLoading(false);
            if (mine() && !r?.stopped) next();
          }, failed);
          return;
        }
        cloudAudio(p.text, code)
          .then((url) => {
            if (!mine()) return;
            if (after && scriptLang(after.text) === code) cloudAudio(after.text, code).catch(() => {});
            audio = new Audio(url);
            audio.playbackRate = rate();
            audio.onended = next;
            audio.onerror = () => failed(new Error('Could not play the voice.'));
            return audio.play();
          })
          .catch(failed);
      };

      synth?.cancel();
      next();
    }

    return { speak, stop, isSpeaking: (x) => (x ? speaking === x : !!speaking) };
  }

  globalThis.LumiSpeech = { create, scriptLang };
})();
