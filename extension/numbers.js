// Lumi "numbers made real": days left until a date, money as notes and coins, percentages as boxes.
// Shared by the page script and the notice reader. Builds plain DOM; styling comes from the caller's CSS
// (class names start with "ln-").
(() => {
  if (globalThis.LumiNum) return;
  const T = (k, v) => (globalThis.LumiT ? LumiT(globalThis.__lumiLang || 'en', k, v) : k);

  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  /** A date written in a notice (18-12-2026, 18.12.2026, 18/12/2026, 18 Dec 2026, December 18, 2026, 2026-12-18) → Date. */
  function parseDate(s) {
    s = `${s || ''}`.trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return mk(+m[1], +m[2], +m[3]);
    m = s.match(/(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})/);
    if (m) return mk(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
    m = s.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})/i);
    if (m && MONTHS.includes(m[2].toLowerCase())) return mk(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
    m = s.match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i);
    if (m && MONTHS.includes(m[1].toLowerCase())) return mk(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
    return null;
  }
  function mk(y, mo, d) {
    const dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? dt : null;
  }

  /** {days, text, weekday, past} for a date, counting whole days from today. */
  function daysLeft(dateOrString, now = new Date()) {
    const d = dateOrString instanceof Date ? dateOrString : parseDate(dateOrString);
    if (!d) return null;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((d - today) / 86400000);
    const lang = globalThis.__lumiLang || 'en';
    const locale = { ml: 'ml-IN', hi: 'hi-IN', ta: 'ta-IN' }[lang] || 'en-IN';
    const weekday = d.toLocaleDateString(locale, { weekday: 'long' });
    const text =
      days === 0 ? T('Today') :
      days === 1 ? T('Tomorrow') :
      days > 1 ? T('{n} days left', { n: days }) :
      days === -1 ? T('Yesterday (passed)') : T('{n} days ago (passed)', { n: -days });
    return { days, text, weekday, past: days < 0, date: d };
  }

  // ---- money ----
  const NOTES = [500, 200, 100, 50, 20, 10];
  const COINS = [5, 2, 1];
  function moneyParts(n) {
    const out = [];
    for (const v of [...NOTES, ...COINS]) {
      const c = Math.floor(n / v);
      if (c) { out.push({ v, c, coin: v < 10 }); n -= v * c; }
    }
    return out;
  }
  const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function words(n) {
    if (n < 20) return ONES[n];
    if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
    if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${words(n % 100)}` : ''}`;
    if (n < 100000) return `${words(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${words(n % 1000)}` : ''}`;
    if (n < 10000000) return `${words(Math.floor(n / 100000))} lakh${n % 100000 ? ` ${words(n % 100000)}` : ''}`;
    return `${words(Math.floor(n / 10000000))} crore${n % 10000000 ? ` ${words(n % 10000000)}` : ''}`;
  }

  // ---- percent ----
  function fraction(p) {
    for (let d = 2; d <= 10; d++) {
      const n = (p / 100) * d;
      if (Math.abs(n - Math.round(n)) < 1e-9 && Math.round(n) > 0) return [Math.round(n), d];
    }
    return null;
  }

  /** Finds the numbers worth explaining in a piece of text: [{start, end, kind, value, raw}]. */
  const RE = new RegExp(
    [
      String.raw`(?<money>(?:Rs\.?|INR|₹)\s?(?<amt>\d[\d,]*)(?:\.\d{1,2})?(?:\/-)?)`,
      String.raw`(?<pct>(?<pv>\d{1,3}(?:\.\d+)?)\s?(?:%|percent(?:age)?\b))`,
      String.raw`(?<date>\b\d{1,2}[-./]\d{1,2}[-./]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+\d{4}\b)`,
    ].join('|'),
    'gi',
  );
  function find(text) {
    const out = [];
    for (const m of `${text}`.matchAll(RE)) {
      const g = m.groups;
      if (g.money) {
        const v = Number(g.amt.replace(/,/g, ''));
        if (v > 0) out.push({ start: m.index, end: m.index + m[0].length, kind: 'money', value: v, raw: m[0] });
      } else if (g.pct) {
        const v = Number(g.pv);
        if (v > 0 && v <= 100) out.push({ start: m.index, end: m.index + m[0].length, kind: 'pct', value: v, raw: m[0] });
      } else if (g.date && parseDate(g.date)) {
        out.push({ start: m.index, end: m.index + m[0].length, kind: 'date', value: g.date, raw: m[0] });
      }
    }
    return out;
  }

  const h = (tag, cls, text, kids = []) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    for (const k of kids) if (k) n.append(k);
    return n;
  };

  /** A small picture that explains one number. */
  function explain(kind, value) {
    const box = h('div', 'ln-box');
    if (kind === 'money') {
      box.append(h('div', 'ln-big', `₹${Number(value).toLocaleString('en-IN')}`));
      if ((globalThis.__lumiLang || 'en') === 'en') box.append(h('div', 'ln-words', `${words(value)} rupees`));
      if (value <= 20000) {
        const row = h('div', 'ln-money');
        for (const { v, c, coin } of moneyParts(value)) {
          for (let i = 0; i < Math.min(c, 8); i++) row.append(h('span', `ln-${coin ? 'coin' : 'note'} ln-v${v}`, `₹${v}`));
          if (c > 8) row.append(h('span', 'ln-more', `×${c}`));
        }
        box.append(row);
      }
    } else if (kind === 'pct') {
      box.append(h('div', 'ln-big', `${value}%`));
      const fr = fraction(value);
      const grid = h('div', 'ln-grid');
      const total = fr && fr[1] <= 10 ? fr[1] : 10;
      const on = fr ? fr[0] : Math.round(value / 10);
      for (let i = 0; i < total; i++) grid.append(h('span', i < on ? 'on' : ''));
      box.append(grid, h('div', 'ln-words', fr ? T('{a} out of every {b}', { a: fr[0], b: fr[1] }) : T('about {a} out of every 10', { a: on })));
    } else if (kind === 'date') {
      const dl = daysLeft(value);
      if (dl) {
        box.append(h('div', 'ln-big', dl.text), h('div', 'ln-words', `${dl.weekday}, ${value}`));
        if (dl.days >= 0 && dl.days <= 31) {
          const cal = h('div', 'ln-days');
          for (let i = 0; i <= Math.min(dl.days, 31); i++) cal.append(h('span', i === dl.days ? 'end' : i === 0 ? 'now' : ''));
          box.append(cal);
        }
      }
    }
    return box;
  }

  const CSS = `
