# House Billing

A free, phone-first app for billing 9 tenants each month: meter photo → AI reads it → you confirm → bill (rent + electricity) → WhatsApp.
Includes tenant onboarding and move-out with deposit settlement.

- **Restarting? Read [HANDOFF.md](HANDOFF.md) first.**
- **Design:** [DESIGN-NOTES.md](DESIGN-NOTES.md) · [GLOSSARY.md](GLOSSARY.md) · [docs/adr/](docs/adr/) · [BUILD-PLAN.md](BUILD-PLAN.md)
- **Running cost:** ₹0. Google Sheet + Drive + Apps Script, Gemini free tier, GitHub Pages, WhatsApp `wa.me` links.

```
shared/    data model, Sheet schema, API contract, default templates (used by both sides)
web/       installable mobile web app (Vite + Preact) + /pay/ UPI page
backend/   Google Apps Script API (Sheet, Drive, Gemini)
```

## Try it now (no Google needed)

```sh
cd web && bun install && bun run dev
```
Open the URL on your phone or in a narrow browser window → Server URL `mock`, any username, password `demo` → **Settings → Load demo data**.

## Go live

1. **Backend:** follow [backend/README.md](backend/README.md). You'll end with a web app URL ending in `/exec`.
2. **Web app on GitHub Pages** (free; on a free account the repo must be public, so never commit tenant data or keys):
   1. Every push to `main` tests, builds and publishes it (`.github/workflows/deploy.yml`).
   2. Repo → *Settings* → *Secrets and variables* → *Actions* → *Variables*: `VITE_UPI_ID` = the UPI ID tenants pay to, `VITE_UPI_PAYEE` = your name as UPI apps show it. The pay page only ever pays this UPI ID; to change it, change the variable and run *Actions → Deploy* again.
   3. Open https://yash-divekar.github.io/house-billing/ on your phone → *Add to Home Screen*. On the login screen, paste your `/exec` URL as the Server (once per device; it's kept out of the public site on purpose).
3. **In the app:** Settings → your name and the same UPI ID (default rate is ₹11). Then **Flats and meter order** → add your 9 flats in walking order. In **Flats**, open each one → *Add tenant* → their details, **First month to bill**, what they **owe today**, and their last meter reading.
4. **Check before relying on it (BUILD-PLAN M0):** on your phone, verify that
   - the AI reads your real meter photos well,
   - the pay link opens GPay/PhonePe with the amount (some UPI apps limit link payments to personal UPI IDs; the UPI ID and QR are always there as a fallback),
   - "Send on WhatsApp" opens the right chat.
5. Run the first month alongside your notebook, then switch over.

## Development

```sh
cd web && bun test src && bun run typecheck && bun run build
cd backend && bun test && bun run typecheck && bun run build
```
