// Lumi content script: the ✦ button on selected text, the reading panel, read-aloud,
// "What's on this page?", clean view, stop-movement, page fonts, and catching downloaded notices.
(() => {
  if (window.__lumiLoaded) return;
  window.__lumiLoaded = true;

  const THEMES = [
    { name: 'Cream', bg: '#FFF8E7', ink: '#2B2622', hl: '#FFD66B' },
    { name: 'Mint', bg: '#E9F7F1', ink: '#1E2B26', hl: '#A8E6CF' },
    { name: 'Sky', bg: '#E8F1FB', ink: '#1C2433', hl: '#B9D8FF' },
    { name: 'Peach', bg: '#FDEDE4', ink: '#2E221D', hl: '#FFC4A3' },
    { name: 'Night', bg: '#1E1C26', ink: '#EDE7D9', hl: '#6B5BD6' },
  ];
  const FONTS = ['Lexend', 'Atkinson Hyperlegible', 'Comic Neue'];
  const LEVELS = ['Very simple', 'Simple', 'Standard'];
  const LANGS = [['en', 'English'], ['ml', 'മലയാളം'], ['hi', 'हिन्दी'], ['ta', 'தமிழ்']];
  const DEFAULTS = { remindVoice: true, remindFlash: true, lang: 'en', level: 'Simple', theme: 0, font: 'Lexend', size: 19, letter: 0.04, line: 1.8, rate: 1, pageMode: false, pageColors: false, calm: false, serverUrl: '' };
  let S = { ...DEFAULTS };
  const url = (p) => chrome.runtime.getURL(p);
  const save = () => chrome.storage.sync.set(S).catch(() => {});
  const isPdfUrl = (u) => /\.pdf($|[?#])/i.test(u || '');

  // ---------- fonts (declared on the page: @font-face does not work inside a shadow root) ----------
  const fontTag = document.createElement('style');
  fontTag.id = 'lumi-fonts';
  fontTag.textContent = `
@font-face{font-family:"Lexend";src:url(${url('fonts/lexend.woff2')}) format("woff2");font-weight:300 700;font-display:swap}
@font-face{font-family:"Atkinson Hyperlegible";src:url(${url('fonts/atkinson-400.woff2')}) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"Atkinson Hyperlegible";src:url(${url('fonts/atkinson-700.woff2')}) format("woff2");font-weight:700;font-display:swap}
@font-face{font-family:"Comic Neue";src:url(${url('fonts/comicneue-400.woff2')}) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"Comic Neue";src:url(${url('fonts/comicneue-700.woff2')}) format("woff2");font-weight:700;font-display:swap}
.lumi-hearing{outline:4px solid #e5484d!important;outline-offset:3px!important;background:#fff6f6!important}`;
  (document.head || document.documentElement).appendChild(fontTag);
  // Many sites (KTU, banks, government portals) block outside fonts with their security policy, so the
  // @font-face above can fail there. Fonts added through the FontFace API from bytes are not blocked.
  const FONT_FILES = [['Lexend', 'fonts/lexend.woff2', { weight: '300 700' }], ['Atkinson Hyperlegible', 'fonts/atkinson-400.woff2', { weight: '400' }],
    ['Atkinson Hyperlegible', 'fonts/atkinson-700.woff2', { weight: '700' }], ['Comic Neue', 'fonts/comicneue-400.woff2', { weight: '400' }], ['Comic Neue', 'fonts/comicneue-700.woff2', { weight: '700' }]];
  for (const [family, file, desc] of FONT_FILES) {
    fetch(url(file)).then((r) => r.arrayBuffer()).then((buf) => new FontFace(family, buf, desc).load()).then((f) => document.fonts.add(f)).catch(() => {});
  }

  // ---------- page fonts: dyslexia-friendly text on the whole site ----------
  const pageTag = document.createElement('style');
  // Text on the whole site: font, size, letter and line spacing, and (optionally) Lumi's colours.
  // Icons, code, pictures and form controls are left alone so the site keeps working.
  const NOT_ICON = ':not(i):not(svg):not(svg *):not(code):not(pre):not(kbd):not(samp):not([class*="icon"]):not([class*="Icon"]):not([class*="fa-"]):not([class^="fa"]):not([class*="glyph"]):not([class*="material"]):not(.mi)';
  const TEXT_TAGS = 'p,li,dd,dt,blockquote,figcaption,td,th,label,div,span,a,font,b,strong,em,small,u,section,article,main,legend,caption,address';
  function textCss() {
    const fam = `"${S.font}",Verdana,sans-serif`;
    const all = TEXT_TAGS.split(',').map((x) => `body ${x}${NOT_ICON}`).join(',');
    return `body{font-size:${S.size}px!important}
${all}{font-family:${fam}!important;font-size:inherit!important;letter-spacing:${S.letter}em!important;word-spacing:.14em!important;line-height:${S.line}!important}
body :is(h1,h2,h3,h4,h5,h6)${NOT_ICON}{font-family:${fam}!important;letter-spacing:${S.letter}em!important;line-height:1.3!important}
body h1${NOT_ICON}{font-size:${Math.round(S.size * 1.7)}px!important}body h2${NOT_ICON}{font-size:${Math.round(S.size * 1.45)}px!important}
body h3${NOT_ICON}{font-size:${Math.round(S.size * 1.25)}px!important}body :is(h4,h5,h6)${NOT_ICON}{font-size:${Math.round(S.size * 1.1)}px!important}
body :is(input,textarea,select,button){font-family:${fam}!important;font-size:${Math.max(15, Math.round(S.size * 0.85))}px!important;letter-spacing:${S.letter}em!important}
p,li,dd,blockquote{max-width:70ch}`;
  }
  function colorCss() {
    const t = THEMES[S.theme] || THEMES[0];
    return `html,body{background:${t.bg}!important;color:${t.ink}!important}
body :is(${TEXT_TAGS},h1,h2,h3,h4,h5,h6,header,footer,nav,aside,table,tr,ul,ol,form,fieldset)${NOT_ICON}{background-color:transparent!important;color:${t.ink}!important;border-color:${t.ink}33!important}
body a${NOT_ICON},body a${NOT_ICON} *{color:${S.theme === 4 ? '#B9A8FF' : '#3B2FB8'}!important;text-decoration:underline!important}
body ::selection{background:${t.hl}!important}
body :is(input,textarea,select){background:#fff!important;color:#1f1b2e!important}`;
  }
  function applyPageMode() {
    if (!S.pageMode && !S.pageColors) return pageTag.remove();
    pageTag.textContent = [S.pageMode ? textCss() : '', S.pageColors ? colorCss() : ''].join('\n');
    (document.head || document.documentElement).appendChild(pageTag);
  }

  // ---------- stop moving things ----------
  const calmTag = document.createElement('style');
  calmTag.textContent = `*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}
.carousel-item:not(:first-child){display:none!important}.carousel-item:first-child{display:block!important;transform:none!important}
.swiper-wrapper,.slick-track{transform:none!important}`;
  let calmObserver = null;
  let calmQueued = false;
  function freezeGif(img) {
    if (img.dataset.lumiSrc || !/\.gif($|[?#])/i.test(img.currentSrc || img.src) || !img.complete || !img.naturalWidth) return;
    try {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      const still = c.toDataURL(); // throws for pictures from other sites; those are left alone
      img.dataset.lumiSrc = img.src;
      img.src = still;
    } catch {}
  }
  function freeze() {
    calmQueued = false;
    document.querySelectorAll('marquee').forEach((m) => { try { m.stop(); } catch {} });
    document.querySelectorAll('video,audio').forEach((v) => {
      if (v.autoplay || !v.paused) { v.autoplay = false; v.pause(); }
    });
    document.querySelectorAll('img').forEach(freezeGif);
  }
  function applyCalm() {
    if (S.calm) {
      (document.head || document.documentElement).appendChild(calmTag);
      freeze();
      if (!calmObserver) {
        calmObserver = new MutationObserver(() => {
          if (!calmQueued) { calmQueued = true; setTimeout(freeze, 300); }
        });
        calmObserver.observe(document.documentElement, { childList: true, subtree: true });
      }
    } else {
      calmTag.remove();
      calmObserver?.disconnect();
      calmObserver = null;
      document.querySelectorAll('img[data-lumi-src]').forEach((img) => { img.src = img.dataset.lumiSrc; delete img.dataset.lumiSrc; });
      document.querySelectorAll('marquee').forEach((m) => { try { m.start(); } catch {} });
    }
  }

  // ---------- shadow host ----------
  const host = document.createElement('div');
  host.id = 'lumi-root';
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483646;inset:0 0 auto auto;width:0;height:0';
  const root = host.attachShadow({ mode: 'closed' });
  document.documentElement.appendChild(host);

  const LOGO = chrome.runtime.getURL('icons/icon.svg');
  root.innerHTML = `
<style>
:host{all:initial}
*{box-sizing:border-box;min-width:0}
button{font:inherit;cursor:pointer}
button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #FFD66B;outline-offset:2px}
.fab{position:fixed;width:40px;height:40px;border-radius:50%;border:0;background:#7C5CFF;color:#FFD66B;font:700 20px/1 Lexend,sans-serif;box-shadow:0 3px 0 #4a32b8,0 6px 18px rgba(0,0,0,.2);display:none;place-items:center;z-index:3}
.fab:hover{transform:scale(1.06)}
.panel{position:fixed;top:12px;right:12px;bottom:12px;width:min(420px,calc(100vw - 24px));display:none;flex-direction:column;border-radius:20px;overflow:hidden;box-shadow:0 12px 40px rgba(20,10,60,.28),0 0 0 1px rgba(0,0,0,.06);font:15px/1.5 Lexend,system-ui,sans-serif;color:var(--ink);background:var(--bg);z-index:2}
.panel.open{display:flex}
.panel.wide{width:min(560px,calc(100vw - 24px))}
header{display:flex;align-items:center;gap:6px;padding:10px 10px 10px 12px;background:#7C5CFF;color:#fff}
.logo{font-weight:700;font-size:17px;display:flex;align-items:center;gap:8px;margin-right:auto;border:0;background:none;color:#fff;padding:4px}
.logo b{width:26px;height:26px;border-radius:50%;background:#fff;color:#7C5CFF;display:grid;place-items:center;font-size:14px}
.ib{width:36px;height:36px;border-radius:10px;border:0;background:rgba(255,255,255,.16);color:#fff;font-size:16px;display:grid;place-items:center}
.ib:hover{background:rgba(255,255,255,.28)}
.ib[aria-pressed=true]{background:#fff;color:#7C5CFF}
.body{flex:1;overflow:auto;padding:16px;color:var(--ink)}
.body.flush{padding:0;display:flex}
.body.flush iframe{flex:1;border:0;width:100%;height:100%;background:var(--bg)}
.levels{display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap}
.chip{border:1px solid rgba(128,128,128,.35);background:rgba(128,128,128,.1);color:inherit;border-radius:999px;padding:5px 12px;font-size:13px}
.chip[aria-pressed=true]{background:#7C5CFF;color:#fff;border-color:#7C5CFF}
h2{font-size:22px;line-height:1.2;margin:2px 0 12px;font-family:var(--font)}
h3{font-size:15px;margin:18px 0 8px}
.read{font-family:var(--font);font-size:var(--size);line-height:var(--line,1.85);letter-spacing:var(--letter);word-spacing:.14em}
.read p{margin:0 0 14px}
.w.on{background:var(--hl);border-radius:4px;box-shadow:0 0 0 2px var(--hl)}
.w.say{background:color-mix(in srgb,var(--hl) 45%,transparent)}
.langs .chip{font-size:14px}
.terms{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 4px}
.term{border:0;background:#EFE6FF;color:#4a32b8;border-radius:999px;padding:6px 12px;font-size:13px}
.meaning{font-size:14px;background:rgba(124,92,255,.12);border-radius:12px;padding:10px 12px;margin:6px 0 0;display:none}
.bar{display:flex;gap:8px;padding:10px 12px;background:var(--bg);border-top:1px solid rgba(128,128,128,.25);flex-wrap:wrap}
.btn{min-height:40px;padding:0 14px;border-radius:12px;border:1px solid rgba(124,92,255,.35);background:rgba(124,92,255,.1);color:inherit;font-size:14px;display:inline-flex;align-items:center;gap:6px}
.btn.main{background:#7C5CFF;color:#fff;border-color:#7C5CFF}
.btn:disabled{opacity:.45;cursor:default}
.ask{display:flex;gap:8px;padding:0 12px 12px;background:var(--bg)}
.ask input{flex:1;min-height:42px;border:1px solid rgba(128,128,128,.4);border-radius:12px;padding:0 12px;font:15px Lexend,sans-serif;color:#1f1b2e;background:#fff}
.qa{margin-top:14px;display:grid;gap:10px}
.q{font-weight:600;font-size:14px;opacity:.75}
.a{font-family:var(--font);font-size:calc(var(--size) - 2px);line-height:1.7;background:rgba(128,128,128,.14);border-radius:12px;padding:10px 12px}
.muted{opacity:.7;font-size:14px}
.err{background:#FFE9E4;color:#8a2a14;border-radius:12px;padding:12px 14px}
.load{display:flex;align-items:center;gap:10px}
.dot{width:10px;height:10px;border-radius:50%;background:#7C5CFF;animation:p 1s infinite alternate}
@keyframes p{to{opacity:.2;transform:scale(.6)}}
@media(prefers-reduced-motion:reduce){.dot{animation:none}}
.big{display:grid;gap:10px;margin:14px 0}
.bigbtn{display:grid;grid-template-columns:44px minmax(0,1fr);gap:12px;align-items:center;text-align:left;border:0;border-radius:16px;padding:12px 14px;background:rgba(124,92,255,.12);color:inherit}
.bigbtn:hover{background:rgba(124,92,255,.2)}
.bigbtn i{width:44px;height:44px;border-radius:12px;background:#7C5CFF;color:#fff;display:grid;place-items:center;font-style:normal;font-size:20px}
.bigbtn b{display:block;font-size:16px}
.bigbtn .why{display:block;font-size:13px;opacity:.75}
.toggle{display:flex;align-items:center;justify-content:space-between;gap:12px;background:rgba(128,128,128,.14);border-radius:12px;padding:10px 12px;margin-top:8px;font-size:14px}
.toggle input{width:20px;height:20px;accent-color:#7C5CFF}
.purpose{font-family:var(--font);font-size:calc(var(--size) + 1px);line-height:1.5;background:rgba(124,92,255,.12);border-radius:16px;padding:14px 16px;margin:0 0 6px}
.imp{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.imp li{background:rgba(128,128,128,.12);border-radius:12px;padding:10px 12px;font-family:var(--font);font-size:calc(var(--size) - 2px);line-height:1.5}
.date{display:inline-block;background:var(--hl);color:#2B2622;border-radius:8px;padding:0 8px;margin-bottom:4px;font:600 13px Lexend,sans-serif}
.set label{display:block;font-size:14px;margin:12px 0 4px}
.set input[type=range],.set input[type=checkbox]{accent-color:#7C5CFF}
.set input[type=range]{width:100%}
.set input[type=url],.set #manusKey{width:100%;min-height:40px;border:1px solid rgba(128,128,128,.4);border-radius:10px;padding:0 10px;font:14px Lexend,sans-serif}
.sw{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.sw button{height:40px;border-radius:10px;border:2px solid transparent;font-size:12px}
.sw button[aria-pressed=true]{border-color:#7C5CFF}
.saved{display:grid;gap:8px}
.item{display:flex;gap:8px;align-items:center;background:rgba(128,128,128,.14);border-radius:12px;padding:10px 12px}
.item button.open{flex:1;text-align:left;border:0;background:none;color:inherit;padding:0}
.item small{display:block;opacity:.65}
.item .del{border:0;background:none;color:inherit;opacity:.6;font-size:16px}
${LumiNum.CSS}
img.lg{width:28px;height:28px;border-radius:8px;display:block;flex:none;box-shadow:0 0 0 2px rgba(255,255,255,.85)}
.ctop .t{display:flex;align-items:center;gap:8px}
.pill img.lg{width:24px;height:24px;border-radius:7px}
.fab{background:none!important;padding:0;overflow:hidden;border-radius:11px!important;box-shadow:0 4px 14px rgba(20,40,120,.35)!important}
.fab img{width:100%;height:100%;display:block}
/* pictures */
.pics{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:10px}
.pic{position:relative;display:grid;grid-template-columns:64px minmax(0,1fr);grid-template-rows:auto auto;column-gap:12px;align-items:center;background:rgba(47,111,237,.08);border:2px solid rgba(47,111,237,.18);border-radius:18px;padding:12px 14px;cursor:pointer}
.pic:hover{background:rgba(47,111,237,.14)}
.pic-e{grid-row:span 2;font-size:48px;line-height:1;text-align:center}
.pic-l{font-family:var(--font);font-size:calc(var(--size) + 2px);font-weight:800;line-height:1.3}
.pic-d{font-family:var(--font);font-size:calc(var(--size) - 3px);line-height:1.5;opacity:.85}
.pic-n{position:absolute;top:-8px;left:-6px;width:26px;height:26px;border-radius:50%;background:#2F6FED;color:#fff;font-weight:800;font-size:13px;display:grid;place-items:center}
.pic-arrow{text-align:center;font-size:22px;opacity:.5;line-height:1}
/* remind me */
.from{margin:0 0 12px;padding:8px 12px;border-left:4px solid rgba(47,111,237,.5);background:rgba(128,128,128,.08);border-radius:8px;font-size:14px;opacity:.85}
.remcard{background:rgba(128,128,128,.12);border-radius:14px;padding:12px;margin:0 0 10px;display:grid;gap:8px}
.rk{display:flex;gap:8px;align-items:center}
.rk input[type=text]{flex:1;min-height:40px;border:1px solid rgba(128,128,128,.4);border-radius:10px;padding:0 10px;font:15px Lexend,sans-serif;color:#1f1b2e;background:#fff}
.rk input[type=checkbox]{width:20px;height:20px;accent-color:#2F6FED}
.rd{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.rd input{min-height:40px;border:1px solid rgba(128,128,128,.4);border-radius:10px;padding:0 10px;font:15px Lexend,sans-serif;color:#1f1b2e;background:#fff}
.tipbtn{margin-top:10px;width:100%;justify-content:center}
/* clean view */
.clean{position:fixed;inset:0;display:none;flex-direction:column;background:var(--bg);color:var(--ink);font:16px/1.6 Lexend,system-ui,sans-serif;z-index:1}
.clean.open{display:flex}
.ctop{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px max(16px,4vw);background:#7C5CFF;color:#fff}
.ctop .t{font-weight:700;font-size:17px;margin-right:auto}
.ctop .btn{background:rgba(255,255,255,.16);border-color:transparent;color:#fff}
.ctop .btn.main{background:#FFD66B;color:#1f1b2e}
.cbody{flex:1;overflow:auto;padding:22px max(16px,4vw) 80px}
.col{max-width:720px;margin:0 auto;font-family:var(--font);font-size:var(--size);letter-spacing:var(--letter);word-spacing:.12em;line-height:var(--line,1.8)}
.col h1,.col h2,.col h3{font-family:var(--font);line-height:1.25;margin:26px 0 10px}
.col h1{font-size:1.6em}.col h2{font-size:1.35em}.col h3{font-size:1.15em}
.col p{margin:0 0 14px}
.act{display:flex;gap:8px;align-items:stretch;margin:8px 0}
.act button.go{flex:1;text-align:left;min-height:48px;border-radius:14px;border:2px solid rgba(124,92,255,.35);background:rgba(124,92,255,.08);color:inherit;padding:8px 14px;font:inherit;font-size:.95em}
.act button.go:hover{background:rgba(124,92,255,.18)}
.act small{display:block;font:13px Lexend,sans-serif;opacity:.65}
.act button.nt{border-radius:14px;border:0;background:#7C5CFF;color:#fff;padding:0 14px;font:600 14px Lexend,sans-serif}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 16px}
.lchip{min-height:40px;border-radius:999px;border:1px solid rgba(124,92,255,.35);background:rgba(124,92,255,.08);color:inherit;padding:4px 14px;font:14px Lexend,sans-serif}
.lchip:hover{background:rgba(124,92,255,.18)}
details.menu{background:rgba(128,128,128,.1);border-radius:14px;padding:8px 14px;margin:6px 0 18px;font:15px Lexend,sans-serif}
details.menu summary{cursor:pointer;min-height:32px;display:flex;align-items:center;font-weight:600}
/* easy page bar + word meanings */
.pill{position:fixed;top:10px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:10px;max-width:calc(100vw - 24px);background:#7C5CFF;color:#fff;border-radius:999px;padding:6px 6px 6px 14px;font:14px/1.3 Lexend,system-ui,sans-serif;box-shadow:0 8px 24px rgba(40,20,120,.3);z-index:4}
.pill.open{display:flex}
.pill b{color:#FFD66B;font-size:16px}
.seg{display:flex;background:rgba(255,255,255,.18);border-radius:999px;padding:3px}
.seg button{border:0;background:none;color:#fff;border-radius:999px;padding:6px 14px;min-height:34px;font:600 14px Lexend,sans-serif}
.seg button[aria-pressed=true]{background:#fff;color:#5b3fe0}
.pmsg{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:36ch}
.px{width:34px;height:34px;border-radius:50%;border:0;background:rgba(255,255,255,.18);color:#fff;font-size:15px}
@media(max-width:560px){.pmsg{display:none}}
.tip{position:fixed;display:none;max-width:290px;background:#1f1b2e;color:#fff;border-radius:12px;padding:10px 12px;font:15px/1.45 Lexend,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3);z-index:5}
.tip.open{display:block}
.tip b{color:#FFD66B}
/* focus mode */
.focusbar{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);display:none;align-items:center;gap:8px;background:#1f2a44;color:#fff;border-radius:18px;padding:8px;font:15px/1.3 Lexend,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);z-index:6}
.focusbar.open{display:flex}
.focusbar .btn{color:#fff;border-color:rgba(255,255,255,.25);background:rgba(255,255,255,.1);min-width:44px;justify-content:center;font-size:16px}
.focusbar .btn.main{background:#2F6FED;border-color:#2F6FED;min-width:64px}
.focusbar .btn[aria-pressed=true]{background:#F28C28;border-color:#F28C28}
.fprog{display:flex;flex-direction:column;gap:4px;min-width:120px;padding:0 6px}
.fprog i{display:block;height:6px;border-radius:3px;background:rgba(255,255,255,.2);overflow:hidden}
.fprog b{display:block;height:100%;width:0;background:#F28C28;transition:width .3s}
.fagain{display:none!important}
.focusbar.done .fnext,.focusbar.done #focusSay{display:none!important}
.focusbar.done .fagain{display:inline-flex!important}
.ruler{position:fixed;left:0;right:0;height:52px;display:none;pointer-events:none;border-top:2px solid rgba(47,111,237,.7);border-bottom:2px solid rgba(47,111,237,.7);box-shadow:0 0 0 100vmax rgba(14,18,40,.28);z-index:5}
.ruler.open{display:block}
/* form buddy */
.fields{display:grid;gap:10px}
.field{background:rgba(128,128,128,.12);border-radius:14px;padding:12px}
.fl{display:flex;gap:8px;align-items:center;font-size:15px}
.fn{width:24px;height:24px;border-radius:50%;background:#2F6FED;color:#fff;display:grid;place-items:center;font-size:12px;font-weight:700;flex:none}
.fh{font-family:var(--font);font-size:calc(var(--size) - 3px);line-height:1.5;margin:6px 0 2px}
.fe{font-size:13px;opacity:.75}
.fb{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.ftip{position:fixed;display:none;width:min(340px,calc(100vw - 16px));background:#FFFDF7;color:#1f1b2e;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.28),0 0 0 2px #2F6FED;font:15px/1.4 Lexend,system-ui,sans-serif;z-index:6}
.ftip.open{display:block}
.btn.listening{background:#e5484d!important;color:#fff!important;animation:lumiPulse 1.2s ease-in-out infinite}
@keyframes lumiPulse{50%{box-shadow:0 0 0 6px rgba(229,72,77,.25)}}
.grab{cursor:grab;touch-action:none;user-select:none}
.grab:active{cursor:grabbing}
.grip{font-size:15px;opacity:.75;letter-spacing:-2px;padding:0 2px 0 0;line-height:1}
.fgrip{display:flex;align-items:center;justify-content:center;gap:6px;padding:5px 10px;border-radius:16px 16px 0 0;background:#2F6FED;color:#fff;font-size:12px;font-weight:600}
.dragging{transition:none!important;opacity:.96}
.ftip .field{background:none}
/* reminder alert (also for people who can't hear it) */
.flash{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(14,18,40,.55);z-index:7;font:18px/1.4 Lexend,system-ui,sans-serif}
.flash.open{display:flex;animation:fl 1s ease-in-out 3}
.fcard{background:#fff;color:#1f1b2e;border-radius:24px;padding:26px 28px;max-width:min(460px,90vw);text-align:center;box-shadow:0 0 0 8px #F28C28;display:grid;gap:14px;justify-items:center}
.fbell{font-size:54px}
#flashText{font-size:22px;font-weight:700}
@keyframes fl{0%,100%{background:rgba(14,18,40,.55)}50%{background:rgba(242,140,40,.75)}}
@media(prefers-reduced-motion:reduce){.flash.open{animation:none}}
/* toast */
.toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);display:none;align-items:center;gap:10px;flex-wrap:wrap;max-width:calc(100vw - 24px);background:#1f1b2e;color:#fff;border-radius:16px;padding:10px 10px 10px 16px;font:15px/1.4 Lexend,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.3);z-index:4}
.toast.open{display:flex}
.toast .btn{color:#fff;border-color:rgba(255,255,255,.3);background:rgba(255,255,255,.1)}
.toast .btn.main{background:#FFD66B;color:#1f1b2e;border-color:#FFD66B}
</style>
<button class="fab" id="fab" title="Simplify with Lumi" aria-label="Simplify with Lumi"><img src="${LOGO}" alt=""></button>
<section class="clean" id="clean" aria-label="Lumi clean view">
  <div class="ctop">
    <span class="t"><img class="lg" src="${LOGO}" alt="">Clean view</span>
    <button class="btn main" id="cExplain">What's on this page?</button>
    <button class="btn" id="cListen">▶ Listen</button>
    <button class="btn" id="cClose">✕ Normal page</button>
  </div>
  <div class="cbody"><div class="col" id="cCol"></div></div>
</section>
<section class="panel" id="panel" role="dialog" aria-label="Lumi">
  <header class="grab" id="panelHead" title="Drag to move Lumi">
    <span class="grip" aria-hidden="true">⠿</span>
    <button class="logo" id="homeBtn" title="Lumi home"><img class="lg" src="${LOGO}" alt="">Lumi</button>
    <button class="ib" id="explainBtn" title="What's on this page?" aria-label="What's on this page?">?</button>
    <button class="ib" id="cleanBtn" title="Clean view" aria-label="Clean view">▤</button>
    <button class="ib" id="savedBtn" title="Saved readings" aria-label="Saved readings">♡</button>
    <button class="ib" id="setBtn" title="Settings" aria-label="Settings">⚙</button>
    <button class="ib" id="closeBtn" title="Close" aria-label="Close">✕</button>
  </header>
  <div class="body" id="body"></div>
  <div id="foot"></div>
</section>
<div class="toast" id="toast" role="status"></div>
<div class="pill" id="pill" role="toolbar" aria-label="Lumi easy page">
  <img class="lg" src="${LOGO}" alt="Lumi">
  <div class="seg"><button id="pillEasy" aria-pressed="true">Easy</button><button id="pillOrig" aria-pressed="false">Original</button></div>
  <span id="pillMsg" class="pmsg" role="status"></span>
  <button id="pillOff" class="px" title="Turn off" aria-label="Turn off easy page">✕</button>
</div>
<div class="tip" id="tip" role="tooltip"></div>
<div class="ftip" id="formTip" role="tooltip"></div>
<div class="ruler" id="ruler" aria-hidden="true"></div>
<div class="focusbar" id="focusBar" role="toolbar" aria-label="Lumi focus mode">
  <button class="btn" id="focusBack">◀</button>
  <div class="fprog"><span id="focusMsg" role="status"></span><i><b id="focusFill"></b></i></div>
  <button class="btn" id="focusSay">🔊</button>
  <button class="btn" id="focusRuler" aria-pressed="false" title="Reading ruler">📏</button>
  <button class="btn main fnext" id="focusNext">▶</button>
  <button class="btn main fagain" id="focusAgain">↺</button>
  <button class="px" id="focusOff" aria-label="Turn off focus mode">✕</button>
</div>
<div class="flash" id="flash" role="alertdialog" aria-live="assertive"><div class="fcard"><div class="fbell">⏰</div><div id="flashText"></div><button class="btn main" id="flashOk">OK</button></div></div>`;

  const $ = (id) => root.getElementById(id);
  const panel = $('panel'), body = $('body'), foot = $('foot'), fab = $('fab'), clean = $('clean'), toast = $('toast'), pill = $('pill');
  const el = (tag, props = {}, kids = []) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'class') n.className = v;
      else n.setAttribute(k, v);
    }
    for (const c of [].concat(kids)) if (c != null && c !== false) n.append(c);
    return n;
  };

  // ---------- move Lumi's boxes by dragging, so they never cover what you are reading ----------
  function makeDraggable(box, handle, key, keepHeight) {
    handle.classList.add('grab');
    let sx = 0, sy = 0, ox = 0, oy = 0, down = false, moved = false, fullH = 0;
    const place = (l, t) => {
      const w = box.offsetWidth;
      box.style.left = `${Math.round(Math.max(8 - w + 120, Math.min(innerWidth - 120, l)))}px`;
      const top = Math.round(Math.max(4, Math.min(innerHeight - 56, t)));
      box.style.top = `${top}px`;
      if (keepHeight) box.style.height = `${Math.max(180, Math.min(fullH, innerHeight - top - 8))}px`; // shrink to stay on screen
    };
    const free = () => {
      const r = box.getBoundingClientRect();
      if (keepHeight) { fullH = Math.max(fullH, innerHeight - 24); box.style.height = `${r.height}px`; }
      Object.assign(box.style, { right: 'auto', bottom: 'auto', transform: 'none' });
      return r;
    };
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const r = box.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; down = true; moved = false;
    });
    addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved) {
        if (Math.hypot(dx, dy) < 6) return;
        moved = true; free(); box.classList.add('dragging');
        try { handle.setPointerCapture(e.pointerId); } catch {}
      }
      e.preventDefault();
      place(ox + dx, oy + dy);
    }, true);
    const end = () => {
      if (!down) return;
      down = false; box.classList.remove('dragging');
      if (!moved) return;
      box.dataset.moved = '1';
      if (key) chrome.storage.local.set({ [key]: { l: parseInt(box.style.left), t: parseInt(box.style.top), h: keepHeight ? parseInt(box.style.height) : 0 } });
      setTimeout(() => { moved = false; }, 0);
    };
    addEventListener('pointerup', end, true);
    addEventListener('pointercancel', end, true);
    handle.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);
    handle.addEventListener('dblclick', (e) => { // double-click the grip to put it back where it started
      if (e.target.closest('button') && e.target !== handle) return;
      ['left', 'top', 'right', 'bottom', 'height', 'transform'].forEach((k) => box.style.removeProperty(k));
      delete box.dataset.moved;
      if (key) chrome.storage.local.remove(key);
    });
    if (key) chrome.storage.local.get(key, (r) => {
      const p = r?.[key];
      if (!p) return;
      Object.assign(box.style, { right: 'auto', bottom: 'auto', transform: 'none' });
      const top = Math.max(4, Math.min(innerHeight - 56, p.t));
      if (keepHeight && p.h) box.style.height = `${Math.min(p.h, innerHeight - top - 8)}px`;
      box.style.top = `${top}px`;
      box.style.left = `${Math.max(8 - 300, Math.min(innerWidth - 120, p.l))}px`;
      box.dataset.moved = '1';
    });
  }
  makeDraggable(panel, $('panelHead'), 'lumiPanelPos', true);
  makeDraggable(pill, pill, 'lumiPillPos');
  makeDraggable($('focusBar'), $('focusBar'), 'lumiFocusPos');
  const formGrip = el('div', { class: 'fgrip', title: 'Drag to move' }, [el('span', { class: 'grip', text: '⠿' }), el('span', { text: 'Drag to move' })]);
  makeDraggable($('formTip'), formGrip);

  function applyLook() {
    const t = THEMES[S.theme] || THEMES[0];
    for (const box of [panel, clean]) {
      box.style.setProperty('--bg', t.bg);
      box.style.setProperty('--ink', t.ink);
      box.style.setProperty('--hl', t.hl);
      box.style.setProperty('--font', `"${S.font}",Lexend,Verdana,sans-serif`);
      box.style.setProperty('--size', `${S.size}px`);
      box.style.setProperty('--letter', `${S.letter}em`);
      box.style.setProperty('--line', String(S.line));
    }
    applyPageMode();
    applyCalm();
    if (easy.on) easyTag.textContent = easyCss();
  }

  const api = (path, payload) =>
    new Promise((resolve, reject) =>
      chrome.runtime.sendMessage({ type: 'api', path, ...payload }, (r) => {
        if (chrome.runtime.lastError) return reject(new Error('Lumi was updated. Reload this page and try again.'));
        r?.ok ? resolve(r.data) : reject(new Error(r?.error || 'Something went wrong.'));
      }),
    );

  // ---------- read aloud (speech.js; works for the panel, clean view and easy page) ----------
  const synth = window.speechSynthesis;
  let words = []; // [{el, para, start, end}] for the panel
  let cleanWords = [];
  const t = (k, v) => LumiT(S.lang, k, v);
  const speech = LumiSpeech.create({
    rate: () => S.rate,
    labels: () => ({ listen: `▶ ${t('Listen')}`, stop: `■ ${t('Stop')}` }),
    fetchAudio: (text, lang) => api('/speak', { body: { text, lang } }),
    player: {
      play: (text, lang, rate) =>
        new Promise((resolve, reject) =>
          chrome.runtime.sendMessage({ type: 'voice-play', text, lang, rate }, (r) => {
            if (chrome.runtime.lastError) return reject(new Error('Lumi was updated. Reload this page and try again.'));
            r?.ok ? resolve(r.data) : reject(new Error(r?.error || 'Could not read this aloud.'));
          }),
        ),
      stop: () => chrome.runtime.sendMessage({ type: 'voice-stop' }).catch?.(() => {}),
      prefetch: (text, lang) => chrome.runtime.sendMessage({ type: 'voice-prefetch', text, lang }).catch?.(() => {}),
    },
    onLoading: (on) => (on ? showToast([el('span', { text: t('Getting the voice ready…') })]) : hideToast()),
    onError: (m) => showToast([el('span', { text: m }), el('button', { class: 'btn', text: '✕', 'aria-label': 'Close', onclick: () => hideToast() })]),
  });
  const stopSpeaking = () => speech.stop();
  const speak = (list, button) => speech.speak(list, button);

  /** Text broken into word spans so Listen can highlight it. */
  function readable(text, list, tag = 'p') {
    const frag = document.createDocumentFragment();
    for (const ptext of `${text}`.split(/\n{2,}|\n/).map((s) => s.trim()).filter(Boolean)) {
      const para = { text: ptext };
      const p = el(tag);
      const re = /\S+/g;
      let m, last = 0;
      while ((m = re.exec(ptext))) {
        if (m.index > last) p.append(ptext.slice(last, m.index));
        const span = el('span', { class: 'w', text: m[0] });
        list.push({ el: span, para, start: m.index, end: m.index + m[0].length });
        p.append(span);
        last = m.index + m[0].length;
      }
      frag.append(p);
    }
    return frag;
  }

  // ---------- reading the page ----------
  const SKIP = 'script,style,noscript,template,svg,#lumi-root,[aria-hidden="true"],[hidden]';
  const NAV = 'nav,header,footer,[role=navigation],[role=banner],[role=contentinfo],.navbar,.menu';
  const shown = (n) => (n.checkVisibility ? n.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : n.offsetParent !== null);
  const clip = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  const tidy = (t) => `${t || ''}`.replace(/\s+/g, ' ').trim();

  function isAction(n) {
    if (n.matches('a[href]')) {
      const h = n.getAttribute('href') || '';
      if (/^(#|javascript:)/i.test(h) && (n.hasAttribute('aria-expanded') || h === '#')) return n.matches('[role=button]:not([aria-expanded])');
      return true;
    }
    return n.matches('button,[role=button],[role=link]') && !n.hasAttribute('aria-expanded');
  }

  /**
   * The page as a simple list of blocks in reading order:
   * {kind:'h', level, text} | {kind:'p', text} | {kind:'a', text, el, href, pdf, ext}
   */
  function readPage(scope = document.body) {
    const out = [];
    const seen = new Set();
    const textOwners = new WeakSet();
    const nodes = scope.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,dt,dd,td,th,blockquote,figcaption,label,summary,marquee,a[href],button,[role=button],[role=link]');
    for (const n of nodes) {
      if (out.length > 600) break;
      if (n.closest(SKIP) || !shown(n)) continue;
      if (isAction(n)) {
        const text = tidy(n.innerText || n.getAttribute('aria-label') || n.title);
        if (!text || text.length > 160 || /^(slide \d+|previous|next|prev|‹|›|«|»|×)$/i.test(text)) continue;
        const href = n.href || '';
        const key = `a|${text}|${href}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ kind: 'a', text, el: n, href, nav: !!n.closest(NAV), pdf: isPdfUrl(href) || /\.pdf$/i.test(n.getAttribute('download') || ''),
          ext: href && !href.startsWith(location.origin) && /^https?:/.test(href) ? new URL(href).hostname : '' });
        continue;
      }
      // links and buttons that only open a dropdown menu
      if (n.matches('a[href],button,[role=button],[role=link]')) continue;
      // text inside a link or button is already covered by it
      if (n.parentElement?.closest('a[href],button,[role=button],[role=link]')) continue;
      // text blocks: skip ones inside a block we already took
      let p = n.parentElement, inside = false;
      for (let d = 0; p && d < 10; d++, p = p.parentElement) if (textOwners.has(p)) { inside = true; break; }
      if (inside) continue;
      // text that is only a link (menus, link lists) is covered by the link itself
      const own = [...n.querySelectorAll('a[href],button')].reduce((t, a) => t.replace(tidy(a.innerText), ''), tidy(n.innerText));
      if (tidy(own).length < 3) continue;
      const text = tidy(n.innerText);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      textOwners.add(n);
      const h = /^H([1-6])$/.exec(n.tagName);
      out.push(h ? { kind: 'h', level: +h[1], text } : { kind: 'p', text: clip(text, 1500) });
    }
    return out;
  }
  const mainScope = () => document.querySelector('article') || document.querySelector('main,[role=main]') || document.body;

  function doAction(a) {
    if (a.pdf && a.href && !a.href.startsWith('blob:')) return openNotice({ src: a.href });
    if (a.el?.isConnected) {
      if (a.el.matches('a[href]') && a.href && !/^javascript:/i.test(a.href)) {
        closeClean();
        if (a.el.target === '_blank') window.open(a.href, '_blank', 'noopener');
        else location.assign(a.href);
      } else a.el.click(); // e.g. a "Download attachment" button: Lumi offers to simplify what it downloads
    } else if (a.href) location.assign(a.href);
  }

  // ---------- clean view ----------
  function openClean() {
    close();
    stopSpeaking();
    cleanWords = [];
    const col = $('cCol');
    col.replaceChildren();
    const all = readPage(document.body);
    const menu = all.filter((b) => b.kind === 'a' && b.nav);
    const blocks = all.filter((b) => !(b.kind === 'a' && b.nav));
    const chip = (b) => el('button', { class: 'lchip', onclick: () => doAction(b), text: b.text });
    col.append(el('h1', {}, [readable(document.title || location.hostname, cleanWords, 'span')]));
    if (menu.length) col.append(el('details', { class: 'menu' }, [el('summary', { text: `Site menu (${menu.length} links)` }), el('div', { class: 'chips' }, menu.map(chip))]));
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.kind === 'h') col.append(el(b.level <= 2 ? 'h2' : 'h3', {}, [readable(b.text, cleanWords, 'span')]));
      else if (b.kind === 'p') col.append(readable(b.text, cleanWords));
      else {
        // a long run of plain links (a link list) reads better as small chips
        let j = i;
        while (j < blocks.length && blocks[j].kind === 'a' && !blocks[j].pdf) j++;
        if (j - i >= 5) {
          col.append(el('div', { class: 'chips' }, blocks.slice(i, j).map(chip)));
          i = j - 1;
          continue;
        }
        col.append(el('div', { class: 'act' }, [
          el('button', { class: 'go', onclick: () => doAction(b) }, [b.text, b.ext ? el('small', { text: `Opens ${b.ext}` }) : b.pdf ? el('small', { text: 'PDF file' }) : null]),
          b.pdf ? el('button', { class: 'nt', text: 'Make it easy', onclick: () => doAction(b) }) : null,
        ]));
      }
    }
    if (!blocks.length) col.append(el('p', { text: 'Lumi could not find text on this page yet. Wait for it to load, then try again.' }));
    clean.classList.add('open');
    clean.querySelector('.cbody').scrollTop = 0;
    $('cleanBtn').setAttribute('aria-pressed', 'true');
  }
  function closeClean() {
    stopSpeaking();
    clean.classList.remove('open');
    $('cleanBtn').setAttribute('aria-pressed', 'false');
  }
  $('cClose').onclick = closeClean;
  $('cListen').onclick = (e) => speak(cleanWords, e.currentTarget);
  $('cExplain').onclick = () => explain();
  clean.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeClean(); });

  // ---------- panel state ----------
  let view = 'home'; // home | reader | explain | notice | saved | settings
  let current = null; // reader: {id, original, result, qa, loading, error}
  let explained = null; // {loading, error, data, links}
  let showOriginal = false;

  function levelChips(onPick) {
    return el('div', { class: 'levels', role: 'group', 'aria-label': 'How simple' },
      LEVELS.map((l) => el('button', { class: 'chip', 'aria-pressed': String(S.level === l), text: l, onclick: () => onPick(l) })));
  }
  /** Language buttons. Changing it redoes whatever Lumi is showing, in the new language. */
  function langChips() {
    return el('div', { class: 'levels langs', role: 'group', 'aria-label': 'Language' },
      LANGS.map(([code, name]) => el('button', { class: 'chip', lang: code, 'aria-pressed': String(S.lang === code), text: name, onclick: () => setLang(code) })));
  }
  function setLang(code) {
    if (S.lang === code) return;
    S.lang = code;
    globalThis.__lumiLang = code;
    save();
    if (easy.on) { easyOff(); easyOn(); }
    if (view === 'reader' && current?.original) simplifyCurrent();
    else if (view === 'explain') explain();
    else render();
  }
  const loading = (text) => el('div', { class: 'load' }, [el('span', { class: 'dot' }), el('span', { text })]);

  function render() {
    // Moving the notice frame would reload it and lose the notice: leave it where it is.
    if (view === 'notice' && noticeFrame && noticeFrame.parentNode === body) return;
    stopSpeaking();
    words = [];
    body.replaceChildren();
    foot.replaceChildren();
    body.classList.toggle('flush', view === 'notice');
    panel.classList.toggle('wide', view === 'notice');
    $('setBtn').setAttribute('aria-pressed', String(view === 'settings'));
    $('savedBtn').setAttribute('aria-pressed', String(view === 'saved'));
    $('explainBtn').setAttribute('aria-pressed', String(view === 'explain'));
    if (view === 'settings') return renderSettings();
    if (view === 'saved') return renderSaved();
    if (view === 'form') return renderForm();
    if (view === 'reminders') return renderReminders();
    if (view === 'pictures') return renderPictures();
    if (view === 'remind') return renderRemind();
    if (view === 'explain') return renderExplain();
    if (view === 'notice') return body.append(noticeFrame);
    if (view === 'reader' && current) return renderReader();
    renderHome();
  }

  function renderHome() {
    const calm = el('input', { type: 'checkbox', id: 'calmHome' });
    calm.checked = S.calm;
    calm.addEventListener('change', () => { S.calm = calm.checked; save(); applyCalm(); });
    body.append(
      el('div', { class: 'muted', text: 'Language / ഭാഷ' }),
      langChips(),
      el('h2', { text: 'What do you need?' }),
      el('div', { class: 'big' }, [
        el('button', { class: 'bigbtn', onclick: () => explain() }, [el('i', { text: '?' }), el('div', {}, [el('b', { text: "What's on this page?" }), el('span', { class: 'why', text: 'What this page is for and what you can do here' })])]),
        el('button', { class: 'bigbtn', onclick: () => openClean() }, [el('i', { text: '▤' }), el('div', {}, [el('b', { text: 'Clean view' }), el('span', { class: 'why', text: 'Only the words and links, in one calm column' })])]),
        el('button', { class: 'bigbtn', onclick: () => easyOn() }, [el('i', { text: '✦' }), el('div', {}, [el('b', { text: 'Make this page easy to read' }), el('span', { class: 'why', text: 'Easy words right on the page. Tap to hear.' })])]),
        el('button', { class: 'bigbtn', onclick: () => chrome.runtime.sendMessage({ type: 'open-notice-tab' }) }, [el('i', { text: '▣' }), el('div', {}, [el('b', { text: 'Make a notice easy' }), el('span', { class: 'why', text: 'Choose a PDF you downloaded' })])]),
        el('button', { class: 'bigbtn', onclick: () => showPictures(window.getSelection()?.toString()) }, [el('i', { text: '🖼' }), el('div', {}, [el('b', { text: 'Show as pictures' }), el('span', { class: 'why', text: 'Hard text as a few pictures with short words' })])]),
        el('button', { class: 'bigbtn', onclick: () => focusOn() }, [el('i', { text: '◉' }), el('div', {}, [el('b', { text: 'Focus: one part at a time' }), el('span', { class: 'why', text: 'Everything else goes dark. Use ◀ ▶ or the arrow keys.' })])]),
        el('button', { class: 'bigbtn', onclick: () => formOn() }, [el('i', { text: '✎' }), el('div', {}, [el('b', { text: 'Help me fill this form' }), el('span', { class: 'why', text: 'Each box explained. Say your answer instead of typing.' })])]),
        el('button', { class: 'bigbtn', onclick: async () => { await loadReminders(); view = 'reminders'; render(); } }, [el('i', { text: '⏰' }), el('div', {}, [el('b', { text: 'My reminders' }), el('span', { class: 'why', text: 'Deadlines Lumi will remind you about' })])]),
      ]),
      el('label', { class: 'toggle', for: 'calmHome' }, [el('span', { text: 'Stop moving things (scrolling news, slideshows, GIFs)' }), calm]),
      (() => { const r = el('input', { type: 'checkbox', id: 'rulerHome' }); r.checked = focus.ruler; r.addEventListener('change', () => setRuler(r.checked)); return el('label', { class: 'toggle', for: 'rulerHome' }, [el('span', { text: 'Reading ruler (follows your mouse)' }), r]); })(),
      el('p', { class: 'muted', text: 'Tip: select any text and tap the Lumi button, or press Alt+L.' }),
    );
  }

  function renderReader() {
    body.append(langChips(), levelChips((l) => { S.level = l; save(); simplifyCurrent(); }));
    if (current.loading) return body.append(loading(current.loading));
    if (current.error) {
      body.append(el('div', { class: 'err', text: current.error }));
      foot.append(el('div', { class: 'bar' }, [el('button', { class: 'btn main', text: 'Try again', onclick: () => (current.mode === 'image' && !current.original ? readImage(current.src) : simplifyCurrent()) })]));
      return;
    }
    const r = current.result;
    body.append(el('h2', { text: showOriginal ? 'Original text' : r.title }));
    body.append(el('div', { class: 'read' }, [readable(showOriginal ? current.original : r.simplified, words)]));
    if (!showOriginal && r.keyTerms?.length) {
      const meaning = el('div', { class: 'meaning' });
      body.append(
        el('div', { class: 'muted', text: 'Hard words' }),
        el('div', { class: 'terms' }, r.keyTerms.map((k) =>
          el('button', { class: 'term', text: k.term, onclick: () => { meaning.textContent = `${k.term}: ${k.meaning}`; meaning.style.display = 'block'; } }))),
        meaning,
      );
    }
    const qa = el('div', { class: 'qa' });
    for (const x of current.qa) qa.append(el('div', { class: 'q', text: `You asked: ${x.q}` }), el('div', { class: 'a', text: x.a }));
    body.append(qa);

    const isSaved = savedList.some((s) => s.id === current.id);
    foot.append(el('div', { class: 'bar' }, [
      el('button', { class: 'btn main', text: `▶ ${t('Listen')}`, onclick: (e) => speak(words, e.currentTarget) }),
      el('button', { class: 'btn', text: showOriginal ? 'Simple' : 'Original', onclick: () => { showOriginal = !showOriginal; render(); } }),
      el('button', { class: 'btn', text: isSaved ? '♥ Saved' : '♡ Save', onclick: saveCurrent }),
      el('button', { class: 'btn', text: '🖼 Pictures', onclick: () => showPictures(current.original) }),
      el('button', { class: 'btn', text: '⏰ Remind me', onclick: () => remindFrom(current.original) }),
      el('button', { class: 'btn', text: 'Copy', onclick: (e) => navigator.clipboard.writeText(r.simplified).then(() => (e.target.textContent = 'Copied')).catch(() => {}) }),
    ]));
    const input = el('input', { id: 'askInput', type: 'text', placeholder: 'Ask a question about this…', 'aria-label': 'Ask a question' });
    const go = el('button', { class: 'btn main', text: 'Ask' });
    const askIt = async () => {
      const q = input.value.trim();
      if (!q) return;
      go.disabled = true;
      go.textContent = '…';
      try {
        current.qa.push({ q, a: (await api('/ask', { body: { context: current.original, question: q, level: S.level, lang: S.lang } })).answer });
      } catch (e) {
        current.qa.push({ q, a: e.message });
      }
      render();
      root.getElementById('askInput')?.focus();
    };
    go.onclick = askIt;
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') askIt(); });
    foot.append(el('div', { class: 'ask' }, [input, go]));
  }

  // ---------- what's on this page? ----------
  async function explain() {
    closeClean();
    view = 'explain';
    open();
    const blocks = readPage(document.body);
    const links = blocks.filter((b) => b.kind === 'a').slice(0, 180);
    const mainBlocks = readPage(mainScope()).filter((b) => b.kind !== 'a');
    const text = mainBlocks.map((b) => b.text).join('\n').slice(0, 7000);
    explained = { loading: true, links };
    render();
    try {
      explained.data = await api('/explain-page', { body: {
        title: document.title, url: location.href, text, level: S.level, lang: S.lang,
        links: links.map((l, i) => ({ i, text: l.text, pdf: l.pdf })),
      } });
    } catch (e) {
      explained.error = e.message;
    }
    explained.loading = false;
    if (view === 'explain') render();
  }

  function renderExplain() {
    if (!explained || explained.loading) return body.append(el('h2', { text: t("What's on this page?") }), loading('Looking at this page for you…'));
    if (explained.error) {
      body.append(el('h2', { text: t("What's on this page?") }), el('div', { class: 'err', text: explained.error }));
      foot.append(el('div', { class: 'bar' }, [el('button', { class: 'btn main', text: 'Try again', onclick: () => explain() })]));
      return;
    }
    const d = explained.data;
    body.append(el('h2', { text: t("What's on this page?") }), el('div', { class: 'purpose' }, [readable(d.purpose, words, 'span')]));
    if (d.actions.length) {
      body.append(el('h3', { text: t('You can') }), el('div', { class: 'big' }, d.actions.map((a, i) => {
        const link = explained.links[a.link];
        return el('button', { class: 'bigbtn', onclick: () => link && doAction(link) }, [
          el('i', { text: String(i + 1) }),
          el('div', {}, [el('b', {}, [readable(a.label, words, 'span')]), el('span', { class: 'why' }, [readable(a.why, words, 'span')])]),
        ]);
      })));
    }
    if (d.important.length) {
      body.append(el('h3', { text: t('New and important') }), el('ul', { class: 'imp' }, d.important.map((x) =>
        el('li', {}, [x.date ? el('div', {}, [el('span', { class: 'date', text: x.date })]) : null, readable(x.text, words, 'span')]))));
    }
    foot.append(el('div', { class: 'bar' }, [
      el('button', { class: 'btn main', text: `▶ ${t('Listen')}`, onclick: (e) => speak(words, e.currentTarget) }),
      el('button', { class: 'btn', text: 'Clean view', onclick: () => { close(); openClean(); } }),
      el('button', { class: 'btn', text: 'Make page easy', onclick: () => easyOn() }),
    ]));
  }

  // ---------- notices (PDF) ----------
  const extOrigin = new URL(url('notice.html')).origin;
  let noticeFrame = null;
  let noticeNonce = '';
  let noticeJob = null;
  function openNotice(job) {
    closeClean();
    noticeNonce = crypto.randomUUID();
    noticeJob = job;
    noticeFrame = el('iframe', { src: url(`notice.html?embed=1&nonce=${noticeNonce}`), title: 'Lumi notice reader' });
    view = 'notice';
    open();
    render();
  }
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.origin !== extOrigin || d?.type !== 'lumi-notice-ready' || d.nonce !== noticeNonce || !noticeJob) return;
    const job = noticeJob;
    noticeJob = null;
    const msg = { type: 'lumi-notice', nonce: noticeNonce, src: job.src || '', name: job.name || '', mime: job.mime || '' };
    if (job.bytes) msg.bytes = job.bytes;
    noticeFrame?.contentWindow?.postMessage(msg, extOrigin, job.bytes ? [job.bytes] : []);
  });

  // Many sites (KTU among them) build the PDF in the page and download it. Catch that file and offer to simplify it.
  let toastTimer = 0;
  function showToast(kids) {
    toast.replaceChildren(...kids);
    toast.classList.add('open');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('open'), 25000);
  }
  const hideToast = () => toast.classList.remove('open');
  document.addEventListener('click', (e) => {
    const a = e.target?.closest?.('a[href]');
    if (!a || host.contains(a)) return;
    const href = a.href;
    const name = a.getAttribute('download') || '';
    const blob = href.startsWith('blob:');
    const pdf = isPdfUrl(href) || /\.pdf$/i.test(name);
    if (!(blob && (pdf || a.hasAttribute('download'))) && !(pdf && (a.hasAttribute('download') || a.target === '_blank'))) return;
    // Read it now: the page may throw the file away straight after the download starts.
    const file = blob ? fetch(href).then((r) => (r.ok ? r.blob() : null)).catch(() => null) : null;
    showToast([
      el('img', { class: 'lg', src: LOGO, alt: '' }), el('span', { text: 'Lumi can make this notice easy to read.' }),
      el('button', { class: 'btn main', text: 'Make it easy', onclick: async () => {
        hideToast();
        if (!blob) return openNotice({ src: href, name });
        const b = await file;
        if (!b) return showToast([el('span', { text: 'Lumi could not open this file. Choose it from your Downloads instead.' }),
          el('button', { class: 'btn main', text: 'Choose file', onclick: () => { hideToast(); chrome.runtime.sendMessage({ type: 'open-notice-tab' }); } })]);
        openNotice({ bytes: await b.arrayBuffer(), mime: b.type, name });
      } }),
      el('button', { class: 'btn', text: '✕', 'aria-label': 'Close', onclick: hideToast }),
    ]);
  }, true);

  // ---------- easy page: the easy version sits in the page, in place of the hard text ----------
  // Lumi never removes the site's own text (sites built with React break if you do). It adds the easy
  // version inside each paragraph and hides the original with CSS, so Easy/Original is an instant switch.
  const easyTag = document.createElement('style');
  const EASY_SEL = 'p,li,dd,blockquote,td,figcaption';
  const easy = { on: false, mode: 'easy', items: new Map(), queue: [], busy: 0, done: 0, failed: 0, terms: new Map(), io: null, mo: null, seq: 0, error: '' };
  function easyCss() {
    return `[data-lumi-easy]{position:relative}
[data-lumi-easy=on]{font-size:0!important}
[data-lumi-easy=on]::marker{font-size:var(--lumi-fs)}
[data-lumi-easy=on]>:not([data-lumi-text]){display:none!important}
[data-lumi-easy=off]>[data-lumi-text]{display:none!important}
[data-lumi-text]{display:block;box-sizing:border-box;font-family:"${S.font}",Verdana,sans-serif!important;letter-spacing:${S.letter}em!important;word-spacing:.12em!important;line-height:${S.line}!important;font-size:${S.size}px!important;cursor:pointer;border-radius:6px;box-shadow:-4px 0 0 rgba(124,92,255,.55);padding:2px 4px 2px 10px;margin:2px 0}
[data-lumi-text]:hover{background:rgba(124,92,255,.07)}
[data-lumi-wait]{opacity:.45!important}
.lumi-w.on{background:#FFD66B!important;color:#1f1b2e!important;border-radius:3px}
.lumi-w.say{background:rgba(255,214,107,.45)!important}
.lumi-term{text-decoration:underline dotted #7C5CFF 2px!important;text-underline-offset:3px;cursor:help}
.lumi-num{text-decoration:underline 2px dotted #F28C28!important;text-underline-offset:3px;cursor:pointer}
.lumi-links{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:4px;font-size:.85em}`;
  }

  function easyTargets(scope) {
    const out = [];
    for (const n of scope.querySelectorAll(EASY_SEL)) {
      if (n.hasAttribute('data-lumi-id') || n.closest(SKIP) || n.closest('form,nav,footer,[role=navigation],[contenteditable]')) continue;
      if (n.querySelector(EASY_SEL) || n.querySelector('img,svg,video,canvas,iframe,input,select,textarea,button')) continue;
      if (!shown(n)) continue;
      const text = tidy(n.innerText);
      if (text.length < 40 || text.split(' ').length < 8 || text.length > 2500) continue;
      out.push(n);
    }
    return out;
  }

  function easyScan() {
    if (!easy.on) return;
    for (const n of easyTargets(document.body)) {
      const id = `b${++easy.seq}`;
      n.setAttribute('data-lumi-id', id);
      easy.items.set(id, { id, el: n, state: 'new', words: [] });
      easy.io.observe(n);
    }
    easyStatus();
  }

  function easyPump() {
    while (easy.on && easy.busy < 2 && easy.queue.length) {
      const batch = [];
      let size = 0;
      while (easy.queue.length && batch.length < 30) {
        const it = easy.queue[0];
        const text = tidy(it.el.innerText);
        if (batch.length && size + text.length > 6000) break;
        easy.queue.shift();
        if (!it.el.isConnected) continue;
        it.text = text;
        it.state = 'busy';
        it.el.setAttribute('data-lumi-wait', '');
        batch.push(it);
        size += text.length;
      }
      if (!batch.length) continue;
      easy.busy++;
      const run = easy.on;
      api('/simplify-blocks', { body: { level: S.level, lang: S.lang, blocks: batch.map((b) => ({ id: b.id, text: b.text })) } })
        .then((r) => {
          if (!easy.on || run !== easy.on) return;
          for (const t of r.terms || []) easy.terms.set(t.term.toLowerCase(), t);
          const got = new Map(r.blocks.map((b) => [b.id, b.text]));
          for (const it of batch) {
            it.el.removeAttribute('data-lumi-wait');
            if (got.has(it.id)) easyApply(it, got.get(it.id));
            else { it.state = 'new'; easy.queue.push(it); } // the server took fewer this time
          }
        })
        .catch((e) => {
          easy.error = e.message;
          for (const it of batch) { it.el.removeAttribute('data-lumi-wait'); it.state = 'fail'; easy.failed++; }
        })
        .finally(() => { easy.busy--; easyStatus(); easyPump(); });
    }
    easyStatus();
  }

  function easyApply(it, text) {
    const el = it.el;
    if (!el.isConnected) return;
    const box = document.createElement('span');
    box.setAttribute('data-lumi-text', '');
    box.style.fontSize = getComputedStyle(el).fontSize;
    it.words = [];
    const terms = [...easy.terms.values()];
    for (const ptext of text.split(/\n+/).map((s) => s.trim()).filter(Boolean)) {
      const para = { text: ptext };
      const p = document.createElement('span');
      p.style.display = 'block';
      const lower = ptext.toLowerCase();
      const nums = LumiNum.find(ptext);
      const marks = terms.map((t) => ({ t, at: lower.search(new RegExp(`\\b${t.term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)) })).filter((m) => m.at >= 0);
      const re = /\S+/g;
      let m, last = 0;
      while ((m = re.exec(ptext))) {
        if (m.index > last) p.append(ptext.slice(last, m.index));
        const w = document.createElement('span');
        w.className = 'lumi-w';
        w.textContent = m[0];
        const term = marks.find((k) => m.index >= k.at && m.index < k.at + k.t.term.length);
        if (term) { w.classList.add('lumi-term'); w.dataset.lumiTerm = term.t.term.toLowerCase(); }
        const num = nums.find((x) => m.index < x.end && m.index + m[0].length > x.start);
        if (num) { w.classList.add('lumi-num'); w.dataset.kind = num.kind; w.dataset.value = num.value; }
        it.words.push({ el: w, para, start: m.index, end: m.index + m[0].length });
        p.append(w);
        last = m.index + m[0].length;
      }
      box.append(p);
    }
    // keep the paragraph's links usable
    const links = [...el.querySelectorAll('a[href]')].filter((a) => tidy(a.innerText));
    if (links.length) {
      const row = document.createElement('span');
      row.className = 'lumi-links';
      for (const a of links.slice(0, 6)) {
        const c = document.createElement('a');
        c.href = a.href;
        if (a.target) c.target = a.target;
        c.textContent = `↗ ${tidy(a.innerText)}`;
        row.append(c);
      }
      box.append(row);
    }
    el.style.setProperty('--lumi-fs', box.style.fontSize);
    el.prepend(box); // first, so a list bullet stays on the same line
    el.setAttribute('data-lumi-easy', easy.mode === 'easy' ? 'on' : 'off');
    it.box = box;
    it.state = 'done';
    easy.done++;
  }

  function easyOn() {
    if (easy.on) return easySetMode('easy');
    close();
    closeClean();
    Object.assign(easy, { on: Symbol('run'), mode: 'easy', done: 0, failed: 0, error: '', queue: [], items: new Map() });
    easyTag.textContent = easyCss();
    (document.head || document.documentElement).appendChild(easyTag);
    // paragraphs on screen first, the rest as you scroll near them
    easy.io = new IntersectionObserver((entries) => {
      const near = entries.filter((e) => e.isIntersecting).map((e) => easy.items.get(e.target.getAttribute('data-lumi-id')))
        .filter((it) => it && it.state === 'new');
      for (const it of near) { easy.io.unobserve(it.el); it.state = 'queued'; easy.queue.push(it); }
      if (near.length) easyPump();
    }, { rootMargin: '800px 0px' });
    let t = 0;
    easy.mo = new MutationObserver((recs) => {
      if (recs.every((r) => [...r.addedNodes].every((n) => n.nodeType !== 1 || n.hasAttribute?.('data-lumi-text') || n.closest?.('[data-lumi-text]')))) return;
      clearTimeout(t);
      t = setTimeout(easyScan, 700); // pages that load more text later (like KTU's notices)
    });
    easy.mo.observe(document.body, { childList: true, subtree: true });
    pill.classList.add('open');
    easyScan();
  }

  function easySetMode(mode) {
    easy.mode = mode;
    stopSpeaking();
    for (const it of easy.items.values()) if (it.state === 'done') it.el.setAttribute('data-lumi-easy', mode === 'easy' ? 'on' : 'off');
    easyStatus();
  }

  function easyOff() {
    stopSpeaking();
    easy.on = false;
    easy.io?.disconnect();
    easy.mo?.disconnect();
    for (const it of easy.items.values()) {
      it.box?.remove();
      it.el.removeAttribute('data-lumi-easy');
      it.el.removeAttribute('data-lumi-id');
      it.el.removeAttribute('data-lumi-wait');
      it.el.style.removeProperty('--lumi-fs');
    }
    easy.items = new Map();
    easy.terms = new Map();
    easyTag.remove();
    pill.classList.remove('open');
    hideTip();
  }

  function easyStatus() {
    if (!easy.on) return;
    const total = easy.items.size;
    const left = [...easy.items.values()].filter((i) => i.state === 'queued' || i.state === 'busy').length;
    let msg;
    if (!total) msg = 'No long text on this part of the page yet.';
    else if (easy.error && easy.failed) msg = easy.error;
    else if (left) msg = `Making it easier… ${easy.done} of ${total} done`;
    else msg = t('Tap any paragraph to hear it.');
    $('pillMsg').textContent = msg;
    $('pillEasy').textContent = t('Easy');
    $('pillOrig').textContent = t('Original');
    $('pillEasy').setAttribute('aria-pressed', String(easy.mode === 'easy'));
    $('pillOrig').setAttribute('aria-pressed', String(easy.mode !== 'easy'));
  }

  // tap a paragraph to hear it; tap a dotted word to see what it means
  const tip = () => $('tip');
  function hideTip() { tip().classList.remove('open'); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
  document.addEventListener('click', (e) => {
    if (!easy.on) return;
    const box = e.target?.closest?.('[data-lumi-text]');
    if (!box || e.target.closest('a')) {
      if (e.target !== host) hideTip(); // a click anywhere else closes the tip (clicks inside Lumi stay)
      return;
    }
    const numEl = e.target.closest('.lumi-num');
    if (numEl) {
      const r = numEl.getBoundingClientRect();
      const tp = tip();
      const { kind, value } = numEl.dataset;
      tp.replaceChildren(LumiNum.explain(kind, kind === 'date' ? value : Number(value)));
      if (kind === 'date' && !LumiNum.daysLeft(value)?.past) {
        tp.append(el('button', { class: 'btn main tipbtn', text: `⏰ ${t('Remind me')}`, onclick: () => { hideTip(); remindFrom(tidy(box.innerText)); } }));
      }
      tp.classList.add('open');
      tp.style.left = `${Math.max(8, Math.min(window.innerWidth - tp.offsetWidth - 8, r.left))}px`;
      tp.style.top = `${r.bottom + 8 + tp.offsetHeight > window.innerHeight ? r.top - tp.offsetHeight - 8 : r.bottom + 8}px`;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const termEl = e.target.closest('.lumi-term');
    if (termEl) {
      const t = easy.terms.get(termEl.dataset.lumiTerm);
      if (t) {
        const r = termEl.getBoundingClientRect();
        const tp = tip();
        tp.replaceChildren(el('b', { text: t.term }), el('span', { text: ` ${t.meaning}` }));
        tp.style.left = `${Math.max(8, Math.min(window.innerWidth - 300, r.left))}px`;
        tp.style.top = `${r.bottom + 8 > window.innerHeight - 100 ? r.top - 90 : r.bottom + 8}px`;
        tp.classList.add('open');
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }
    hideTip();
    const it = easy.items.get(box.parentElement?.getAttribute('data-lumi-id'));
    if (!it) return;
    e.preventDefault();
    e.stopPropagation();
    const was = speech.isSpeaking(it);
    stopSpeaking();
    if (!was) speak(it.words, it);
  }, true);
  document.addEventListener('scroll', hideTip, { passive: true });

  // ---------- settings ----------
  function renderSettings() {
    const wrap = el('div', { class: 'set' });
    const sw = el('div', { class: 'sw', role: 'group', 'aria-label': 'Colours' },
      THEMES.map((t, i) => {
        const b = el('button', { 'aria-pressed': String(S.theme === i), text: t.name, onclick: () => { S.theme = i; save(); applyLook(); render(); } });
        b.style.background = t.bg;
        b.style.color = t.ink;
        return b;
      }));
    const fonts = el('div', { class: 'levels' }, FONTS.map((f) => {
      const b = el('button', { class: 'chip', 'aria-pressed': String(S.font === f), text: f, onclick: () => { S.font = f; save(); applyLook(); render(); } });
      b.style.fontFamily = `"${f}",sans-serif`;
      return b;
    }));
    const range = (id, label, min, max, step, key, fmt) => {
      const out = el('span', { text: fmt(S[key]) });
      const input = el('input', { id, type: 'range', min, max, step, value: S[key] });
      input.addEventListener('input', () => { S[key] = +input.value; out.textContent = fmt(S[key]); applyLook(); });
      input.addEventListener('change', save);
      return [el('label', { for: id }, [`${label} `, out]), input];
    };
    const check = (id, key, text) => {
      const c = el('input', { type: 'checkbox', id });
      c.checked = S[key];
      c.addEventListener('change', () => { S[key] = c.checked; save(); applyLook(); });
      return el('label', { class: 'toggle', for: id }, [el('span', { text }), c]);
    };
    const server = el('input', { type: 'url', id: 'serverUrl', placeholder: 'http://localhost:8787', value: S.serverUrl || '' });
    server.addEventListener('keydown', (e) => e.stopPropagation());
    server.addEventListener('change', () => { S.serverUrl = server.value.trim(); save(); });
    // Manus API key: only kept on this computer (storage.local), never synced. Nothing uses it yet.
    const manus = el('input', { type: 'password', id: 'manusKey', placeholder: 'Paste your Manus API key', autocomplete: 'off', spellcheck: 'false' });
    chrome.storage.local.get('manusApiKey').then((r) => { manus.value = r.manusApiKey || ''; }).catch(() => {});
    manus.addEventListener('keydown', (e) => e.stopPropagation());
    const manusMsg = el('span', { class: 'muted', role: 'status' });
    manus.addEventListener('change', () => {
      const v = manus.value.trim();
      (v ? chrome.storage.local.set({ manusApiKey: v }) : chrome.storage.local.remove('manusApiKey'))
        .then(() => { manusMsg.textContent = v ? '✓ Saved on this computer' : 'Removed'; });
    });
    const manusShow = el('button', { class: 'btn', type: 'button', text: 'Show', onclick: () => {
      manus.type = manus.type === 'password' ? 'text' : 'password';
      manusShow.textContent = manus.type === 'password' ? 'Show' : 'Hide';
    } });
    const manusClear = el('button', { class: 'btn', type: 'button', text: 'Remove', onclick: () => {
      manus.value = ''; chrome.storage.local.remove('manusApiKey').then(() => { manusMsg.textContent = 'Removed'; });
    } });

    wrap.append(
      el('h3', { text: 'Language' }), langChips(),
      el('p', { class: 'muted', text: 'Lumi writes and reads aloud in this language.' }),
      el('h3', { text: 'Colours' }), sw,
      el('h3', { text: 'Font' }), fonts,
      ...range('size', 'Text size', 14, 30, 1, 'size', (v) => `${v}px`),
      ...range('letter', 'Letter spacing', 0, 0.2, 0.01, 'letter', (v) => `${Math.round(v * 100)}`),
      ...range('line', 'Line spacing', 1.2, 2.6, 0.1, 'line', (v) => `${(+v).toFixed(1)}×`),
      ...range('rate', 'Reading speed', 0.6, 1.4, 0.1, 'rate', (v) => `${(+v).toFixed(1)}×`),
      el('h3', { text: 'Every website' }),
      check('pageMode', 'pageMode', 'Use my font, text size and spacing on web pages'),
      check('pageColors', 'pageColors', 'Use my colours on web pages'),
      check('calm', 'calm', 'Stop moving things (scrolling news, slideshows, GIFs)'),
      el('h3', { text: 'Reminders' }),
      check('remindVoice', 'remindVoice', 'Read reminders aloud'),
      check('remindFlash', 'remindFlash', 'Flash the screen for reminders (if you can’t hear them)'),
      el('h3', { text: 'Lumi server' }),
      el('label', { for: 'serverUrl', class: 'muted', text: 'The address of your Lumi server, for example http://localhost:8787 while testing.' }),
      server,
      el('h3', { text: 'Manus API (optional)' }),
      el('label', { for: 'manusKey', class: 'muted', text: 'Add your Manus API key if you have one. It is saved only on this computer and is not shared.' }),
      manus,
      el('div', { class: 'bar', style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px' }, [manusShow, manusClear, manusMsg]),
    );
    body.append(wrap);
  }

  // ---------- saved readings ----------
  let savedList = [];
  chrome.storage.local.get('saved').then((r) => (savedList = r.saved || [])).catch(() => {});
  function saveCurrent() {
    if (!current?.result) return;
    if (savedList.some((s) => s.id === current.id)) savedList = savedList.filter((s) => s.id !== current.id);
    else savedList.unshift({ id: current.id, at: Date.now(), source: location.hostname, original: current.original, result: current.result });
    savedList = savedList.slice(0, 100);
    chrome.storage.local.set({ saved: savedList }).catch(() => {});
    render();
  }
  function renderSaved() {
    body.append(el('h2', { text: 'Saved readings' }));
    if (!savedList.length) return body.append(el('p', { class: 'muted', text: 'Readings you save with ♡ appear here, on every website.' }));
    body.append(el('div', { class: 'saved' }, savedList.map((s) =>
      el('div', { class: 'item' }, [
        el('button', { class: 'open', onclick: () => { current = { id: s.id, original: s.original, result: s.result, qa: [] }; view = 'reader'; showOriginal = false; render(); } },
          [s.result.title, el('small', { text: `${s.source} · ${new Date(s.at).toLocaleDateString()}` })]),
        el('button', { class: 'del', 'aria-label': 'Delete', text: '✕', onclick: () => { savedList = savedList.filter((x) => x.id !== s.id); chrome.storage.local.set({ saved: savedList }); render(); } }),
      ]))));
  }

  // ---------- actions ----------
  const open = () => { panel.classList.add('open'); hideFab(); };
  const close = () => { panel.classList.remove('open'); stopSpeaking(); };

  async function simplifyCurrent() {
    const c = current;
    c.loading = 'Making it easier to read…';
    c.error = null;
    showOriginal = false;
    render();
    try {
      c.result = await api('/simplify', { body: { text: c.original, level: S.level, lang: S.lang } });
    } catch (e) {
      c.error = e.message;
    }
    c.loading = null;
    if (current === c && view === 'reader') render();
  }

  function openText(text) {
    text = (text || '').trim();
    if (!text) return;
    closeClean();
    current = { id: `r${Date.now()}`, original: text.slice(0, 12000), qa: [] };
    view = 'reader';
    open();
    simplifyCurrent();
  }

  async function readImage(src) {
    current = { id: `r${Date.now()}`, mode: 'image', src, original: '', qa: [], loading: 'Reading the words in this picture…' };
    view = 'reader';
    open();
    render();
    try {
      const { text } = await api('/read-image', { src });
      if (!text) throw new Error('Lumi could not find any words in this picture.');
      current.original = text;
      current.loading = null;
      simplifyCurrent();
    } catch (e) {
      current.loading = null;
      current.error = e.message;
      render();
    }
  }

  // ---------- the ✦ button on selected text ----------
  let pending = '';
  function hideFab() { fab.style.display = 'none'; }
  function showFab() {
    const sel = window.getSelection();
    const text = sel?.toString().trim() || '';
    if (text.length < 3 || !sel.rangeCount || host.contains(sel.anchorNode)) return hideFab();
    const rect = sel.getRangeAt(sel.rangeCount - 1).getBoundingClientRect();
    if (!rect.width && !rect.height) return hideFab();
    pending = text;
    fab.style.left = `${Math.min(window.innerWidth - 48, rect.right + 6)}px`;
    fab.style.top = `${Math.max(8, Math.min(window.innerHeight - 48, rect.bottom + 6))}px`;
    fab.style.display = 'grid';
  }
  document.addEventListener('mouseup', (e) => { if (!e.composedPath().includes(host)) setTimeout(showFab, 10); });
  document.addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift') setTimeout(showFab, 10); });
  document.addEventListener('scroll', hideFab, { passive: true });
  document.addEventListener('mousedown', (e) => { if (!e.composedPath().includes(host)) hideFab(); });
  fab.addEventListener('mousedown', (e) => e.preventDefault()); // keep the selection
  fab.addEventListener('click', () => openText(pending));

  // =====================================================================
  // Focus mode (ADHD, brain injury): one part of the page at a time, the rest dimmed, with progress.
  // =====================================================================
  const focusTag = document.createElement('style');
  focusTag.textContent = `[data-lumi-focus]{position:relative!important;z-index:2147482000!important;border-radius:10px!important;
box-shadow:0 0 0 6px var(--lumi-focus-bg,#fff),0 0 0 9px #2F6FED,0 0 0 100vmax rgba(14,18,40,.66)!important;background:var(--lumi-focus-bg,#fff)!important;scroll-margin:30vh}`;
  const focus = { on: false, blocks: [], i: 0, ruler: false };
  const FOCUS_SEL = 'h1,h2,h3,h4,p,li,blockquote,dd,td,figcaption,[data-lumi-easy]';
  function focusBlocks() {
    const out = [];
    for (const n of document.body.querySelectorAll(FOCUS_SEL)) {
      if (n.closest(SKIP) || host.contains(n) || !shown(n)) continue;
      if (n.closest('[data-lumi-easy]') && n.closest('[data-lumi-easy]') !== n) continue; // easy paragraphs count once
      if (!n.matches('[data-lumi-easy]') && n.querySelector(FOCUS_SEL)) continue; // innermost only
      const text = tidy(n.innerText);
      if (text.length < (/^H\d$/.test(n.tagName) ? 3 : 25)) continue;
      const r = n.getBoundingClientRect();
      if (r.width < 40 || r.height < 8) continue;
      out.push(n);
    }
    return out;
  }
  function bgOf(n) {
    for (let x = n; x && x !== document.documentElement; x = x.parentElement) {
      const c = getComputedStyle(x).backgroundColor;
      if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
    }
    return getComputedStyle(document.body).backgroundColor.replace(/rgba\(0, 0, 0, 0\)/, '') || '#fff';
  }
  function focusOn() {
    const blocks = focusBlocks();
    if (!blocks.length) return showToast([el('span', { text: 'Lumi found no text to focus on here.' })]);
    close();
    focus.on = true;
    focus.blocks = blocks;
    const first = blocks.findIndex((b) => b.getBoundingClientRect().bottom > 60);
    if (!focusTag.isConnected) document.documentElement.append(focusTag);
    $('focusBar').classList.add('open');
    focusGo(first < 0 ? 0 : first);
  }
  function focusOff() {
    focus.on = false;
    stopSpeaking();
    document.querySelectorAll('[data-lumi-focus]').forEach((n) => { n.removeAttribute('data-lumi-focus'); n.style.removeProperty('--lumi-focus-bg'); });
    focusTag.remove();
    $('focusBar').classList.remove('open', 'done');
    setRuler(false);
  }
  function focusGo(i) {
    stopSpeaking();
    const total = focus.blocks.length;
    document.querySelectorAll('[data-lumi-focus]').forEach((n) => n.removeAttribute('data-lumi-focus'));
    if (i >= total) {
      $('focusBar').classList.add('done');
      $('focusMsg').textContent = `🎉 ${t('You read it all!')}`;
      $('focusFill').style.width = '100%';
      return;
    }
    $('focusBar').classList.remove('done');
    focus.i = Math.max(0, i);
    const b = focus.blocks[focus.i];
    b.style.setProperty('--lumi-focus-bg', bgOf(b));
    b.setAttribute('data-lumi-focus', '');
    b.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    $('focusMsg').textContent = t('{a} of {b}', { a: focus.i + 1, b: total });
    $('focusFill').style.width = `${((focus.i + 1) / total) * 100}%`;
    $('focusBack').disabled = focus.i === 0;
  }
  function focusListen() {
    const b = focus.blocks[focus.i];
    if (!b) return;
    const it = easy.items.get(b.getAttribute('data-lumi-id'));
    const list = it?.words?.length && b.getAttribute('data-lumi-easy') === 'on' ? it.words : [{ el: b, para: { text: tidy(b.innerText) }, start: 0, end: 1e9 }];
    speak(list, $('focusSay'));
  }
  document.addEventListener('keydown', (e) => {
    if (!focus.on || e.target.closest?.('input,textarea,select,[contenteditable]') || e.composedPath().includes(host) && e.target !== host) return;
    const k = e.key;
    if (['ArrowRight', 'ArrowDown', 'j'].includes(k)) focusGo(focus.i + 1);
    else if (['ArrowLeft', 'ArrowUp', 'k'].includes(k)) focusGo(focus.i - 1);
    else if (k === 'Escape') focusOff();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  // reading ruler: a clear band that follows the mouse, the rest slightly dimmed
  function setRuler(on) {
    focus.ruler = on;
    $('ruler').classList.toggle('open', on);
    $('focusRuler')?.setAttribute('aria-pressed', String(on));
  }
  document.addEventListener('mousemove', (e) => { if (focus.ruler) $('ruler').style.top = `${e.clientY - 26}px`; }, { passive: true });

  // =====================================================================
  // Form buddy (dysgraphia, dyspraxia, intellectual disability): every box explained; speak the answer.
  // Lumi never sends the form and never helps with passwords, card numbers or one-time codes.
  // =====================================================================
  const form = { on: false, fields: [], help: new Map(), purpose: '', loading: false, error: '' };
  const SECRET = /pass(word|code)?|\bpin\b|otp|one.?time|cvv|cvc|card.?(no|num)|security.?code/i;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function labelOf(f) {
    const t2 = (n) => tidy(n?.innerText || n?.textContent || '');
    let s = t2(f.labels?.[0]) || f.getAttribute('aria-label') ||
      (f.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => t2(document.getElementById(id))).join(' ').trim() ||
      f.placeholder || f.title;
    if (!s) {
      const cell = f.closest('td,th');
      s = t2(cell?.previousElementSibling) || t2(f.previousElementSibling) || t2(f.parentElement?.previousElementSibling);
    }
    return (s || f.name || f.id || '').replace(/\s*\*\s*$/, ' (required)').slice(0, 150);
  }
  function formFields() {
    const out = [];
    const radios = new Set();
    for (const f of document.querySelectorAll('input,select,textarea')) {
      if (host.contains(f) || !shown(f) || f.disabled) continue;
      const type = (f.type || f.tagName).toLowerCase();
      if (['hidden', 'submit', 'button', 'reset', 'image', 'file'].includes(type)) continue;
      if (type === 'radio') {
        if (!f.name || radios.has(f.name)) continue;
        radios.add(f.name);
        const group = [...document.querySelectorAll(`input[type=radio][name="${CSS.escape(f.name)}"]`)];
        const q = tidy(f.closest('fieldset')?.querySelector('legend')?.innerText) || labelOf(f);
        out.push({ el: f, group, type: 'choice', label: q, options: group.map(labelOf) });
        continue;
      }
      const label = labelOf(f);
      const secret = type === 'password' || /cc-|one-time-code/.test(f.autocomplete || '') || SECRET.test(`${label} ${f.name} ${f.id}`);
      out.push({ el: f, type, label: label || type, secret, options: f.tagName === 'SELECT' ? [...f.options].map((o) => tidy(o.text)).filter(Boolean).slice(0, 12) : [] });
    }
    return out.slice(0, 40).map((x, i) => ({ ...x, i }));
  }
  async function formOn() {
    const fields = formFields();
    if (!fields.length) return showToast([el('span', { text: 'Lumi found no form boxes on this page.' }), el('button', { class: 'btn', text: '✕', onclick: hideToast })]);
    Object.assign(form, { on: true, fields, help: new Map(), purpose: '', loading: true, error: '' });
    view = 'form';
    open();
    render();
    try {
      const r = await api('/explain-form', { body: {
        title: document.title, level: S.level, lang: S.lang,
        fields: fields.filter((f) => !f.secret).map((f) => ({ i: f.i, label: f.label, type: f.type, options: f.options })),
      } });
      form.purpose = r.purpose;
      for (const x of r.fields) form.help.set(x.i, x);
    } catch (e) {
      form.error = e.message;
    }
    form.loading = false;
    if (view === 'form') render();
  }
  // ---------- voice typing helpers: turn "john underscore doe one two three" into john_doe123 ----------
  const ID_FIELD = /user|login|\bid\b|roll|reg(ister|istration|\.|\b)|application|admission|enrol|candidate|ktu|number|\bno\b|\bno\.|code|email|e-mail|mail|pin|mobile|phone/i;
  const UPPER_FIELD = /roll|reg(ister|istration|\.|\b)|application|admission|candidate|ktu|code/i;
  const isIdField = (f) => ['email', 'tel', 'number', 'url'].includes(f.type) || (f.el.tagName === 'INPUT' && ID_FIELD.test(`${f.label} ${f.el.name} ${f.el.id} ${f.el.placeholder || ''}`));
  const NUMW = { zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
  function spokenToId(text, f) {
    let t = ` ${text.toLowerCase()} `;
    const pairs = [
      [/\b(underscore|under score|under-score)\b/g, '_'], [/\b(dash|hyphen|minus)\b/g, '-'], [/\b(dot|point|full stop|period)\b/g, '.'],
      [/\b(at the rate( of)?|at sign|at)\b/g, '@'], [/\b(forward slash|slash)\b/g, '/'], [/\b(hash|hashtag)\b/g, '#'], [/\bplus\b/g, '+'],
    ];
    for (const [re, v] of pairs) t = t.replace(re, ` ${v} `);
    t = t.replace(/\b(double|triple)\s+(\S+)/g, (m, k, w) => (NUMW[w] || w).repeat(k === 'double' ? 2 : 3)); // "double seven" -> 77
    t = t.replace(/\b(capital|caps)\s+([a-z])\b/g, (m, k, c) => c.toUpperCase());
    t = t.split(/\s+/).map((w) => (/^[a-z]+$/.test(w) && NUMW[w] && w.length > 1 ? NUMW[w] : w)).join(' ');
    t = t.replace(/\s+/g, '');
    if (f.type === 'email') t = t.toLowerCase();
    else if (UPPER_FIELD.test(`${f.label} ${f.el.name} ${f.el.id}`)) t = t.toUpperCase();
    if (['tel', 'number'].includes(f.type) || /mobile|phone|pin/i.test(f.label)) t = t.replace(/[^\d+]/g, '');
    return t;
  }

  function setValue(f, text) {
    const n = f.el;
    if (f.type === 'choice') {
      const i = f.options.findIndex((o) => o && (o.toLowerCase().includes(text.toLowerCase()) || text.toLowerCase().includes(o.toLowerCase())));
      if (i < 0) return false;
      f.group[i].click();
      return f.options[i];
    }
    if (f.type === 'checkbox') {
      const yes = /^(yes|yeah|ok|tick|check|ശരി|അതെ|हाँ|हां|ஆம்)/i.test(text.trim());
      if (n.checked !== yes) n.click();
      return yes ? '✓' : '✗';
    }
    if (n.tagName === 'SELECT') {
      const opt = [...n.options].find((o) => tidy(o.text).toLowerCase() === text.toLowerCase()) ||
        [...n.options].find((o) => tidy(o.text).toLowerCase().includes(text.toLowerCase()) || text.toLowerCase().includes(tidy(o.text).toLowerCase()) && tidy(o.text));
      if (!opt) return false;
      n.value = opt.value;
      text = tidy(opt.text);
    } else {
      if (isIdField(f)) text = spokenToId(text, f);
      const proto = n.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(n, text); // works with React-style pages too
    }
    n.dispatchEvent(new Event('input', { bubbles: true }));
    n.dispatchEvent(new Event('change', { bubbles: true }));
    return text;
  }
  function undoValue(f, before) {
    if (f.type === 'choice' || f.type === 'checkbox') return; // a tick or radio choice: the person can change it on the page
    const n = f.el;
    if (n.tagName === 'SELECT') n.value = before;
    else Object.getOwnPropertyDescriptor(n.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(n, before);
    n.dispatchEvent(new Event('input', { bubbles: true }));
    n.dispatchEvent(new Event('change', { bubbles: true }));
  }
  // Voice typing right on the page: the words fill into the box live as you speak.
  let activeRec = null;
  const canType = (f) => f.type !== 'choice' && f.type !== 'checkbox' && f.el.tagName !== 'SELECT';
  function writeLive(f, text) { // show the words in the box while the person is still talking
    const n = f.el;
    const v = isIdField(f) ? spokenToId(text, f) : text;
    Object.getOwnPropertyDescriptor(n.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(n, v);
    n.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function listenInto(f, button) {
    if (!SR) return showToast([el('span', { text: 'Voice typing needs Google Chrome or Microsoft Edge.' }), el('button', { class: 'btn', text: '✕', onclick: hideToast })]);
    if (activeRec) { activeRec.stop(); return; } // tap again to stop
    const id = isIdField(f);
    const pageLang = (document.documentElement.lang || '').slice(0, 2);
    const userLang = { ml: 'ml-IN', hi: 'hi-IN', ta: 'ta-IN' }[S.lang];
    // names, IDs, emails and numbers are written in English letters on most forms, so listen in English for them
    const rec = new SR();
    rec.lang = !id && userLang && (f.el.tagName === 'TEXTAREA' || pageLang === S.lang || f.type === 'choice' || f.el.tagName === 'SELECT') ? userLang : 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 3;
    activeRec = rec;
    const before = f.el.value;
    const label = button.textContent;
    let heard = '', alts = [], failed = false;
    button.textContent = '■ Stop';
    button.classList.add('listening');
    f.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    f.el.classList.add('lumi-hearing');
    const live = el('span', { text: '🎤 Listening… ' + (id ? 'Say it slowly. For symbols say “underscore”, “dot”, “at” or “dash”.' : 'Speak now.') });
    showToast([live, el('button', { class: 'btn', text: '■ Stop', onclick: () => rec.stop() })]);
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) { alts = [...r].map((a) => tidy(a.transcript)).filter(Boolean); heard = alts[0] || heard; }
        else interim += r[0].transcript;
      }
      const now = tidy(interim) || heard;
      if (now && canType(f)) writeLive(f, now); // live filling
      live.textContent = `🎤 ${now || 'Listening…'}`;
    };
    rec.onerror = (e) => {
      failed = e.error !== 'no-speech' && e.error !== 'aborted';
      if (!failed) return;
      const msg = {
        'not-allowed': 'Lumi needs the microphone. Click the 🎤 or 🔒 icon in the address bar, choose Allow, then tap Say it again.',
        'service-not-allowed': 'Lumi needs the microphone. Click the 🔒 icon in the address bar and allow the microphone.',
        'audio-capture': 'Lumi could not find a microphone. Check that one is plugged in and turned on.',
        network: 'Voice typing needs the internet. Check your connection and try again.',
      }[e.error] || 'Voice typing did not work. Try again.';
      showToast([el('span', { text: msg }), el('button', { class: 'btn', text: '✕', onclick: hideToast })]);
    };
    rec.onend = () => {
      activeRec = null;
      button.textContent = label;
      button.classList.remove('listening');
      f.el.classList.remove('lumi-hearing');
      if (failed) { if (canType(f)) undoValue(f, before); return; }
      if (!heard) {
        if (canType(f)) undoValue(f, before);
        return showToast([el('span', { text: 'Lumi did not hear anything. Tap 🎤 Say it and speak a little louder.' }), el('button', { class: 'btn', text: '✕', onclick: hideToast })]);
      }
      const opts = f.type === 'choice' ? f.options : f.el.tagName === 'SELECT' ? [...f.el.options].map((o) => tidy(o.text)) : null;
      const fits = (a) => opts.some((o) => o && (o.toLowerCase().includes(a.toLowerCase()) || a.toLowerCase().includes(o.toLowerCase())));
      const said = opts ? (alts.find(fits) || heard) : heard;
      const put = setValue(f, said);
      if (!put) return showToast([el('span', { text: `Lumi heard “${said}”, but it is not one of the choices. Try again, or choose it yourself.` }), el('button', { class: 'btn', text: '✕', onclick: hideToast })]);
      f.el.animate?.([{ outline: '4px solid #2fbf71', outlineOffset: '2px' }, { outline: '4px solid transparent', outlineOffset: '2px' }], { duration: 1200 });
      showToast([
        el('span', { text: `✓ Lumi wrote: ${put}` }),
        el('button', { class: 'btn', text: '↩ Undo', onclick: () => { undoValue(f, before); hideToast(); } }),
        el('button', { class: 'btn main', text: '🎤 Again', onclick: () => { hideToast(); listenInto(f, button); } }),
        el('button', { class: 'btn', text: '✕', onclick: hideToast }),
      ]);
    };
    try { rec.start(); } catch { activeRec = null; button.textContent = label; button.classList.remove('listening'); f.el.classList.remove('lumi-hearing'); }
  }
  function showField(f) {
    const n = f.type === 'choice' ? f.group[0] : f.el;
    n.scrollIntoView({ block: 'center', behavior: 'smooth' });
    n.focus({ preventScroll: true });
    n.animate?.([{ outline: '4px solid #F28C28', outlineOffset: '3px' }, { outline: '4px solid transparent', outlineOffset: '3px' }], { duration: 900, iterations: 3 });
  }
  function fieldCard(f, compact = false) {
    const h = form.help.get(f.i);
    const kids = [
      el('div', { class: 'fl' }, [el('span', { class: 'fn', text: String(f.i + 1) }), el('b', { text: f.label })]),
      f.secret
        ? el('div', { class: 'fh', text: '🔒 This is secret. Type it yourself. Lumi does not read or fill secret numbers.' })
        : h ? el('div', { class: 'fh', text: h.help }) : form.loading ? el('div', { class: 'fh muted', text: '…' }) : null,
      !f.secret && h?.example ? el('div', { class: 'fe', text: `e.g. ${h.example}` }) : null,
    ];
    const btns = el('div', { class: 'fb' }, [
      compact ? null : el('button', { class: 'btn', text: '👉 Show me', onclick: () => showField(f) }),
      !f.secret && SR && !['date', 'range', 'color'].includes(f.type) ? el('button', { class: 'btn main', text: '🎤 Say it', onclick: (e) => listenInto(f, e.currentTarget) }) : null,
      !f.secret && h ? el('button', { class: 'btn', text: '🔊', 'aria-label': t('Listen'), onclick: (e) => speak([{ el: e.currentTarget, para: { text: `${f.label}. ${h.help}` }, start: 0, end: 1e9 }], e.currentTarget) }) : null,
    ]);
    return el('div', { class: 'field' }, [...kids, btns]);
  }
  function renderForm() {
    body.append(el('h2', { text: '✎ Fill this form' }));
    if (form.error) body.append(el('div', { class: 'err', text: form.error }));
    if (form.purpose) body.append(el('div', { class: 'purpose', text: form.purpose }));
    body.append(
      el('p', { class: 'muted', text: 'Tap a box on the page and Lumi explains it there too. Lumi never presses Send for you.' }),
      el('div', { class: 'fields' }, form.fields.map((f) => fieldCard(f))),
    );
  }
  // explain the box the person is in, right next to it
  document.addEventListener('focusin', (e) => {
    if (!form.on || e.target === host) return; // focus moved into Lumi itself (e.g. 🎤 Say it): keep the tip open
    const f = form.fields.find((x) => x.el === e.target || x.group?.includes(e.target));
    const ft = $('formTip');
    if (!f) return ft.classList.remove('open');
    ft.replaceChildren(formGrip, fieldCard(f, true));
    const r = e.target.getBoundingClientRect();
    ft.classList.add('open');
    if (ft.dataset.moved) return; // the person moved it: leave it where they put it
    const below = r.bottom + 10 + ft.offsetHeight < innerHeight;
    ft.style.top = `${below ? r.bottom + 10 : Math.max(8, r.top - ft.offsetHeight - 10)}px`;
    ft.style.left = `${Math.max(8, Math.min(innerWidth - ft.offsetWidth - 8, r.left))}px`;
  });

  // =====================================================================
  // Reminders list ("Remember for me") and the visual alert for people who can't hear it.
  // =====================================================================
  let reminders = [];
  const loadReminders = () => new Promise((res) => chrome.runtime.sendMessage({ type: 'reminder-list' }, (r) => { reminders = r?.list || []; res(reminders); }));
  function renderReminders() {
    body.append(el('h2', { text: '⏰ My reminders' }));
    if (!reminders.length) {
      body.append(el('p', { class: 'muted', text: 'No reminders yet. Open a notice with Lumi and tap “⏰ Remind me” next to a deadline.' }));
      return;
    }
    body.append(
      el('p', { class: 'muted', text: 'Lumi reminds you at 9:00 the day before and on the last day. It can speak and flash the screen (⚙ Settings).' }),
      el('div', { class: 'saved' }, reminders.map((r) => {
        const dl = LumiNum.daysLeft(r.iso);
        return el('div', { class: 'item' }, [
          el('div', { class: 'open' }, [el('b', { text: r.what }), el('small', { text: `${r.by || r.iso} · ${dl?.text || ''}${r.title ? ` · ${r.title}` : ''}` })]),
          el('button', { class: 'btn', text: '▶ Try it', title: 'See and hear this reminder now', onclick: () => chrome.runtime.sendMessage({ type: 'reminder-test', id: r.id }) }),
          el('button', { class: 'del', title: 'Remove', 'aria-label': 'Remove reminder', text: '✕', onclick: () => chrome.runtime.sendMessage({ type: 'reminder-remove', id: r.id }, async () => { await loadReminders(); render(); }) }),
        ]);
      })),
    );
  }
  function flash(text) {
    const f = $('flash');
    $('flashText').textContent = text;
    f.classList.remove('open');
    void f.offsetWidth; // restart the animation
    f.classList.add('open');
    $('flashOk').focus();
  }
  $('flashOk').onclick = () => $('flash').classList.remove('open');
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('flash').classList.contains('open')) { $('flash').classList.remove('open'); e.stopPropagation(); }
  }, true);
  $('focusNext').onclick = () => focusGo(focus.i + 1);
  $('focusBack').onclick = () => focusGo(focus.i - 1);
  $('focusSay').onclick = focusListen;
  $('focusRuler').onclick = () => setRuler(!focus.ruler);
  $('focusOff').onclick = focusOff;
  $('focusAgain').onclick = () => focusGo(0);

  // =====================================================================
  // Show as pictures: hard text → a short picture story (one emoji, a few words, one sentence per card).
  // =====================================================================
  let pics = null; // { text, loading, error, data }
  function pageText() {
    const main = document.querySelector('main,article,[role=main]') || document.body;
    const parts = [];
    for (const n of main.querySelectorAll('h1,h2,h3,p,li,td,dd,blockquote')) {
      if (n.closest(SKIP) || host.contains(n) || !shown(n) || n.querySelector('p,li')) continue;
      const tx = tidy(n.innerText);
      if (tx.length > 2) parts.push(tx);
    }
    return parts.join('\n').slice(0, 8000) || tidy(main.innerText).slice(0, 8000);
  }
  async function showPictures(text) {
    text = tidy(text || pageText());
    if (text.length < 15) return showToast([el('span', { text: 'Choose a bit more text to turn into pictures.' }), el('button', { class: 'btn', text: '✕', onclick: hideToast })]);
    pics = { text, loading: true };
    view = 'pictures';
    open();
    render();
    try {
      pics.data = await api('/pictures', { body: { text, level: S.level, lang: S.lang } });
    } catch (e) {
      pics.error = e.message;
    }
    pics.loading = false;
    if (view === 'pictures') render();
  }
  function renderPictures() {
    if (!pics) return renderHome();
    body.append(langChips());
    if (pics.loading) return body.append(loading('Drawing it as pictures…'));
    if (pics.error) {
      body.append(el('div', { class: 'err', text: pics.error }));
      foot.append(el('div', { class: 'bar' }, [el('button', { class: 'btn main', text: 'Try again', onclick: () => showPictures(pics.text) })]));
      return;
    }
    const d = pics.data;
    body.append(el('h2', { text: d.title }));
    const grid = el('ol', { class: `pics ${d.kind}` });
    d.cards.forEach((c, i) => {
      const own = [];
      const card = el('li', { class: 'pic' }, [
        d.kind === 'steps' ? el('span', { class: 'pic-n', text: String(i + 1) }) : null,
        el('div', { class: 'pic-e', 'aria-hidden': 'true', text: c.emoji }),
        el('div', { class: 'pic-l' }, [readable(c.label, own, 'span')]),
        el('div', { class: 'pic-d' }, [readable(c.detail, own, 'span')]),
      ]);
      card.addEventListener('click', () => speak(own, card));
      words.push(...own);
      grid.append(card);
      if (d.kind === 'steps' && i < d.cards.length - 1) grid.append(el('li', { class: 'pic-arrow', 'aria-hidden': 'true', text: '↓' }));
    });
    body.append(el('p', { class: 'muted', text: 'Tap a picture to hear it.' }), grid);
    foot.append(el('div', { class: 'bar' }, [
      el('button', { class: 'btn main', text: `▶ ${t('Listen')}`, onclick: (e) => speak(words, e.currentTarget) }),
      el('button', { class: 'btn', text: '⏰ Remind me', onclick: () => remindFrom(pics.text) }),
      el('button', { class: 'btn', text: '✦ Words instead', onclick: () => openText(pics.text) }),
    ]));
  }

  // =====================================================================
  // Remind me about anything: pick text on any page, Lumi finds what and when; the person checks, then saves.
  // =====================================================================
  let rem = null; // { text, loading, error, items, note, saved }
  const isoToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  async function remindFrom(text) {
    text = tidy(text);
    if (!text) return;
    rem = { text, loading: true, items: [] };
    view = 'remind';
    open();
    render();
    try {
      const r = await api('/make-reminder', { body: { text, today: isoToday(), lang: S.lang } });
      rem.items = r.items.map((i) => ({ ...i, keep: true }));
      rem.note = r.note;
      if (!rem.items.length) rem.items = [{ what: text.slice(0, 120), iso: '', by: '', keep: true }];
    } catch (e) {
      rem.error = e.message;
      rem.items = [{ what: text.slice(0, 120), iso: '', by: '', keep: true }];
    }
    rem.loading = false;
    if (view === 'remind') render();
  }
  function renderRemind() {
    body.append(el('h2', { text: '⏰ Remind me' }));
    if (rem.loading) return body.append(loading('Finding the date…'));
    if (rem.saved) {
      body.append(el('div', { class: 'purpose', text: `✓ ${t('Reminder set')}. Lumi will remind you at 9:00 the day before and on the day.` }));
      foot.append(el('div', { class: 'bar' }, [el('button', { class: 'btn main', text: 'My reminders', onclick: async () => { await loadReminders(); view = 'reminders'; render(); } })]));
      return;
    }
    if (rem.error) body.append(el('div', { class: 'err', text: rem.error }));
    body.append(
      el('p', { class: 'muted', text: 'Check what Lumi found. You can change the words or the date.' }),
      el('blockquote', { class: 'from', text: rem.text.length > 220 ? `${rem.text.slice(0, 220)}…` : rem.text }),
    );
    const today = isoToday();
    rem.items.forEach((it) => {
      const what = el('input', { type: 'text', value: it.what, 'aria-label': 'What to do' });
      const when = el('input', { type: 'date', value: it.iso, min: today, 'aria-label': 'Last day' });
      const keep = el('input', { type: 'checkbox', 'aria-label': 'Save this reminder' });
      keep.checked = it.keep;
      const left = el('span', { class: 'muted' });
      const upd = () => { it.what = what.value; it.iso = when.value; it.keep = keep.checked; const dl = it.iso && LumiNum.daysLeft(it.iso); left.textContent = dl ? `${dl.weekday} · ${dl.text}` : 'Choose the last day'; };
      for (const n of [what, when, keep]) { n.addEventListener('input', upd); n.addEventListener('change', upd); n.addEventListener('keydown', (e) => e.stopPropagation()); }
      upd();
      body.append(el('div', { class: 'remcard' }, [el('label', { class: 'rk' }, [keep, what]), el('div', { class: 'rd' }, [when, left])]));
    });
    if (rem.note) body.append(el('p', { class: 'muted', text: rem.note }));
    const saveBtn = el('button', { class: 'btn main', text: `⏰ ${t('Remind me')}` });
    saveBtn.onclick = () => {
      const items = rem.items.filter((i) => i.keep && i.what.trim() && i.iso >= today);
      if (!items.length) return showToast([el('span', { text: 'Choose a date that is today or later.' }), el('button', { class: 'btn', text: '✕', onclick: hideToast })]);
      chrome.runtime.sendMessage({ type: 'reminder-add', items: items.map((i) => ({ what: i.what.trim(), iso: i.iso, by: i.by, title: document.title, lang: S.lang })) }, () => { rem.saved = true; render(); });
    };
    foot.append(el('div', { class: 'bar' }, [saveBtn, el('button', { class: 'btn', text: 'Cancel', onclick: () => { view = 'home'; render(); } })]));
  }

  $('pillEasy').onclick = () => easySetMode('easy');
  $('pillOrig').onclick = () => easySetMode('original');
  $('pillOff').onclick = () => easyOff();
  $('closeBtn').onclick = close;
  $('homeBtn').onclick = () => { view = 'home'; render(); };
  $('explainBtn').onclick = () => explain();
  $('cleanBtn').onclick = () => (clean.classList.contains('open') ? closeClean() : openClean());
  $('setBtn').onclick = () => { view = view === 'settings' ? (current ? 'reader' : 'home') : 'settings'; render(); };
  $('savedBtn').onclick = () => { view = view === 'saved' ? (current ? 'reader' : 'home') : 'saved'; render(); };
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'open') {
      if (msg.mode === 'text') openText(msg.text);
      if (msg.mode === 'page') easyOn();
      if (msg.mode === 'image') readImage(msg.src);
      if (msg.mode === 'explain') explain();
      if (msg.mode === 'notice') openNotice({ src: msg.src });
      if (msg.mode === 'focus') focusOn();
      if (msg.mode === 'form') formOn();
      if (msg.mode === 'pictures') showPictures(msg.text);
      if (msg.mode === 'remind') remindFrom(msg.text);
    }
    if (msg.type === 'lumi-flash') flash(msg.text);
    if (msg.type === 'toggle') {
      if (panel.classList.contains('open')) close();
      else { open(); render(); }
    }
    if (msg.type === 'shortcut') {
      const t = window.getSelection()?.toString().trim();
      if (t) openText(t);
      else { open(); render(); }
    }
  });

  chrome.storage.sync.get(DEFAULTS).then((r) => { S = { ...DEFAULTS, ...r }; globalThis.__lumiLang = S.lang; applyLook(); render(); }).catch(() => { applyLook(); render(); });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'sync') return;
    for (const [k, v] of Object.entries(ch)) if (k in DEFAULTS) S[k] = v.newValue;
    applyLook();
  });
})();