.ln-box{font-family:inherit;min-width:180px}
.ln-big{font-size:1.5em;font-weight:800;line-height:1.2}
.ln-words{opacity:.8;margin-top:2px}
.ln-money{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px;align-items:center}
.ln-note{display:inline-flex;align-items:center;justify-content:center;min-width:46px;height:24px;border-radius:4px;font-size:12px;font-weight:800;color:#1f1b2e;border:1px solid rgba(0,0,0,.2)}
.ln-coin{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;font-size:10px;font-weight:800;background:#d9d4c7;color:#1f1b2e;border:1px solid rgba(0,0,0,.25)}
.ln-v500{background:#cfd3c3}.ln-v200{background:#f4c27a}.ln-v100{background:#c9b7e6}.ln-v50{background:#9fd8e0}.ln-v20{background:#c6e09b}.ln-v10{background:#d9b48f}
.ln-more{font-weight:800;font-size:12px}
.ln-grid{display:flex;gap:4px;margin:8px 0 4px}.ln-grid span{width:22px;height:22px;border-radius:4px;background:rgba(127,127,127,.25)}.ln-grid span.on{background:#2F6FED}
.ln-days{display:flex;flex-wrap:wrap;gap:3px;margin-top:8px;max-width:260px}.ln-days span{width:12px;height:12px;border-radius:3px;background:rgba(127,127,127,.3)}.ln-days span.now{background:#2F6FED}.ln-days span.end{background:#F28C28}
.lumi-num{text-decoration:underline 2px dotted #F28C28;text-underline-offset:3px;cursor:pointer}`;

  globalThis.LumiNum = { parseDate, daysLeft, find, explain, words, moneyParts, CSS };
})();
