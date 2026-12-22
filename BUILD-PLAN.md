# House Billing: Build Plan

Built from [DESIGN-NOTES.md](./DESIGN-NOTES.md) (decisions 1–28) and [GLOSSARY.md](./GLOSSARY.md). Use glossary terms everywhere in the code: `Unit`, `Tenancy`, `MeterReading`, `UnitRate`, `Bill`, `Balance`, `Settlement` and so on.

---

## Status (2026-11-09)

- **Built:** M1–M6 (code). Billing rules, backend and UI are done and tested in demo mode: login, Units, onboarding, Billing Run (readings → review → send), editing bills, Revised Bills, payments and balances, reminders, move-out and settlement, templates, settings.
- **Still to do (needs your phone or Google account):** the M0 checks against real Google, Gemini, UPI apps and WhatsApp, deployment, and M7 go-live. See README.md.
- **Added during the build:** `Tenancy.first_billing_month`, so existing tenants start billing at go-live instead of from their original move-in month.

## 1. Architecture

```
 Phone (installable website)              Google (free, owned by the Landlord)
┌────────────────────────────┐   HTTPS   ┌─────────────────────────────┐
│ Mobile website             │──────────▶│ Apps Script web app (API)   │
│ - screens                  │  JSON     │ - login / session check     │
│ - billing rules (pure TS)  │◀──────────│ - read/write Sheet rows     │
│ - phone storage: cache +   │           │ - save photo to Drive       │
│   queue of unsent changes  │           │ - call Gemini to read meter │
│ - photo compression        │           └──────┬───────────┬──────────┘
└──────────┬─────────────────┘                  ▼           ▼
           │ wa.me link                     Google Sheet  Google Drive
           ▼                                (master)      /House/...
      WhatsApp (Landlord taps Send)
                                    Static /pay page (same host)
      Tenant taps pay link ───────▶ opens upi://pay?... and shows a QR code
```

| Piece | Choice | Why |
|---|---|---|
| Frontend | Vite + Preact + TypeScript + `vite-plugin-pwa` | Small download, installable, works offline |
| Phone storage | IndexedDB via Dexie | Data cache, queue of changes not yet synced, photos taken but not yet uploaded |
| Hosting | **GitHub Pages** (free, the repo is public) | One place for code and site. The code holds no tenant data or keys |
| Backend | Google Apps Script web app, TypeScript via `clasp` + esbuild | Free forever, no pausing, sits right next to the Sheet and Drive |
| Data | One Google Sheet (tabs in §3) | Master record (ADR 0001) |
| Photos | Google Drive folder `/House/Readings/YYYY-MM/` | ~150 KB per photo |
| Meter OCR | Gemini API free tier (model name kept in Script Properties), optional Groq backup | Free. Manual entry if it fails |
| Messaging | `https://wa.me/<91XXXXXXXXXX>?text=<encoded>` | ADR 0002 |
| Tests | Vitest for the billing rules; Playwright smoke test on a phone-sized screen | |

