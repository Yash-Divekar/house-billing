# House Billing: where we left off

_Last updated: 22 Dec 2026_

**Now:** the new UI (Home, Bills, Flats and the Walk) is built in the real app and the old screens are deleted. Next is the real-world test below. The approved mock-up is in `mockup/`; decisions are in `DESIGN-NOTES.md` 24 and 29 to 43. A copy of the project with the old UI is in `../House-before-new-ui.tgz`.

## In one line
A free, phone-first app that bills 9 tenants each month. You photograph each meter, the AI reads it, you confirm, and the bill (rent + electricity) goes out on WhatsApp. It also handles tenant onboarding and move-out. **The code is built and works in demo mode. The web app is on GitHub Pages; the Google backend isn't set up yet.**

## Read these first (in this order)
1. `DESIGN-NOTES.md`: every decision made so far (43 numbered). Read it before changing behaviour.
2. `GLOSSARY.md`: the agreed words (Unit, Tenancy, Bill, Balance, Settlement…). Use them in code and conversation.
3. `BUILD-PLAN.md`: architecture, Sheet layout, billing rules, milestones and risks.
4. `README.md`: run locally and go live.
5. `docs/adr/`: why a Google Sheet is the database, and why WhatsApp uses `wa.me` links.

## Status

| Area | State |
|---|---|
| Brainstorm and design | ✅ Done and confirmed |
| Billing rules (`web/src/domain`) | ✅ Done, 63 web tests pass (including sync) |
| Backend (`backend/`, Google Apps Script) | ✅ Built, 25 tests pass. **Never run on real Google** |
| Web app (`web/`) | ✅ New UI, light and dark mode. The in-app camera was only tried with Chrome's fake camera |
| UPI pay page (`web/pay/`) | ✅ Works in a browser. **Not tried with real UPI apps** |
| End-to-end in demo mode | ✅ `flows.mjs` clicks through the Walk (slow AI, unreadable, misread, all skips, replaced meter), bills, sending, payment, correction, move-in, move-out and the photo link, and checks the amounts |
| Real phone, Google, Gemini, WhatsApp | ❌ Not done yet (milestone M0) |
| Deployment | Web app: GitHub Pages. Google backend: ❌ not done |
| Git | On `main`, pushed to GitHub (`Yash-Divekar/house-billing`, public because free GitHub Pages needs it) |

## Restart in 2 minutes
Tools on this Mac: **Bun** (no Node installed). Chrome is used for UI checks.

```sh
cd ~/Desktop/Personal/House/web
bun install
bunx --bun vite --port 5199 --host 127.0.0.1
```
Open http://127.0.0.1:5199. On the login screen enter Server `mock`, any username, password `demo`. Then **Settings → Load demo data**.

### Checks
```sh
cd web && bun test src && bunx tsc --noEmit && bunx --bun vite build
cd backend && bun test && bunx tsc --noEmit -p . && bun run build
# Needs the dev server running on :5199
cd tools/ui-check && bun install && bun run flows   # both themes, about a minute; screenshots → tools/ui-check/out/
```

## Next steps (in order)
1. ✅ **Commit the work** and push it to GitHub.
2. **Deploy the backend.** Follow `backend/README.md` (clasp login → push → Script Properties `APP_USERNAME`, `APP_PASSWORD`, `GEMINI_API_KEY` → run `setup()` → deploy as web app → copy the `/exec` URL).
3. **Web app:** every push to `main` publishes it to https://yash-divekar.github.io/house-billing/. Still to do: set the repo variables `VITE_UPI_ID` and `VITE_UPI_PAYEE` (README, step 2), then paste the `/exec` URL on the login screen.
4. **M0 checks on your real phone:**
   - Does Gemini read your actual meter photos? Try 10.
   - Does the pay link open GPay/PhonePe with the amount filled in? Some apps block link payments to personal UPI IDs; the UPI ID and QR code are the fallback.
   - Does "Send" open the right WhatsApp chat from the installed app, on Android and iPhone?
   - Does Add to Home Screen work, does the camera open inside the Walk, and does the Light button work? (The in-app camera needs https. Without it the round button opens the phone's camera app.)
5. **Go live.** Add your 9 Units in Settings, then open each flat and add its tenant with their last reading. Set **First month to bill** to the month the app starts billing, and add what they **owe today**. Run the first month alongside your notebook.

## Known gaps / ideas parked
- The **AI model name** defaults to `gemini-flash-latest`. Change it in the Script Property `GEMINI_MODEL` if Google renames it.
- **Login lockout** after 5 wrong passwords applies to everyone for 15 minutes, because Apps Script can't see IP addresses.
- **Backlog after V1:** Google sign-in, comparing the main meter with the submeters, yearly rent receipts (HRA), ITR income summary, rent-increase schedule, agreement expiry reminders, complaint log, vacancy report. See `BUILD-PLAN.md` §10.

## Where things live
```
shared/        data model, Sheet schema, API contract, default message templates (used by both sides)
web/src/domain billing rules: pure functions + tests (billing.ts, compose.ts, walk.ts, messages.ts)
web/src/api    API client, in-browser mock server, offline store/sync, shared actions
web/src/ui     design system (components.tsx, icons.tsx, Capture.tsx = camera and number check, styles in src/styles.css)
web/src/screens one file per screen
web/pay/       static UPI redirect page for tenants
backend/src    Apps Script: main.ts (routing), auth.ts, sheet.ts, drive.ts, gemini.ts
tools/ui-check headless-Chrome screenshot + flow scripts (demo mode)
```

## Lessons learned while building (avoid repeating)
- **Preact 11 doesn't add `px` to numeric style values.** Always write `` `${n}px` ``.
- Screens are **keyed by route** in `main.tsx`, so every page gets fresh state. Don't remove this: it once let one move-out overwrite another tenant's records.
- The store's sync guard is released in `.finally()`. Releasing it inside the async body once left syncing stuck forever.
- In move-out, the **Final Bill month is frozen** when the screen opens. Recomputing it after saving gave the wrong refund.
