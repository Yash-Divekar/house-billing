# House Billing: Design Notes (brainstorm, no code yet)

Terms are defined in [GLOSSARY.md](./GLOSSARY.md).

## Settled decisions

| # | Decision | Answer |
|---|----------|--------|
| 1 | Who uses the app | Landlord only. Tenants never log in. |
| 2 | Bill content | Rent + Electricity Charge + Extra Charges + Previous Dues, sent as a **Bill Template** with variables. Starting template: greeting, previous/current reading, electricity, rent, UPI pay link. |
| 3 | Unit Rate | Default ₹11/unit. Can be overridden per Tenant, and per Bill during review. |
| 4 | WhatsApp delivery | Click-to-chat link (`wa.me/<number>?text=…`) opens the tenant's chat with the message typed. Landlord taps Send. Free, no ban risk. |
| 5 | Reading capture | Camera → AI reads the number → Landlord confirms or edits → next tenant. |
| 6 | Billing period | Both rent and electricity are billed in arrears for the **Billing Month**. |
| 7 | Payments | Tracked as a **running Balance** per Tenancy: Bills add to it, Payments (entered by hand) reduce it, and overpaying leaves a Credit. The Balance carries into the next Bill as Previous Dues. |
| 8 | Hosting/data | Installable website (PWA) with a local cache. A **Google Sheet is the master record**. |
| 9 | Billing Month pick | The next month not yet billed (no skipping, no double billing). The date check (start of month → last month, end of month → this month) is a sanity warning. |
| 10 | Photos | Saved on the phone, with a compressed copy (~150 KB) backed up to Google Drive and linked from the Sheet. |
| 11 | Photo to tenant | No. Text only. The photo stays as the Landlord's evidence. |
| 12 | Meter ownership | The Submeter belongs to the **Unit**. A Tenancy links a Tenant to a Unit. Readings carry on across tenants, and Vacant units are still read each month (the Landlord's own use). |
| 13 | Partial month rent | The Landlord types it each time. No pro-rata suggestion. Electricity is always exact. |
| 14 | Move-out | Final reading → Final Bill → Deductions → Settlement against the Security Deposit → WhatsApp settlement message → archive (history kept) → Unit Vacant. |
| 15 | UPI payment | Both: an https link to a static pay page (opens the UPI app with the amount filled in, plus a QR code) and the UPI ID as plain text. |
| 16 | Lower reading | The app asks "Meter replaced?" If yes, it records the old meter's final reading and the new meter's starting reading (with photos). If not, it's a misread to fix. |
| 17 | Tenant documents | Optional. The Landlord can upload them to a Drive folder per tenant, but they're never required. |
| 18 | V1 extras | A dashboard of each tenant's Balance (Clear / Unpaid ₹X / Credit ₹X), a one-tap WhatsApp reminder for Unpaid tenants (sent whenever the Landlord chooses), and a one-tap "payment received" message. Everything else is backlog. |
| 19 | Due dates | None. No due date, no "overdue", no late fee. Status is only Unpaid or Clear, because payment timing is flexible for each tenant. |
| 20 | Fixing a sent Bill | Reopen, edit and resend as a **Revised Bill**. Every change is logged (old → new, when). |
| 21 | Rounding | Whole-number readings and units. Each line is rounded to the nearest ₹1. |
| 22 | Message templates | One editable template per message type: Bill, Revised Bill, Reminder, Payment Received, Welcome, Settlement. Every tenant gets the same wording, in one language. |
| 23 | Onboarding fields | Required: name, WhatsApp number, Unit, move-in date, opening Meter Reading + photo, Rent, Security Deposit. Optional: the tenant's own Unit Rate. Optional documents (see 17). |
| 24 | Missed readings | _Changed 22 Dec 2026._ A Unit can be **Skipped** in the Walk. Each time, the Landlord picks "I'll come back" (its Bill waits) or a **Rent-only Bill**. The other Bills can still be generated. |
| 25 | Go-live | Each of today's 9 tenants is added through onboarding with their last reading as the opening reading and their current dues or credit as the **Opening Balance**. No past history is imported. |
| 26 | Opening Balance | An optional onboarding field (dues +₹ / credit −₹), ₹0 by default. Used at go-live for current tenants. |
| 27 | Permanent rent change | Overwrite the Tenancy's Rent. It applies from the next Bill made. No separate rent history; past Bills already keep the rent they used. |
| 28 | Login | Username + password on an unlisted ("secret") app link. The password is stored only as a hash on the backend. Google sign-in comes later. |
| 29 | AI wait on the Walk | The reading appears on the same screen when ready, but the Landlord can move on. Unchecked readings are collected at the end, and Bills need every reading checked. |
| 30 | Billing banner | Home shows it from the last 3 days of the month until that month is billed. |
| 31 | Home focus | Who still owes, with a "Got paid" button for each. Recent activity below. |
| 32 | After the Walk | Generate bills → check all in one table → send one by one. |
| 33 | Look | Simple and premium, but compact: small type and buttons, fine lines, useful detail on each screen, one typeface (Geist), near-black with a hint of green, colour only where it means something, few words. The Walk is a dark full-screen camera. No iPhone style. _A paper-register look with ruled lines and stamps was tried on 22 Dec 2026 and rejected as tacky._ Built for Android first. |
| 34 | Never billed | A Bill still waiting shows a notice on Home. The Landlord can **Ignore** the month; starting the next month's Walk does it automatically, with a notice. An Ignored Month's Rent is added to the next Bill as its own line, and its electricity is covered by the next reading. |
| 35 | Reading after a Rent-only Bill | If that Bill is unsent, the reading is added to it. If it was sent, the electricity goes on the next Bill. |
| 36 | AI switch | On the Walk screen and in Settings; the choice is remembered. With AI off, the photo is still kept and the reading is typed. |
| 37 | Walk order | The Landlord's own Unit order, with a list to jump to any Unit. Vacant Units are included. |
| 38 | Navigation | _Changed 22 Dec 2026._ Home, Bills, Flats. The third tab is organised by Unit, not Tenant, because Units and their meters stay while Tenants change. All Units show as one grid with their status. Settings is on every page except the Walk. |
| 39 | Flat screen | First: the current Tenant's Balance with "Got paid", Remind, Call and Chat. Then three tabs: Activity (Bills and Payments), Meter (six months of Units Consumed and the readings), Details (Tenancy, documents, past Tenants, move out). |
| 40 | Dark mode | The app follows the phone. The Walk is always dark. |
| 41 | Reminders | In the app only. No emails or push notifications. |
| 42 | Shipping | Clickable mock-up first. After approval, rebuild every screen and delete the old UI. |
| 43 | Photos and videos of a flat | Each Unit has one link to a Drive folder, added or changed at any time, with a "Copy link" button. Nothing is uploaded or sent from the app. |
| 44 | Web hosting | GitHub Pages, with a public repo. The backend address is typed at login, not built into the public site. |
| 45 | Photo size | Meter photos: at most 1024 px. Photos of Tenant Documents: at most 2000 px, so small print stays readable. PDFs are stored as they are. |

## Billing Run flow (as described)

0. **Start**: the app proposes the next unbilled Billing Month and warns if the date doesn't fit.
1. **Readings**: Unit 1 card → take photo → AI returns the reading → check it (and fix if wrong) → Confirm → Unit 2 … Unit 9. Vacant Units are read too. A reading lower than last month's asks "Meter replaced?".
2. **Review**: for each Bill, adjust that month's Rent, Unit Rate and Extra Charges → Finalise.
3. **Send**: tap Send → WhatsApp opens with the Bill Message → tap Send in WhatsApp → back to the app, where the Bill is marked Sent.

Outside the run: a **Final Bill** at move-out (for the move-out month, from the move-out reading). An incoming tenant's first Bill starts from their move-in reading. Units used between one tenant's move-out reading and the next tenant's move-in reading are the Landlord's own use.

## Proposed free stack

- **Frontend**: a mobile-first PWA (installable, works offline) on Cloudflare Pages or GitHub Pages.
- **Backend**: Google Apps Script web app. It reads and writes the Sheet, uploads photos to Drive, and calls the AI with the API key kept server-side.
- **Data**: one Google Sheet with tabs: Units, Tenants, Tenancies, Readings, Bills, BillLines, Payments, Settlements, Settings, Templates, ChangeLog.
- **AI privacy note**: on Gemini's free tier, Google may use the inputs to improve its models. Meter photos aren't sensitive, but tenant documents must never be sent to the AI.
- **AI reading**: Gemini free tier (vision), falling back to a second Gemini model and then, if a key is set, Groq's free plan. If all of them are unavailable or the photo can't be read, the Landlord types the reading by hand. The flow never blocks on the AI.
- **Security**: username/password login checked by the Apps Script, which returns a session token. The app lives at an unlisted URL. Google sign-in comes later.
- **Cost**: ₹0. At 9 tenants, Apps Script and Drive quotas are used at well under 1%.

Decision records: [0001 Sheet as master](docs/adr/0001-google-sheet-as-master-record.md), [0002 WhatsApp click-to-chat](docs/adr/0002-whatsapp-via-click-to-chat.md).

## Backlog (after V1)

**Evidence and trust**
- Photos are taken in the app only, with a timestamp overlay and no gallery uploads (stronger evidence).
- Audit log: every edit to a finalised Bill is recorded with before/after values.
- Spike alert: a reading more than 2× the tenant's 3-month average gets flagged before confirming (it may be a leak, a faulty meter, or an AI misread).

**Money**
- Dashboard: collected vs pending this month, who is overdue and by how many days, 12-month income trend.
- One-tap reminder for overdue Bills (a separate reminder template).
- One-tap "payment received" acknowledgement on WhatsApp.
- Rent increment schedule from the agreement (e.g. +5% every 11 months), with a reminder before it's due.
- Yearly rent receipts per tenant, which tenants need for HRA claims.
- Annual rental income summary for the Landlord's ITR.

**Building**
- **Main meter reconciliation**: enter the board's main bill each cycle and compare it with the sum of all submeter units, which shows common-area use (pump, stair lights) and losses.
- Optionally split common-area electricity across tenants.
- Maintenance/complaint log per Unit.
- Vacancy tracker showing rent lost to empty months.

**Tenant lifecycle**
- Agreement expiry reminder (30 days ahead) and police verification status.
- Onboarding checklist: details → documents → deposit received → opening reading + photo → welcome WhatsApp message.
- Emergency contact and number of occupants.

**Ops**
- Monthly "start Billing Run" reminder on the phone (a Google Calendar event is enough).
- The Sheet's version history is the backup, with an optional monthly CSV export to Drive.
