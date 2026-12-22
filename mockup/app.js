// Throwaway clickable mock-up. Sample data only; the real rules live in web/src/domain.
const $ = (s) => document.querySelector(s);
const num = (n) => Math.abs(n).toLocaleString('en-IN');
const inr = (n) => (n < 0 ? '−' : '') + '₹' + num(n);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const RATE = 11;

// ai: what the AI returns (null = can't read), secs: how long it takes
const seed = () => [
  { code: 'F1', unit: 'Flat 1', name: 'Asha Patil', rent: 8000, last: 4085, usual: 120, real: 4210, bal: 4820 },
  { code: 'F2', unit: 'Flat 2', name: 'Rohan Shah', rent: 7500, last: 3617, usual: 100, real: 3721, bal: 0 },
  { code: 'F3', unit: 'Flat 3', name: 'Meera Iyer', rent: 9000, last: 4134, usual: 150, real: 4287, bal: 12150 },
  { code: 'F4', unit: 'Flat 4', name: 'Imran Khan', rent: 6500, last: 4651, usual: 95, real: 4748, ai: null, bal: 0 },
  { code: 'F5', unit: 'Flat 5', name: 'Sneha Joshi', rent: 8500, last: 5168, usual: 100, real: 5279, ai: 8279, bal: 9600 },
  { code: 'F6', unit: 'Flat 6', name: 'Vikram Rao', rent: 7000, last: 5685, usual: 110, real: 5799, secs: 9, bal: 0 },
  { code: 'F7', unit: 'Flat 7', name: 'Priya Nair', rent: 12000, last: 6302, usual: 140, real: 6448, bal: 13540 },
  { code: 'S1', unit: 'Shop 1', name: 'Arjun Mehta', rent: 15000, rate: 12, last: 6819, usual: 230, real: 7061, bal: -500 },
  { code: 'S2', unit: 'Shop 2', name: null, rent: 0, last: 7136, usual: 10, real: 7148, bal: 0 },
].map((u) => ({ rate: RATE, ai: u.real, secs: 2, ...u, state: 'todo', value: null, extra: 0, sent: false }));

let S;
function restart() {
  S = {
    units: seed(), view: 'home', at: 0, flat: null, tab: 'activity', bar: null, open: null, fixing: false, ai: true, light: false, billingDay: true, billed: false,
    recent: [
      { t: 'Rohan Shah paid', s: '12 Dec, UPI', a: 8600 },
      { t: 'Imran Khan paid', s: '9 Dec, cash', a: 7545 },
      { t: 'Asha Patil paid part', s: '4 Dec, UPI', a: 4500 },
      { t: 'November bills sent', s: '1 Dec, 8 tenants', a: null },
    ],
  };
  S.start = Object.fromEntries(S.units.map((u) => [u.code, u.bal]));
  render(true);
}

