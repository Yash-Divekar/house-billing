// Clicks through the whole app in demo mode with Chrome's fake camera, checking amounts and saving screenshots.
// Usage: bun flows.mjs [light|dark] [width] [height]   (needs the dev server: cd web && bun run dev --port 5199)
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const [scheme = 'light', width = '390', height = '780'] = process.argv.slice(2);
const base = 'http://127.0.0.1:5199/';
const out = `${import.meta.dirname}/out/${scheme}-${width}`;
mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-first-run'],
});
await browser.defaultBrowserContext().overridePermissions(new URL(base).origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write', 'camera']);
const page = await browser.newPage();
await page.setViewport({ width: +width, height: +height, hasTouch: true });
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.evaluateOnNewDocument(() => {
  window.__wa = [];
  window.open = (u) => (window.__wa.push(u), null);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0;
function same(what, got, want) {
  checks++;
  if (JSON.stringify(got) !== JSON.stringify(want)) errors.push(`${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
}
const has = async (what, text) => {
  checks++;
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 3000 }, text).catch(async () => {
    errors.push(`${what}: "${text}" is not on the page, which says: ${(await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 260)}`);
  });
};
/** Screenshot, and make sure nothing sticks out sideways. */
const shot = async (name) => {
  await sleep(350);
  const wide = await page.evaluate(() => [...document.querySelectorAll('#app *, dialog *')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width && r.right > innerWidth + 1 && !e.closest('.chips.scroll') && !e.closest('.cam');
  }).slice(0, 3).map((e) => `${e.className || e.tagName} ${e.textContent.slice(0, 20)}`));
  if (wide.length) errors.push(`${name} overflows: ${wide.join(' | ')}`);
  await page.screenshot({ path: `${out}/${name}.png` });
};
/** Tap the last visible match, so an open sheet wins over the page behind it. */
const tap = async (text) => {
  for (let i = 0; i < 30; i++) {
    const done = await page.evaluate((t) => {
      const root = document.querySelector('dialog[open]') ?? document;
      const all = [...root.querySelectorAll('button, a')].filter((b) => !b.disabled);
      const el = all.find((b) => b.getAttribute('aria-label') === t || b.innerText.trim() === t) ?? all.find((b) => b.innerText.includes(t));
      el?.click();
      return !!el;
    }, text);
    if (done) return sleep(120);
    await sleep(100);
  }
  await page.screenshot({ path: `${out}/failed.png` });
  throw new Error(`Nothing to tap: ${text}. Errors so far: ${errors.join('; ')}`);
};
const fill = async (label, value, event = 'input') => {
  const ok = await page.evaluate((l, v, ev) => {
    const root = document.querySelector('dialog[open]') ?? document;
    const input = [...root.querySelectorAll('label')].find((x) => x.innerText.trim().startsWith(l))?.querySelector('input') ?? root.querySelector(`[aria-label="${l}"]`);
    if (!input) return false;
    input.value = v;
    input.dispatchEvent(new Event(ev, { bubbles: true }));
    return true;
  }, label, String(value), event);
  if (!ok) throw new Error(`No field: ${label}`);
  await sleep(80);
};
const type = async (n) => { for (const k of ['Clear', ...String(n)]) await tap(k); };
const open = async (hash) => { await page.evaluate((h) => (location.hash = h), hash); await sleep(350); };
const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('house.mockDb')));
const ai = (value, ms = 0) => page.evaluate((v, m) => { localStorage.setItem('house.mockAi', v ?? ''); localStorage.setItem('house.mockAiMs', m); }, value, ms);
const lastMessage = () => page.evaluate(() => decodeURIComponent(window.__wa.at(-1).split('text=')[1]));
const camera = () => page.waitForSelector('.frame', { timeout: 8000 });
const snap = async (value, ms) => { await camera(); await ai(value, ms); await tap('Take photo'); };

// ---------- Start clean ----------
await page.goto(base, { waitUntil: 'networkidle0' });
await page.evaluate(async () => {
  localStorage.clear();
  await new Promise((r) => { const q = indexedDB.deleteDatabase('keyval-store'); q.onsuccess = q.onerror = q.onblocked = r; });
});
await page.reload({ waitUntil: 'networkidle0' });
await fill('Server', 'mock');
await fill('Username', 'me');
await fill('Password', 'demo');
await shot('01-login');
await tap('Log in');
await has('login', 'Add your flats');
await shot('02-home-empty');
await open('/settings');
await tap('Load demo data');
await sleep(1200);
await shot('03-settings');
await open('/');
await shot('04-home');
await has('home', '4 of 8 paid up');
await has('home', '₹38,610');

// ---------- The Walk ----------
let d = await data();
const last = d.Units.map((u) => Math.max(...d.Readings.filter((r) => r.unit_id === u.id).map((r) => r.value)));
await tap('Start');
await camera();
await shot('05-walk-camera');
await snap(last[0] + 125);
await has('AI number', '125 units');
await shot('06-walk-check');
await tap('Confirm');
// Flat 2: slow AI, so move on and check it at the end.
await snap(last[1] + 104, 2500);
await shot('07-walk-reading');
await tap('Check later');
// Flat 3: AI can't read it.
await snap(null);
await shot('08-walk-typing');
await type(last[2] - 5);
await has('lower', 'Lower than the last reading');
await shot('09-walk-lower');
await type(last[2] + 150);
await tap('Confirm');
// Flat 4: rent only. Flat 5: misread, far too high.
await camera();
await tap('Skip');
await shot('10-walk-skip');
await tap('Bill rent only');
await snap(last[4] + 3000);
await has('high', 'far above the usual');
await tap('Edit');
await type(last[4] + 111);
await tap('Confirm');
// Closing and reloading keeps everything, including the unchecked number of Flat 2.
await tap('Close');
await page.reload({ waitUntil: 'networkidle0' });
await has('home', '4 of 9 done');
await shot('11-home-continue');
await tap('Continue');
// Flat 6: later. Flat 7: ignored. Shop 1: AI off, typed under the photo.
await camera();
await tap('Skip');
await tap('come back');
await camera();
await tap('Skip');
await tap('Ignore this month');
await camera();
await tap('AI on');
await tap('Take photo');
await sleep(300);
await type(last[7] + 242);
await tap('Confirm');
await camera();
await tap('AI off');
// Shop 2 (vacant): the meter was replaced.
await tap('Skip');
await tap('The meter was replaced');
await snap(last[8] + 4);
await has('swap', 'Old meter');
await tap('Confirm');
await snap(10);
await has('swap', 'New meter');
await tap('Confirm');
await snap(18);
await has('new meter', '8 units');
await tap('Confirm');
// Only Flat 2 is left to check.
await has('unchecked comes up last', 'Flat 2');
await has('unchecked comes up last', '104 units');
await tap('Confirm');
await shot('12-walk-list');
await has('replaced meter', '12 units');
await tap('Generate 6 bills');
await sleep(400);

// ---------- Bills ----------
d = await data();
const bill = (name) => {
  const t = d.Tenancies.find((x) => x.tenant_id === d.Tenants.find((p) => p.name.startsWith(name)).id);
  return d.Bills.filter((b) => b.tenancy_id === t.id).sort((a, b) => a.billing_month.localeCompare(b.billing_month)).at(-1);
};
same('Asha bill', [bill('Asha').units, bill('Asha').charges_total], [125, 8000 + 125 * 11]);
same('Imran rent only', [bill('Imran').units, bill('Imran').charges_total], [0, 6500]);
same('Arjun at ₹12', bill('Arjun').charges_total, 15000 + 242 * 12);
await shot('13-bills');
await tap('Asha');
await fill('Extra charge', 350, 'change');
await sleep(250);
await has('extra', '₹14,545'); // 9,375 + 350 + 4,820 still owed
await shot('14-bill-open');
await tap('Asha');
await tap('Priya');
await shot('15-bill-ignored');
await tap('Priya');
await tap('Vikram');
await tap('Read now');
await snap(last[5] + 114);
await tap('Confirm');
await sleep(400);
d = await data();
same('late reading makes the bill', bill('Vikram').units, 114);
await tap('Send 7 bills');
await shot('16-send');
await has('send', 'Extra charge: ₹350');
for (let i = 0; i < 7; i++) { await tap('Send on WhatsApp'); await sleep(200); }
await has('all sent', 'All 7 bills sent');
await shot('17-sent');
await tap('Done');
await shot('18-home-after');

// ---------- Payment ----------
await tap('Got paid by Asha Patil');
await shot('19-payment');
await fill('Amount in rupees', '10000');
await tap('Save');
await has('part payment', 'Asha still owes ₹4,545');
await shot('20-paid');
await tap('Say thanks');
same('thanks', (await lastMessage()).includes('Received ₹10,000'), true);

// ---------- Flats ----------
await open('/flats');
await shot('21-flats');
await tap('Flat 1');
await shot('22-flat-activity');
await tap('Meter');
await shot('23-flat-meter');
await tap(String(last[0] + 125));
await sleep(300);
same('reading photo', await page.evaluate(() => !!document.querySelector('dialog img')), true);
await tap('Close');
await tap('Details');
await tap('Add link');
await fill('Link', 'http://bad');
same('bad link refused', await page.evaluate(() => [...document.querySelectorAll('dialog button')].at(-1).disabled), true);
await fill('Link', 'https://drive.google.com/drive/folders/demo');
await shot('24-link');
await tap('Save');
await page.bringToFront();
await page.click('.row .chip.on'); // "Copy link", with a real tap: copying needs one
await has('copy', 'Link copied');
same('copied link', await page.evaluate(() => navigator.clipboard.readText()), 'https://drive.google.com/drive/folders/demo');
await shot('25-flat-details');

// ---------- Correct a sent bill ----------
await open(`/bill/${bill('Asha').id}`);
await shot('26-bill');
await fill('Meter reading', last[0] + 145);
await tap('Save correction');
await fill('Reason', 'Wrong digit');
await tap('Save');
await sleep(400);
await has('corrected', '₹4,765'); // 4,545 + 20 units
await tap('Send corrected bill');
same('corrected message', (await lastMessage()).includes('Total payable: ₹4,765'), true);

// ---------- Move in ----------
await open('/flats');
await tap('Shop 2');
await shot('27-vacant');
await tap('Add tenant');
await fill('Name', 'Kavya Desai');
await fill('WhatsApp', '98200 11223');
await fill('Rent ₹', 8200);
await fill('Deposit ₹', 25000);
await shot('28-movein');
await tap('Next: read the meter');
await snap(20);
await tap('Confirm');
await sleep(400);
await shot('29-movein-done');
await tap('Send welcome message');
same('welcome', (await lastMessage()).startsWith('Hello Kavya Desai, welcome to Shop 2'), true);
await tap('Done');
await has('new tenant', 'Kavya Desai');

// ---------- Move out: Priya's month was ignored, so its rent must be on the final bill ----------
d = await data();
const priya = d.Tenancies.find((t) => t.tenant_id === d.Tenants.find((p) => p.name === 'Priya Nair').id);
await open(`/moveout/${priya.id}`);
await tap('Next: read the meter');
await snap(last[6] + 160);
await tap('Confirm');
await fill('Rent for the days stayed ₹', 2000);
await tap('Keep from deposit');
await fill('For', 'Paint');
await fill('Amount ₹', 1200);
await tap('Add');
await shot('30-settle');
// 20,000 − 13,540 dues − 12,000 ignored rent − 2,000 rent − 160 × 11 − 1,200 = −10,500
await has('settlement', 'Tenant still owes');
await has('settlement', '₹10,500');
await tap('Finish move-out');
await sleep(400);
d = await data();
same('settlement saved', [d.Settlements[0].balance_at_exit, d.Settlements[0].refund], [29300, -10500]);
await tap('Send final bill');
same('final bill message', (await lastMessage()).includes('Total payable: ₹29,300'), true);
await tap('Send settlement');
await tap('Done');
await tap('Priya Nair');
await shot('31-past-tenant');
// Correcting the final bill later moves the refund with it.
await tap('Final bill');
await fill('Rent ₹', 2500);
await tap('Save correction');
await tap('Save');
await sleep(400);
d = await data();
same('settlement follows the correction', [d.Settlements[0].balance_at_exit, d.Settlements[0].refund], [29800, -11000]);
await open(`/past/${priya.id}`);
await tap('Send settlement');
same('settlement message', (await lastMessage()).includes('you owe ₹11,000'), true);
await tap('Got paid');
await fill('Amount in rupees', '4000');
await tap('Save');
await has('past tenant pays', 'Priya still owes ₹7,000');
await tap('Say thanks');
same('past tenant thanks', (await lastMessage()).includes('Remaining balance: ₹7,000'), true);

// ---------- The rest ----------
await open('/settings/flats');
await tap('Move Flat 2 up');
await sleep(200);
d = await data();
same('order', d.Units.sort((a, b) => a.sort_order - b.sort_order).slice(0, 2).map((u) => u.name), ['Flat 2', 'Flat 1']);
await shot('32-order');
await open('/settings/messages');
await shot('33-messages');
await open('/bills');
await shot('34-bills-after');

console.log(`${scheme} ${width}×${height}: ${checks} checks, ${errors.length ? `PROBLEMS:\n- ${errors.join('\n- ')}` : 'no problems'}`);
await browser.close();
process.exit(errors.length ? 1 : 0);
