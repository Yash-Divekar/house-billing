// Static UPI redirect page for tenants. WhatsApp won't make upi:// links tappable,
// so the Bill Message links here (https), and this page hands off to the UPI app.
import qrcode from 'qrcode-generator';
import { upiUri } from '../src/domain/messages';

const q = new URLSearchParams(location.search);
// Who gets paid is fixed at build time. Never read it from the link: anyone could edit it to pay themselves.
const pa: string = import.meta.env.VITE_UPI_ID || (import.meta.env.DEV ? 'demo@upi' : '');
const pn: string = import.meta.env.VITE_UPI_PAYEE || '';
const am = q.get('am') ?? '';
const tn = q.get('tn') ?? '';
const root = document.getElementById('root')!;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

if (!pa) {
  root.innerHTML = '<p class="err">This page isn’t set up yet. Please pay to the UPI ID in the message.</p>';
} else {
  const uri = upiUri({ pa, pn, am, tn });
  const query = uri.slice('upi://pay?'.length);
  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const amount = Number(am) > 0 ? `₹${Number(am).toLocaleString('en-IN')}` : '';

  const qr = qrcode(0, 'M');
  qr.addData(uri);
  qr.make();

  root.innerHTML = `
    <h1>Pay ${esc(pn || pa)}</h1>
    <div class="amount">${esc(amount)}</div>
    <div class="note">${esc(tn)}</div>
    <a class="btn" href="${esc(uri)}">Pay with UPI app</a>
    ${
      isIos
        ? `<a class="btn alt" href="${esc(`tez://upi/pay?${query}`)}">Google Pay</a>
           <a class="btn alt" href="${esc(`phonepe://pay?${query}`)}">PhonePe</a>
           <a class="btn alt" href="${esc(`paytmmp://pay?${query}`)}">Paytm</a>`
        : ''
    }
    <div class="qr"><img alt="UPI QR code" src="${qr.createDataURL(6, 2)}" /></div>
    <p class="muted">Or scan this QR from another phone</p>
    <p class="muted">UPI ID</p>
    <div class="upi" id="upi">${esc(pa)}</div>
    <button class="btn alt" id="copy" style="margin-top:12px">Copy UPI ID</button>
  `;
  document.getElementById('copy')!.addEventListener('click', async (e) => {
    await navigator.clipboard?.writeText(pa).catch(() => undefined);
    (e.target as HTMLButtonElement).textContent = 'Copied ✓';
  });
  if (!isIos) setTimeout(() => (location.href = uri), 400);
}