const billable = () => S.units.filter((u) => u.name);
const used = (u) => u.value - u.last;
const electricity = (u) => (u.state === 'checked' ? used(u) * u.rate : 0);
const charges = (u) => u.rent + electricity(u) + u.extra;
const hasBill = (u) => u.name && (u.state === 'checked' || u.state === 'rent');
const high = (u) => used(u) > Math.max(u.usual * 2, u.usual + 50);
const waiting = () => S.units.filter((u) => ['unchecked', 'failed', 'reading'].includes(u.state));
const today = () => (S.billingDay ? '29 Dec' : '14 Dec');
/** What was owed before this bill, frozen once it is sent. */
const dues = (u) => (u.sent ? u.duesAtSend : u.bal);
const first = (u) => u.name.split(' ')[0];

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  home: svg('<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>'),
  bills: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8h5M9.5 12h5"/>'),
  flats: svg('<path d="M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17M3 21h18M9 7.500h1.500M13.500 7.500H15M9 12h1.500M13.500 12H15M10 21v-4.500h4V21"/>'),
  phone: svg('<path d="M6 3h3l1.500 5-2 1.500a12 12 0 0 0 6 6l1.500-2 5 1.500v3a2 2 0 0 1-2.200 2A17 17 0 0 1 4 5.200 2 2 0 0 1 6 3z"/>'),
  chat: svg('<path d="M4 20l1.300-4A8 8 0 1 1 8.200 19z"/>'),
  coin: svg('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  settings: svg('<path d="M4 7h8M18 7h2M4 17h2M12 17h8"/><circle cx="15" cy="7" r="2.500"/><circle cx="9" cy="17" r="2.500"/>'),
  back: svg('<path d="M20 12H5M11 5.500L4.500 12l6.500 6.500"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  list: svg('<path d="M4 7h16M4 12h16M4 17h10"/>'),
  tick: svg('<path d="M5 12.500l4.500 4.500L19 7.500"/>'),
};
/** Settings is on every page except Settings itself and the Walk. */
const top_ = (title, { back, sub, settings = true } = {}) => `<header class="top ${back ? 'back' : ''}">
  ${back ? `<button class="icon" data-act="go" data-v="${back}" aria-label="Back">${I.back}</button>` : ''}<h1>${title}${sub ? `<small>${sub}</small>` : ''}</h1>
  ${settings ? `<button class="icon" data-act="settings" aria-label="Settings">${I.settings}</button>` : ''}</header>`;
const nav = (on) => `<nav class="nav">${[['home', 'Home'], ['bills', 'Bills'], ['flats', 'Flats']]
  .map(([v, l]) => `<button data-act="go" data-v="${v}" class="${v === on ? 'on' : ''}" ${v === on ? 'aria-current="page"' : ''}><span>${I[v]}${l}</span></button>`).join('')}</nav>`;
const code = (inner, cls = '') => `<span class="code ${cls}" aria-hidden="true">${inner}</span>`;
const row = (title, sub, right = '', act = '', left = '') => `<${act ? `button ${act}` : 'div'} class="row">${left}<span class="who"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${right}</${act ? 'button' : 'div'}>`;
const amt = (text, cls = '') => `<span class="amt ${cls}">${text}</span>`;

/* ---------- Home ---------- */
const job = (h, p, b, v) => `<section class="next"><div><h2>${h}</h2><p>${p}</p></div><button class="btn" data-act="go" data-v="${v}">${b}</button></section>`;
function nextJob() {
  if (!S.billingDay) return '';
  const done = S.units.filter((u) => u.state !== 'todo').length;
  const left = billable().filter((u) => hasBill(u) && !u.sent).length;
  const later = billable().filter((u) => u.state === 'later');
  if (S.billed && left) return job(`${plural(left, 'bill')} ready to send`, 'December 2026', 'Send bills', 'send');
  if (S.billed && later.length) return job(`${later.map((u) => u.unit).join(', ')} still to read`, 'Its December bill is waiting', 'Read meter', 'walk');
  if (S.billed) return '';
  return done ? job('December meters', `${done} of 9 done`, 'Continue', 'walk') : job('Time for December bills', '9 meters to read', 'Start', 'walk');
}

function home() {
  const owing = billable().filter((u) => u.bal > 0);
  const all = billable().length;
  const clear = all - owing.length;
  return top_('Home', { sub: S.billingDay ? 'Tuesday, 29 December' : 'Monday, 14 December' }) + `<main class="page">
    ${nextJob()}
    <section><div class="split end"><div><p class="soft">To collect</p><p class="big">${inr(owing.reduce((s, u) => s + u.bal, 0))}</p></div><p class="soft">${clear} of ${all} paid up</p></div>
      <div class="steps" aria-hidden="true">${Array.from({ length: all }, (_, i) => `<i class="${i < clear ? 'full' : ''}"></i>`).join('')}</div></section>
    <div style="margin-top:10px">${owing.length ? owing.map((u) => `<div class="row">${code(u.code)}<button class="who" data-act="flat" data-v="${u.code}"><b>${u.name}</b><small>Last paid ${book(u).find((r) => r.p).d.split(',')[0]}</small></button>${amt(inr(u.bal))}<button class="chip" data-act="paid" data-v="${u.code}" aria-label="Got paid by ${u.name}">Got paid</button></div>`).join('') : '<p class="soft" style="padding:14px 0">Everyone has paid.</p>'}</div>
    <h2 class="head">Recent</h2>
    <div>${S.recent.slice(0, 5).map((r) => row(r.t, r.s, r.a ? amt(`+${inr(r.a)}`, 'paid') : '', '', r.a ? code(I.coin, 'in') : code(I.bills))).join('')}</div>
  </main>` + nav('home');
}

/* ---------- Walk ---------- */
const WORD = { todo: 'Not read yet', reading: 'Reading the photo', unchecked: 'Needs checking', failed: 'Needs typing', later: 'Come back later', rent: 'Rent only', ignored: 'Ignored this month' };
const digits = (v) => { const s = String(v); return `${s.length < 5 ? `<i>${'0'.repeat(5 - s.length)}</i>` : ''}${s}`; };
const meter = (u) => `<div class="meter ${u.ai === null ? 'blur' : ''}"><div>${String(u.real).padStart(5, '0')}</div>kWh</div>`;

function walk() {
  const u = S.units[S.at];
  const top = `<div class="bar" aria-hidden="true">${S.units.map((x, i) => `<i class="s-${x.state} ${i === S.at ? 'on' : ''}"></i>`).join('')}</div>
    <div class="walk-top"><button class="icon" data-act="go" data-v="home" aria-label="Close and continue later">${I.close}</button>
    <div><b>${u ? u.unit : 'December meters'}</b><small>${u ? (u.name ?? 'Vacant') : `${S.units.filter((x) => x.state === 'checked').length} of ${S.units.length} read`}</small></div>
    ${u ? `<button class="chip" data-act="jump" data-v="${S.units.length}" aria-label="All meters">${S.at + 1} of ${S.units.length} ${I.list}</button>` : ''}</div>`;
  if (!u) return `<div class="walk">${top}${finish()}</div>`;

  if (['todo', 'later', 'rent', 'ignored'].includes(u.state)) {
    return `<div class="walk">${top}<div class="cam">${meter(u)}<div class="frame"></div><p class="hint">Last month ${u.last}</p></div>
      <div class="shoot"><div><button class="chip" data-act="light" aria-pressed="${S.light}">Light ${S.light ? 'on' : 'off'}</button></div><button class="shutter" data-act="shoot" aria-label="Take photo"></button><div><button class="chip" data-act="ai" aria-pressed="${S.ai}">AI ${S.ai ? 'on' : 'off'}</button><button class="chip" data-act="skip">Skip</button></div></div></div>`;
  }

  const v = u.value;
  const lower = v !== null && v < u.last;
  const odd = v !== null && !lower && high(u);
  const typing = S.fixing || u.state === 'failed';
  const reading = u.state === 'reading' && !S.fixing;
  let note = '';
  if (v === null && !reading) note = `<p class="soft">${S.ai ? 'Couldn’t read this one. Type the number.' : 'Type the number on the meter.'}</p>`;
  else if (lower) note = `<p class="warn" role="alert">Lower than last month’s ${u.last}. Check it, or was the meter replaced?</p>`;
  else if (odd) note = `<p class="warn" role="alert">${num(used(u))} units is far above the usual ${u.usual}.</p>`;
  const side = reading ? '<p class="right soft" role="status">Reading<br>the photo</p>'
    : v === null || lower ? `<p class="right soft">Last month<br>${u.last}</p>`
    : `<p class="right"><b style="font-weight:600">${num(used(u))} units</b><br><span class="soft">${u.name ? inr(used(u) * u.rate) : `last month ${u.last}`}</span></p>`;

  const pad = typing ? `<div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'Clear', 0, '⌫'].map((k) => `<button data-act="key" data-v="${k}" ${k === '⌫' ? 'aria-label="Delete"' : ''} ${k === 'Clear' ? 'style="font-size:15px"' : ''}>${k}</button>`).join('')}</div>` : '';
  const buttons = reading
    ? '<button class="btn quiet" data-act="retake">Retake</button><button class="btn quiet" data-act="fix">Type</button><button class="btn" data-act="next">Check later</button>'
    : `<button class="btn quiet" data-act="retake">Retake</button>${typing ? '<button class="btn quiet" data-act="skip">Skip</button>' : '<button class="btn quiet" data-act="fix">Edit</button>'}<button class="btn" data-act="confirm" ${v === null || lower ? 'disabled' : ''}>${odd ? 'It’s correct' : 'Confirm'}</button>`;
  return `<div class="walk">${top}<div class="cam">${meter(u)}</div>
    <div class="check"><div class="split">${reading ? '<div class="value wait"></div>' : `<p class="value">${v === null ? '<i>00000</i>' : digits(v)}</p>`}${side}</div>${note}${pad}<div class="acts">${buttons}</div></div></div>`;
}

function finish() {
  const todo = S.units.filter((u) => u.state === 'todo');
  const wait = waiting();
  const block = todo.length + wait.length;
  const ready = billable().filter(hasBill).length;
  return `<div class="page">${S.units.map((u, i) => row(u.name ?? 'Vacant', u.state === 'checked' ? `${u.last} to ${u.value}` : WORD[u.state], amt(u.state === 'checked' ? `${used(u)} units` : ''), `data-act="jump" data-v="${i}"`, code(u.code))).join('')}</div>
    <div class="foot">${block ? `<button class="btn" data-act="resume">${wait.length && !todo.length ? `Check ${plural(wait.length, 'reading')}` : 'Continue'}</button>`
    : `<button class="btn" data-act="generate" ${ready ? '' : 'disabled'}>Generate ${plural(ready, 'bill')}</button>`}</div>`;
}

/** Next meter that still needs a photo; otherwise the summary. */
function advance() {
  S.fixing = false;
  const n = S.units.length;
  const order = Array.from({ length: n }, (_, k) => (S.at + 1 + k) % n);
  S.at = order.find((i) => S.units[i].state === 'todo') ?? n;
  render(true);
}

/* ---------- Bills ---------- */
function bills() {
  const history = `<h2 class="head">Earlier</h2><div>${[['November', 82413], ['October', 81720], ['September', 83105], ['August', 84960]].map(([m, a]) => row(m, '8 bills', amt(inr(a)), 'data-act="soon"')).join('')}</div>`;
  if (!S.billed) return top_('Bills', { sub: '2026' }) + `<main class="page">${nextJob() || job('December isn’t billed yet', 'You can start early if you like', 'Start', 'walk')}${history}</main>` + nav('bills');

  const made = billable().filter(hasBill);
  const left = made.filter((u) => !u.sent).length;
  const line = (u) => {
    const name = (sub, cls = '') => `${code(u.code)}<span><b>${first(u)}</b><small class="${cls}">${sub}</small></span>`;
    const open = `<button class="cols" data-act="open" data-v="${u.code}" aria-expanded="${S.open === u.code}">`;
    if (!hasBill(u)) return `${open}${name(u.unit)}<span class="wide">${u.state === 'later' ? 'Waiting for reading' : 'Ignored this month'}</span></button>`;
    return `${open}${name(u.sent ? 'Sent' : u.state === 'rent' ? 'Rent only' : `${used(u)} units`, u.sent ? 'paid' : '')}<span>${u.state === 'rent' ? '–' : num(electricity(u))}</span><span>${num(u.rent)}</span><strong>${num(charges(u))}</strong></button>`;
  };
  const ln = (a, b, cls = '') => `<div class="line ${cls}"><span>${a}</span><span>${b}</span></div>`;
  const detail = (u) => {
    if (u.state === 'later') return `<div class="pair"><button class="btn" data-act="readnow" data-v="${u.code}">Read now</button><button class="btn text" data-act="ignore" data-v="${u.code}">Ignore month</button></div>`;
    if (u.state === 'ignored') return '<p class="soft">December’s rent goes on January’s bill, and January’s reading covers both months.</p>';
    return `${u.state === 'rent' ? '<p class="soft">January’s reading will cover this month’s electricity.</p>' : ln(`${u.last} to ${u.value}`, `${used(u)} × ₹${u.rate}`)}
      ${u.sent ? ln('Rent', inr(u.rent)) : `<label class="line">Rent <input data-edit="rent" data-v="${u.code}" inputmode="numeric" value="${u.rent}"></label><label class="line">Extra charge <input data-edit="extra" data-v="${u.code}" inputmode="numeric" value="${u.extra || ''}" placeholder="0"></label>`}
      ${dues(u) ? ln(dues(u) > 0 ? 'Previous dues' : 'Paid in advance', inr(dues(u))) : ''}${ln('To pay', inr(charges(u) + dues(u)), 'total')}`;
  };
  const sum = (f) => made.reduce((s, u) => s + f(u), 0);
  return top_('December bills', { sub: left ? `${left} of ${made.length} to send` : 'All sent' }) + `<main class="page">
    <div class="split end"><div><p class="soft">Billed</p><p class="big">${inr(sum(charges))}</p></div><p class="right soft">Rent ${inr(sum((u) => u.rent))}<br>Electricity ${inr(sum(electricity))}</p></div>
    <div class="cols label"><span></span><span>Tenant</span><span>Electricity</span><span>Rent</span><span>Total</span></div>
    ${billable().map((u) => line(u) + (S.open === u.code ? `<div class="open">${detail(u)}</div>` : '')).join('')}${left ? '' : history}</main>
    ${left ? `<div class="foot"><button class="btn" data-act="go" data-v="send">Send ${plural(left, 'bill')}</button></div>` : ''}` + nav('bills');
}

function send() {
  const made = billable().filter(hasBill);
  const u = made.find((x) => !x.sent);
  if (!u) return top_('December bills', { back: 'bills' }) + `<main class="page"><div class="result"><div class="tick">${I.tick}</div><div><h2 style="font-size:18px;font-weight:600">All ${made.length} bills sent</h2><p class="soft">${inr(made.reduce((s, x) => s + charges(x), 0))} billed</p></div></div>
    <div>${made.map((x) => row(x.name, 'Sent', `${amt(inr(charges(x)))}<button class="chip" data-act="unsend" data-v="${x.code}" aria-label="Mark ${x.name} as not sent">Undo</button>`, '', code(x.code))).join('')}</div></main><div class="foot"><button class="btn" data-act="go" data-v="home">Done</button></div>`;
  const total = Math.max(charges(u) + dues(u), 0);
  const msg = `Hello ${u.name},\n\nYour bill for December 2026 (${u.unit})\n\n${u.state === 'rent' ? 'Electricity: meter not read this month. It will be added to your next bill.' : `Electricity: ${u.last} to ${u.value}\n${used(u)} units × ₹${u.rate} = ${inr(electricity(u))}`}\nRent: ${inr(u.rent)}${u.extra ? `\nExtra charge: ${inr(u.extra)}` : ''}${dues(u) ? `\n${dues(u) > 0 ? 'Previous dues' : 'Paid in advance'}: ${inr(dues(u))}` : ''}\n\nTotal to pay: ${inr(total)}\n\nPay: house.pages.dev/pay`;
  return top_(u.name, { back: 'bills', sub: `${u.unit}, bill ${made.filter((x) => x.sent).length + 1} of ${made.length}` }) + `<main class="page"><p class="big" style="margin-bottom:12px">${inr(total)}</p><div class="msg">${msg}</div></main>
    <div class="foot"><button class="btn" data-act="sent" data-v="${u.code}">Send on WhatsApp</button></div>`;
}

/* ---------- Flats ---------- */
const flats = () => {
  const owing = billable().filter((u) => u.bal > 0).length;
  const tile = (u) => `<button class="flat ${!u.name ? 'vacant' : u.bal > 0 ? 'owes' : ''}" data-act="flat" data-v="${u.code}"><span>${u.unit}<i aria-hidden="true"></i></span><small>${u.name ?? 'Vacant'}</small><strong class="${u.name && u.bal <= 0 ? 'paid' : ''}">${!u.name ? 'Add' : u.bal > 0 ? inr(u.bal) : u.bal < 0 ? `+${inr(-u.bal)}` : 'Paid'}</strong></button>`;
  const units = billable().reduce((s, u) => s + u.usual, 0);
  return top_('Flats', { sub: `${owing} owing, ${billable().length - owing} paid, 1 vacant` }) + `<main class="page"><div class="grid">${S.units.map(tile).join('')}</div>
    <h2 class="head">Building</h2><div class="info">${info('Rent each month', inr(billable().reduce((s, u) => s + u.rent, 0)))}${info('Units in November', num(units))}${info('Deposits held', '₹1,60,000')}</div>
    <button class="btn text" style="margin-top:8px" data-act="soon">Past tenants</button></main>` + nav('flats');
};
const info = (a, b) => `<div class="line"><span class="soft">${a}</span><span>${b}</span></div>`;

/** Last six months of units; December joins once its reading is checked. */
function usage(u) {
  const past = [['Jun', 24], ['Jul', 17], ['Aug', 9], ['Sep', 3], ['Oct', -6], ['Nov', 0]].map(([m, d]) => [m, Math.max(u.usual + Math.round((d * u.usual) / 110), 1)]);
  past[4][1] = u.usual - 6;
  return (u.state === 'checked' ? [...past, ['Dec', used(u)]] : past).slice(-6);
}
function meterTab(u) {
  const data = usage(u);
  const max = Math.max(...data.map((d) => d[1]));
  const on = S.bar ?? data.length - 1;
  const at = data.map((_, i) => (u.state === 'checked' ? u.value : u.last) - data.slice(i + 1).reduce((s, d) => s + d[1], 0));
  return `<div class="split end" style="padding-top:14px"><div><p class="soft">Units used in ${data[on][0]}</p><p class="big" style="font-size:24px">${num(data[on][1])}</p></div><p class="right soft">${u.name ? `${inr(data[on][1] * u.rate)} at ₹${u.rate}` : 'Your own use'}</p></div>
    <div class="chart">${data.map((d, i) => `<button class="${i === on ? 'on' : ''}" data-act="bar" data-v="${i}" aria-label="${d[0]}, ${d[1]} units"><i style="height:${Math.round((d[1] / max) * 96)}px"></i></button>`).join('')}</div>
    <div class="months" aria-hidden="true">${data.map((d) => `<span>${d[0]}</span>`).join('')}</div>
    <h2 class="head">Readings</h2><div>${data.map((d, i) => row(String(at[i]), d[0], amt(`${d[1]} units`), 'data-act="soon"')).reverse().join('')}</div>`;
}

function book(u) {
  const nov = u.rent + u.usual * u.rate;
  const oct = nov - u.rate * 6;
  const before = S.start[u.code];
  const opening = Math.max(before - nov, 0);
  const rows = [['31 Oct', 'October bill', oct, 0], ['6 Nov, UPI', 'Paid', 0, oct], ['30 Nov', 'November bill', nov, 0]];
  if (nov + opening - before) rows.push(['4 Dec, UPI', 'Paid', 0, nov + opening - before]);
  if (u.sent) rows.push(['29 Dec', 'December bill', charges(u), 0]);
  for (const p of u.pays ?? []) rows.push([`${p.d}, ${p.how}`, 'Paid', 0, p.a]);
  let bal = opening;
  return rows.map(([d, t, c, p]) => ({ d, t, c, p, bal: (bal += c - p) })).reverse();
}
function flat() {
  const u = S.units.find((x) => x.code === S.flat);
  const past = `<h2 class="head">Past tenants</h2><div>${row('Nikhil Rane', 'Feb 2022 to May 2024', '', 'data-act="soon"')}</div>`;
  if (!u.name) return top_(u.unit, { back: 'flats', sub: 'Vacant' }) + `<main class="page"><button class="btn" data-act="soon">Add tenant</button>${meterTab(u)}${past}</main>` + nav('flats');
  const body = {
    activity: () => `<div>${book(u).map((r) => row(r.t, r.d, r.p ? amt(`−${inr(r.p)}`, 'paid') : amt(inr(r.c)), '', r.p ? code(I.coin, 'in') : code(I.bills))).join('')}</div>`,
    meter: () => meterTab(u),
    details: () => `<div class="info">${info('Tenant', u.name)}${info('Rent', inr(u.rent))}${info('Electricity rate', `₹${u.rate} a unit`)}${info('Deposit held', '₹20,000')}${info('Moved in', '1 June 2024')}${info('Documents', 'Aadhaar, agreement')}</div>${past}<div class="pair" style="margin-top:16px"><button class="btn quiet" data-act="soon">Edit details</button><button class="btn quiet" data-act="soon">Move out</button></div>`,
  }[S.tab]();
  return top_(u.unit, { back: 'flats', sub: u.name }) + `<main class="page">
    <div class="split end"><div><p class="soft">${u.bal > 0 ? 'Owes' : u.bal < 0 ? 'Paid in advance' : 'Nothing owed'}</p><p class="big">${inr(Math.abs(u.bal))}</p></div>
      <div style="display:flex;gap:8px;padding-bottom:4px"><button class="chip" data-act="soon">${I.phone}Call</button><button class="chip" data-act="soon">${I.chat}Chat</button></div></div>
    <div class="pair" style="margin-top:14px"><button class="btn" data-act="paid" data-v="${u.code}">Got paid</button><button class="btn quiet" data-act="remind" data-v="${u.code}" ${u.bal > 0 ? '' : 'disabled'}>Remind</button></div>
    <div class="tabs" role="tablist">${[['activity', 'Activity'], ['meter', 'Meter'], ['details', 'Details']].map(([v, l]) => `<button role="tab" aria-selected="${S.tab === v}" data-act="tab" data-v="${v}">${l}</button>`).join('')}</div>
    ${body}</main>` + nav('flats');
}

const settings = () => top_('Settings', { back: S.from ?? 'home', settings: false }) + `<main class="page">
  ${row('Read meters with AI', 'When off, you type each number', '<span class="toggle"></span>', `role="switch" aria-checked="${S.ai}" data-act="ai"`)}
  ${[['Electricity rate', '₹11 a unit'], ['Name and UPI ID', 'owner@upi'], ['Meter order', ''], ['WhatsApp messages', ''], ['Password', '']].map(([a, b]) => row(a, b, '', 'data-act="soon"')).join('')}</main>`;

/* ---------- Sheets ---------- */
const dlg = $('#dlg');
const show = (html) => { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); };
function skipDialog(u) {
  const c = (v, t, s) => `<button class="choice" data-act="setskip" data-v="${v}"><b>${t}</b>${s}</button>`;
  show(`<h2>Skip ${u.unit}?</h2><div class="stack">
    ${c('later', 'I’ll come back', u.name ? 'Everyone else can still be billed' : 'It stays on your list')}
    ${u.name ? c('rent', 'Bill rent only', 'Electricity goes on the next bill') : ''}
    ${c('ignored', 'Ignore this month', u.name ? 'Rent goes on the next bill too' : 'The next reading covers it')}
    <button class="btn text" data-act="close">Cancel</button></div>`);
}
let pay;
function payDialog(u) {
  pay = { u, how: 'UPI' };
  show(`<h2>${u.name} paid</h2><div class="stack"><label class="money">₹<input id="amount" aria-label="Amount in rupees" inputmode="numeric" value="${Math.max(u.bal, 0) || ''}"></label>
    <div class="pair"><button class="choice on" data-act="how" data-v="UPI"><b>UPI</b></button><button class="choice" data-act="how" data-v="Cash"><b>Cash</b></button></div>
    <div class="pair" style="margin-top:6px"><button class="btn quiet" data-act="close">Cancel</button><button class="btn" data-act="savepay">Save</button></div></div>`);
}

