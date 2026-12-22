# Upgrade plan: backend, features, then a new UI

_22 Dec 2026. Part 1 and the new UI are done and tested in demo mode. See "Build order" for the rest. Replaces `UI-PLAN.md`._

**Order:** make the money right → add the features worth having → design the UI from a blank page around them. The UI comes last because features decide which screens exist.

**Keep:** Google Sheet + Drive + Apps Script, WhatsApp links, and ₹0 running cost. For 9 Units used a few days a month, a "real" database adds cost or upkeep and takes away your ability to open the Sheet and look. The problems below are in our code, not in that choice.

---

## Part 1. Fix first ✅ Done

The table describes how things were before the fixes.

"Reproduced" means I ran the billing code and saw it. "From code" means I read it but did not run it.

| # | Problem | What you would see | Evidence | Fix |
|---|---|---|---|---|
| 1 | Retaking a meter reading after finalising does not update the bill | Message said "1000 → 1100, **900 units**, ₹16,900". Correct: 100 units, ₹8,100 | Reproduced | Recalculate the bill whenever its reading changes |
| 2 | A wrong reading on a **sent** bill can't be fixed. The app says "Open it to revise", but that screen has no reading field | No way to correct it in the app | From code | Add "Correct reading" to the revise flow |
| 3 | An amount hand-typed in the Sheet as `8,000` is silently treated as ₹0 | Bill goes out without rent | Reproduced | Accept commas. Refuse to bill from a bad cell and say which one |
| 4 | A bill sent after a part-payment still asks for the full amount | Asked ₹16,900 when ₹11,900 was due | Reproduced | Work out dues and pay link at the moment of sending |
| 5 | A reading with an extra digit passes without warning; only *lower* readings are checked | Bill for thousands of extra units | From code | Warn when usage is far above that Unit's normal |
| 6 | Move-out saves in 6 separate steps | If the phone dies midway: final bill saved, tenant still active, possible second final bill | From code | One "save all together" backend call |
| 7 | Returning from WhatsApp reloads data, and can overwrite a change made during the reload | A "Sent" mark or payment briefly disappears | From code | Re-apply unsent changes on top of what was loaded |
| 8 | Logging out deletes changes not yet uploaded | Lost readings or payments | From code | Upload first; warn if that fails |
| 9 | The pay page trusts the UPI ID in its link | Someone could send your tenants a link on *your* site that pays *them* | From code | Fix your UPI ID into the page itself |
| 10 | Changing the password does not log out other phones | A lost phone keeps access for up to 30 days | From code | End all other sessions |
| 11 | Dates use London time | A payment entered at 2 am is dated the day before | Reproduced | Use the phone's local date |

Covered by the web and backend tests, plus the retake, correction and high-reading steps in `tools/ui-check/flows.mjs`.

---

## Part 2. Features

### Build these

| Feature | Why it earns its place | How, at ₹0 |
|---|---|---|
| **Walk mode** | Photograph all 9 meters in one walk, then check the numbers sitting down. Today you wait for the AI at each meter, and a photo taken with no signal is never read by the AI | Photos queue on the phone; the AI reads them when there is signal |
| **"I have paid" button** on the pay page | Tenant taps it, and WhatsApp opens to you with the amount filled in. You confirm with one tap in the app | Another `wa.me` link |
| **Automatic backup** | A dated copy of the Sheet every month. Today you rely on version history alone | Apps Script timer |
| **Rent changes and agreement dates** | Set "₹7,500 from April" once, and be told before an agreement ends | New columns, plus a notice on Home |
| **Rent receipts** | Tenants need them for HRA claims | Printable page → save as PDF → share |
| **Year view** | Rent, electricity, other charges and dues by month, for your tax return | Calculated from existing data |

### Try before deciding

| Feature | The catch |
|---|---|
| **Main meter check** | Compare the electricity board bill with the total of your submeters. Shows pump and stair-light use, and whether ₹11 a unit covers your cost. Needs one extra entry per cycle |

### Later, if needed

- **Repeating charges** (water, maintenance): none today. Extra Charges on a single bill already work, and a repeating version only needs one new tab.
- **Spotting payments from bank emails:** skipped for now, though the bank does send them.

### Leave out

- **Tenant logins:** more to secure and support, and WhatsApp already reaches them.
- **Fully automatic WhatsApp:** costs money, or risks a ban on your number.
- **Payment gateway:** takes fees and needs business registration.
- **Complaint log, charts, multiple buildings:** no clear need at 9 Units.

---

## Part 3. Backend changes

1. ✅ **`commit` call:** several tables saved in one request under one lock. Used by move-out, onboarding and bill revisions (fix 6).
2. ✅ **Checked reads:** numbers are checked when the Sheet is loaded, and bad cells are reported by tab, row and column (fix 3).
3. **`readMeter` call:** reads a photo already in Drive, so Walk mode and retries need no second upload. Uses the Gemini → Groq fallback already built.
4. **Timer:** one monthly job for the backup.
5. **Data additions:** rent changes and agreement end date. Added as new columns and tabs, so existing data stays valid.

---

## Part 4. The new UI, from a blank page

> **Decided on 22 Dec 2026:** none of the three looks below. A simple, premium look was chosen after a Register mock-up was rejected. Details are in `DESIGN-NOTES.md`, decisions 24 and 29 to 42; they win over anything below.

Designed after Parts 1 to 3 are agreed. The current styles and components are **replaced, not restyled**.

**No iPhone look.** That rules out: large collapsing titles, grouped white cards on grey, coloured rounded icon squares, chevron rows, frosted bars, pill switches, blue text buttons, bottom sheets with "Done", and the system font.

**Three jobs, and everything is built around them:**

| Job | Where you are | What the screen needs |
|---|---|---|
| **Walk** | On the stairs, one hand, poor light | Full-screen camera, Unit name, next |
| **Desk** | Sitting, checking money | All 9 Units in one table: reading, units, rent, total, status |
| **Door** | A tenant just paid or is asking | Find the tenant, see the balance, record it in two taps |

**Three different directions to mock up,** each showing the same screens (Home, Walk, Desk):

- **A. Register:** the paper rent register, made digital. Ruled rows, strong columns, stamped PAID marks. Dense and calm.
- **B. Building:** your actual building as the home screen. Floors and doors, each door showing paid, owing or vacant.
- **C. Meter:** bold and industrial, like a meter dial. Huge digits, high contrast, one task per screen.

My pick is **A for Desk with C's full-screen style for Walk**, but choose from the mock-ups, not from this description.

---

## Build order

1. ✅ **Money fixes** (Part 1), with the backend pieces they need.
2. **Real-world test:** deploy, then try your own meter photos, UPI apps and WhatsApp. This has never been done, and a surprise here could change the design.
3. ✅ **UI mock-up:** in `mockup/`, approved.
4. ✅ **New UI,** with the Walk and a photos link for each flat.
5. **Not being built for now** (decided 22 Dec 2026): "I have paid", backup, rent changes, receipts, year view.

## Decided on 22 Dec 2026

1. No monthly charges besides rent and electricity. Keep room to add them later.
2. No reading of bank emails for now.
3. The Landlord is the only user, so one login is enough.