**Rules that matter:**
- **The Apps Script call pattern:** the API is one `doPost` endpoint. It's called with `Content-Type: text/plain` so the browser doesn't send a pre-check request (Apps Script can't answer one). The body is `{ action, token, payload }`. Deploy settings: *Execute as: Me*, *Access: Anyone*. The password check is the real protection.
- **All billing maths lives in one pure TypeScript module** (`src/domain/`) on the frontend. The backend only stores and checks data. The finished amounts are saved on each Bill row, so the Sheet always shows the real figures.
- **Writes are locked** in Apps Script (`LockService`) so a double tap can't create two rows. Every write carries a client-generated `id`, so sending the same write twice does nothing extra.
- **Secrets live in Script Properties:** `PASSWORD_HASH`, `PASSWORD_SALT`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, `DRIVE_ROOT_FOLDER_ID`, `SHEET_ID`. None of them are in the repo.

## 2. Repo layout

```
house-billing/
├── GLOSSARY.md, DESIGN-NOTES.md, BUILD-PLAN.md, docs/adr/
├── web/                       # the mobile website
│   ├── src/domain/            # pure billing rules + tests (no screen code, no network calls)
│   ├── src/api/               # API client, phone-storage cache, sync queue
│   ├── src/screens/           # one folder per screen
│   ├── src/ui/                # shared components (big buttons, cards, number keypad)
│   └── public/pay/index.html  # static UPI redirect page
└── backend/                   # Apps Script (clasp)
    ├── src/handlers/          # one file per action group
    ├── src/sheet.ts           # typed row read/write per tab
    ├── src/drive.ts, gemini.ts, auth.ts
    └── appsscript.json
```

## 3. Sheet layout (tabs and columns)

The ID columns hold random unique IDs (UUIDs). Months are written `YYYY-MM` and dates as ISO strings. Money is stored in whole rupees.

| Tab | Columns |
|---|---|
| **Settings** | key, value: `landlord_name`, `upi_id`, `default_unit_rate` (11), `pay_page_url`, `ai_reading` (on/off) |
| **Units** | id, name ("Flat 2"), sort_order, notes, media_url (photos and videos folder) (Occupied/Vacant is derived from Tenancies) |
| **Tenants** | id, name, whatsapp (E.164 without +), documents_folder_id, created_at, archived (bool) |
| **Tenancies** | id, tenant_id, unit_id, move_in_date, move_out_date, rent, unit_rate (blank = default), security_deposit, opening_balance, first_billing_month, opening_reading_id, status (Active/Ended) |
| **Readings** | id, unit_id, value, taken_at, kind (`regular`/`move_in`/`move_out`/`meter_final`/`meter_start`), photo_file_id, ai_value, ai_confidence, edited_by_landlord (bool), billing_month |
| **Bills** | id, tenancy_id, billing_month, kind (Regular/Final), prev_reading_id, curr_reading_id, units, unit_rate, electricity, rent, extras_total, charges_total, previous_dues, total_payable, status (Draft/Finalised/Sent), revision (0,1,2…), sent_at |
| **Skips** | id (`unit:month`), unit_id, tenancy_id, billing_month, kind (`later`/`rent`/`ignored`), rent (charged on the next Bill when ignored). A Rent-only Bill has the same prev and curr reading |
| **BillLines** | id, bill_id, label, amount (Extra Charges) |
| **Payments** | id, tenancy_id, amount, date, method (UPI/Cash), note |
| **Settlements** | id, tenancy_id, final_bill_id, deposit, balance_at_exit, deductions_total, refund (negative = tenant still owes), sent_at |
| **Deductions** | id, settlement_id, label, amount |
| **Templates** | id (= type: Bill/RentOnlyBill/RevisedBill/Reminder/PaymentReceived/Welcome/Settlement), body |
| **ChangeLog** | id, at, entity, entity_id, field, old, new, reason |

## 4. Billing rules (`web/src/domain`): build these test-first

Each rule is a pure function with unit tests. These carry the money logic, so test them before any screen code.

1. **Unit Rate resolution**: the Bill override, else the Tenancy's `unit_rate`, else `default_unit_rate`.
2. **Units Consumed**: `curr − prev`. With a Meter Replacement in between: `(meter_final − prev) + (curr − meter_start)`. Any part that comes out negative is an error.
3. **Electricity Charge**: `round(units × rate)`. Readings are always whole numbers.
4. **Charges total**: `rent + electricity + Σ extras`.
5. **Balance** (calculated, never stored): `opening_balance + Σ charges_total(non-draft Bills) − Σ payments`. Status is `Unpaid` if above 0, `Clear` if 0, `Credit` if below 0.
6. **Previous Dues** on a new Bill = the Balance just before that Bill. `total_payable = charges_total + previous_dues`.
7. **Next Billing Month** for a Tenancy: the month after its last Bill, or its `first_billing_month` if it has none (the move-in month for new tenants, the go-live month for existing ones). Months are never skipped or billed twice.
8. **Date check**: a Billing Run started on the 1st–15th expects last month; the 16th–31st expects this month. If that doesn't match the next Billing Month, show a warning (not a block).
9. **Reading checks**: lower than the last reading → ask "Meter replaced?" Anything else is fine (spike alert is backlog).
10. **Landlord's own use**: units between a `move_out` reading and the next `move_in` or `regular` reading on a Vacant Unit. Reported, never billed.
11. **Settlement**: `refund = deposit − balance_at_exit − Σ deductions`, where `balance_at_exit` includes the Final Bill.
12. **Template rendering**: `{variable}` substitution. Unknown variables are left visible as `{unknown}` so typos get noticed.

**Template variables:** `{name} {unit} {month} {prev_reading} {curr_reading} {units} {rate} {electricity} {rent} {extras} {extras_total} {previous_dues} {total} {balance} {pay_link} {upi_id} {payment_amount} {payment_date} {deposit} {deductions} {refund} {landlord_name} {revision}`

**Pay link:** `{pay_page_url}?am=<total>&tn=<Unit>-<Month>`. The `/pay` page builds `upi://pay?pa=<upi_id>&pn=<payee>&am=<am>&cu=INR&tn=<tn>`, redirects to it, and shows a QR code of the same link plus the UPI ID as text. `pa` and `pn` are built into the page (`VITE_UPI_ID`, `VITE_UPI_PAYEE`), never read from the link.

## 5. Milestones

Each milestone ends with something you can use on your phone.

### M0: Spikes (prove the risky parts first, about 1 day)
Throwaway tests. Don't build anything else until these pass.
- [ ] **Apps Script from the website**: a `text/plain` POST from a Cloudflare Pages site to the Apps Script `doPost` returns JSON, and a 150 KB base64 photo uploads to Drive.
- [ ] **Gemini meter reading**: test 10+ real meter photos and record accuracy and response time. Agree on the prompt: "return only the integer kWh, ignore decimals".
- [ ] **UPI link**: open the `/pay` page from a link inside WhatsApp on Android and on iOS, then test GPay, PhonePe and Paytm paying **your own personal UPI ID** with the amount filled in. *Known risk: some UPI apps limit or block link-started payments to non-merchant UPI IDs. If so, the UPI ID text and QR code become the main way to pay.*
- [ ] **WhatsApp link**: `wa.me` opens the right chat with the message typed, from the installed app, on Android and iOS, including ₹ and line breaks.

### M1: Foundation
- Repo, Vite website shell, `vite-plugin-pwa`, Cloudflare Pages deploy from `main`.
- Sheet created with every tab and its header row. Apps Script deployed with `clasp`.
- **Login**: username + password, checked against a salted SHA-256 hash in Script Properties. The backend returns a session token (stored in `CacheService`, 30-day expiry). A setup script sets the password.
- **Settings screen**: landlord name, UPI ID, payee name, default Unit Rate, pay page URL.
- **Templates screen**: edit the six templates, with a live preview using sample data.
- ✅ *Done when:* the app installs on your phone, you can log in, and settings are saved to the Sheet.

### M2: Units and onboarding
- Units list: add, rename, reorder. Status is worked out from the Tenancies.
- **Onboarding** (one form, steps on a phone screen): tenant details → Unit → move-in date, Rent, deposit, optional own Unit Rate, optional Opening Balance → opening meter photo (AI reads it, you confirm) → optional documents (upload to `/House/Tenants/<name>/`) → **Send Welcome** on WhatsApp.
- Tenants list (active / archived) and tenant detail (Tenancy, readings, bills, payments, Balance).
- **Edit tenancy**: change the Rent (decision 27: overwrite, applies to the next Bill) and the WhatsApp number. Every edit is written to ChangeLog.
- ✅ *Done when:* all 9 current tenants are entered with their real opening readings and Opening Balances (**go-live data, decision 25**).

### M3: Billing Run, step 1 (readings)
- **Start**: shows the proposed Billing Month plus any date-check warning. The run can be resumed if you leave halfway.
- **One card per Unit, in sort order, Vacant ones included**: camera → compress (max 1280 px, JPEG about 0.7) → save on the phone → upload to Drive and send to Gemini → number shown large next to the photo → edit with a number keypad → **Confirm** → next Unit.
- Gemini failure, quota exhausted or offline: go straight to typing the number. The photo upload waits in the queue and retries.
- A lower reading opens the **Meter Replacement** sheet: old meter's final reading + photo, new meter's starting reading + photo.
- Saves `ai_value` and `edited_by_landlord` for the evidence trail.
- ✅ *Done when:* a full set of 9 readings with photos is in the Sheet and Drive in under 5 minutes.

### M4: Billing Run, steps 2 and 3 (review and send)
- **Review**: one bill card per Tenancy showing prev → curr, units, rate, electricity, rent, extras, previous dues and total. You can change that month's Rent, override the Unit Rate, and add or remove Extra Charges. Then **Finalise**.
- **Send**: shows the finished Bill Message → **Send on WhatsApp** opens `wa.me` → Bill marked `Sent` with `sent_at` (you can undo if you didn't actually send). There's a "Next tenant" button.
- **Revised Bill**: reopen a sent Bill → edit → the change is logged in ChangeLog → `revision++` → resend using the RevisedBill template.
- Run summary: billed / sent count and total billed.
- ✅ *Done when:* one complete real month has been billed and sent to all tenants.

### M5: Payments and dashboard (V1 extras, decision 18)
- **Home dashboard**: one row per active Tenancy showing Unit, name, Balance and status chip (Unpaid ₹X / Clear / Credit ₹X), plus totals billed and received this month. A big **Start Billing Run** button.
- **Record Payment**: amount (prefilled with the Balance), date (today), UPI or Cash, note → then a prompt to **send Payment Received** on WhatsApp.
- **Reminder**: one tap on any Unpaid tenant opens WhatsApp with the Reminder template.
- ✅ *Done when:* the dashboard Balances match your notebook for a full month.

### M6: Offboarding
- From tenant detail → **Move out**: move-out date → final meter photo (`move_out` reading) → **Final Bill** (Rent typed by you, decision 13; electricity exact; extras) → Deductions → Settlement preview (deposit, balance, deductions, refund) → **Send Settlement** on WhatsApp → Tenancy `Ended`, Tenant archived, Unit Vacant.
- The next Billing Run reads the Vacant Unit and reports its units as the Landlord's own use.
- ✅ *Done when:* a move-out is tested end to end on a dummy tenant, then deleted.

### M7: Go-live
1. Run M1–M5 against a **copy** of the Sheet with dummy tenants.
2. Switch to the real Sheet. Onboard the 9 tenants (M2).
3. **Run alongside the notebook for 1 month**: do the real Billing Run in the app and check every Bill against your notebook figures before sending.
4. Then the app is the only record. Add a monthly Google Calendar reminder: "Start Billing Run".

## 6. Mobile-first UX rules
- One main action per screen, with a big bottom button within thumb reach.
- Amounts shown in ₹ with Indian number grouping (₹1,23,456).
- The number keypad appears automatically for readings and money fields.
- Every send is a **two-step tap** (preview, then WhatsApp), so nothing goes out by accident.
- Works on a 360 px wide screen. Tested on one cheap Android phone and one iPhone.
- If something fails while offline, show a clear "Saved on phone, will sync" message instead of an error.

## 7. Testing
- **Billing rules (`domain/`)**: Vitest. Cover every rule in §4, including meter replacement, a credit carried into the next bill, a Final Bill straight after a regular bill in the same month, a Vacant Unit between two tenancies, and template typos.
- **Backend**: a small `test()` function per handler run against a test Sheet copy.
- **End to end**: one Playwright run on a phone-sized screen covering login → onboard → Billing Run → payment → move-out, with the API mocked.

## 8. Deployment and costs

| Item | Free tier used | Cost |
|---|---|---|
| GitHub Pages | Static site, public repo | ₹0 |
| Google Apps Script | Far below the daily limits (~100 calls/month) | ₹0 |
| Google Sheet + Drive | ~15 MB of photos per year out of 15 GB | ₹0 |
| Gemini API | ~10 calls/month on the free tier | ₹0 |
| WhatsApp | Personal number, `wa.me` links | ₹0 |
| Domain | Uses `*.github.io`, no custom domain | ₹0 |

**Deploy steps** (will become a setup checklist): create the Google Sheet → `clasp create` and push → set Script Properties → run the `setPassword()` script → deploy as web app → copy the URL into the website's `.env` → connect the repo to Cloudflare Pages → open the site on the phone → Add to Home Screen.

## 9. Risks

| Risk | Impact | What we do |
|---|---|---|
| UPI apps block link-started payments to a personal UPI ID | Pay link doesn't work | Tested in M0. The UPI ID text and QR code are always in the message as backup (decision 15) |
| Gemini free tier changes or model renamed | No auto-reading | Model name kept in Script Properties. Typing the reading is a normal part of the flow, not an error path |
| Gemini free tier may use inputs for training | Privacy | Only meter photos are sent. Tenant documents are never sent to the AI |
| Apps Script responses take 1–3 s | Feels slow | Save to the phone first and sync in the background, with an "uploading" indicator |
| Someone edits a Sheet row by hand and breaks it | Wrong figures | The backend checks rows on read and the app highlights bad ones. Sheet version history allows a rollback |
| Lost phone | Data loss | Nothing is lost: the Sheet and Drive are the master record. Only photos still waiting to upload are at risk, and the app shows that count |

## 10. Backlog (after V1)
Google sign-in · reading spike alert · main meter check · rent receipts for HRA · yearly income summary for ITR · rent increase schedule · agreement expiry reminders · complaint log per Unit · vacancy report · photo timestamp overlay · monthly CSV export.