let toastTimer;
function toast(t) {
  $('#toast').innerHTML = `<div>${t}</div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('#toast').innerHTML = ''), 2200);
}

/* ---------- Events ---------- */
const find = (code) => S.units.find((u) => u.code === code);
const go = (view) => { S.view = view; S.open = null; S.fixing = false; render(true); };
function openWalk() {
  const next = S.units.findIndex((u) => u.state === (S.billed ? 'later' : 'todo'));
  S.at = next < 0 ? S.units.length : next;
  go('walk');
}
const act = {
  go: (v) => (v === 'walk' ? openWalk() : go(v)),
  flat: (v) => { S.flat = v; S.tab = 'activity'; S.bar = null; go('flat'); },
  tab: (v) => { S.tab = v; S.bar = null; render(); },
  bar: (v) => { S.bar = +v; render(); },
  settings: () => { S.from = S.view; go('settings'); },
  jump: (v) => { S.at = +v; S.fixing = false; render(true); },
  light: () => { S.light = !S.light; render(); },
  ai: () => { S.ai = !S.ai; render(); },
  shoot: () => {
    const u = S.units[S.at];
    u.value = null;
    u.shot = (u.shot ?? 0) + 1;
    const shot = u.shot;
    u.state = S.ai ? 'reading' : 'failed';
    render();
    if (S.ai) setTimeout(() => {
      if (u.state !== 'reading' || u.shot !== shot) return;
      u.value = u.ai;
      u.state = u.ai === null ? 'failed' : 'unchecked';
      if (S.view === 'walk') render();
    }, u.secs * 1000);
  },
  retake: () => { S.units[S.at].state = 'todo'; S.units[S.at].value = null; S.fixing = false; render(); },
  fix: () => { const u = S.units[S.at]; if (u.state === 'reading') u.state = 'failed'; S.fixing = true; render(); },
  key: (k) => {
    const u = S.units[S.at];
    const s = u.value === null ? '' : String(u.value);
    const next = k === 'Clear' ? '' : k === '⌫' ? s.slice(0, -1) : (s + k).slice(0, 6);
    u.value = next === '' ? null : +next;
    render();
  },
  next: advance,
  confirm: () => { S.units[S.at].state = 'checked'; if (S.billed) go('bills'); else advance(); },
  skip: () => skipDialog(S.units[S.at]),
  setskip: (v) => { S.units[S.at].state = v; S.units[S.at].value = null; dlg.close(); if (S.billed) go('bills'); else advance(); },
  resume: () => { S.at = S.units.findIndex((u) => waiting().includes(u) || u.state === 'todo'); render(true); },
  generate: () => { S.billed = true; go('bills'); },
  open: (v) => { S.open = S.open === v ? null : v; render(); },
  readnow: (v) => { S.at = S.units.indexOf(find(v)); go('walk'); },
  ignore: (v) => { find(v).state = 'ignored'; render(); },
  sent: (v) => {
    const u = find(v);
    u.duesAtSend = u.bal;
    u.bal += charges(u);
    u.sent = true;
    const made = billable().filter(hasBill);
    if (made.every((x) => x.sent)) S.recent.unshift({ t: 'December bills sent', s: `${today()}, ${plural(made.length, 'tenant')}`, a: null });
    render(true);
  },
  unsend: (v) => { const u = find(v); u.bal -= charges(u); u.sent = false; render(true); },
  paid: (v) => payDialog(find(v)),
  how: (v) => { pay.how = v; dlg.querySelectorAll('[data-act=how]').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); },
  savepay: () => {
    const a = +$('#amount').value.replace(/\D/g, '');
    if (!a) return $('#amount').focus();
    const { u } = pay;
    const how = pay.how === 'UPI' ? 'UPI' : 'cash';
    u.bal -= a;
    (u.pays ??= []).push({ d: today(), a, how });
    S.recent.unshift({ t: `${u.name} paid${u.bal > 0 ? ' part' : ''}`, s: `${today()}, ${how}`, a });
    render();
    show(`<div class="result"><div class="tick">${I.tick}</div><div><h2>${inr(a)} received</h2><p class="soft">${u.bal > 0 ? `${first(u)} still owes ${inr(u.bal)}` : `${first(u)} is all paid up`}</p></div></div>
      <div class="pair"><button class="btn quiet" data-act="thanks">Say thanks</button><button class="btn" data-act="close">Done</button></div>`);
  },
  thanks: () => { dlg.close(); toast('The real app opens WhatsApp here'); },
  remind: () => toast('The real app opens WhatsApp here'),
  close: () => dlg.close(),
  soon: () => toast('Not part of the mock-up yet'),
  theme: () => { const r = document.documentElement; r.dataset.theme = r.dataset.theme === 'dark' ? 'light' : 'dark'; },
  day: (_v, el) => { S.billingDay = !S.billingDay; el.textContent = S.billingDay ? 'Show a normal day' : 'Show billing time'; go('home'); },
  restart,
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el) act[el.dataset.act](el.dataset.v, el);
});
document.addEventListener('change', (e) => {
  const { edit, v } = e.target.dataset;
  if (edit) { find(v)[edit] = +e.target.value.replace(/\D/g, '') || 0; render(); }
});

const views = { home, walk, bills, send, flats, flat, settings };
function render(toTop) {
  const y = toTop ? 0 : ($('.page')?.scrollTop ?? 0);
  $('#app').innerHTML = views[S.view]();
  if ($('.page')) $('.page').scrollTop = y;
}

document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
restart();
