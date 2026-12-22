# UI redesign plan

> **Superseded** by [UPGRADE-PLAN.md](UPGRADE-PLAN.md), which starts the UI from a blank page.

_22 Dec 2026. Plan only: no UI code has changed. Based on reading the screens' code, not on user testing._

## The idea

Make the app feel like a **digital version of the landlord's notebook**: one page showing every Unit, who lives there, what they owe, and the one thing to do next. The current UI is a generic iPhone settings app with a purple banking card on top.

## What is wrong today

| # | Problem | Where |
|---|---|---|
| 1 | The same 9 rows appear on three tabs (Home, Tenants, Units) with small differences | `Home.tsx`, `Tenants.tsx`, `Units.tsx` |
| 2 | Recording a payment starts two screens in: Home → tenant → Payment | `TenancyScreen.tsx` |
| 3 | The total owed is shown twice on Home, and the biggest element is a decorative gradient | `Home.tsx`, `.hero` |
| 4 | Colour means nothing: rows carry blue, purple, orange, teal and green tiles, plus coloured initials | `Cell`, `Avatar` |
| 5 | Unit names are small grey text, though the landlord walks the building by Unit | every list |
| 6 | The meter photo is cropped and limited to 24% of screen height, so checking the AI's number is hard | `.viewfinder` |
| 7 | The keypad always fills the reading screen, even when the AI is right | `ReadingCapture.tsx` |
| 8 | A Billing Run opens on a menu of steps instead of the next step | `RunStart` |
| 9 | The review list shows only totals, so an odd reading is easy to miss | `RunReview` |

## Look

- **Colour:** neutral background, near-black text and main buttons. Colour appears only when it means something:
  - marigold = needs you now (dark text on it)
  - red = owes money
  - green = paid or done
  - WhatsApp green = opens WhatsApp, nothing else
- **Remove:** gradients, glows, coloured icon tiles, initials avatars, and frosted-glass bars.
- **Type:** system font, so nothing to download. Four sizes only: 32 (key number), 20 (heading), 17 (body), 14 (detail). Money and readings use equal-width digits, right-aligned.
- **Shape:** flat rows with thin dividers. Cards only for the current task and the bill. One corner radius (12 px).
- **Motion:** none between pages. A short tick when a reading is saved or a bill is sent.
- Light and dark mode both stay.

## Structure

Four tabs become **two**, plus a settings icon at the top right of Home:

| Now | New |
|---|---|
| Home, Tenants, Units | **Home**: one list of Units with tenant and balance |
| Billing Run, opened from a Home card | **Billing**: this month's run, and past months |
| Settings tab | Icon on Home. Also holds Past tenants, and add / rename / reorder Units |

Old links such as `#/tenants` and `#/units` keep working.

## Key screens

### 1. Home
```
 House                             ⚙
 ┌──────────────────────────────────┐
 │ November bills                   │  marigold: the one next action
 │ 4 of 9 meters read               │
 │ [ Continue readings            ] │
 └──────────────────────────────────┘
 To collect  ₹42,300     5 unpaid
 ────────────────────────────────────
 Flat 1                       ₹8,450   red
 Ramesh K.                 [Got paid]
 ────────────────────────────────────
 Flat 2                         Paid   green
 Sunita P.
 ────────────────────────────────────
 Shop 1                       Vacant
                        [Add tenant]
 ────────────────────────────────────
       Home            Billing
```
- "Got paid" opens the payment sheet with the full balance filled in, so a full payment is two taps.
- Tapping the row opens the tenant.
- When the month is finished, the action card shrinks to one line: "November: all sent".

### 2. Read meters
```
 ‹  Flat 3 · Imran S.         3 of 9
 ┌──────────────────────────────────┐
 │       whole photo, no crop       │  about 45% of the screen
 │       tap to zoom                │
 └──────────────────────────────────┘
            4 2 1 0
   last 4,085  →  125 units  ₹1,375
 [ Retake ]   [ Fix number ]
 [ Correct, next                  ]
```
- The keypad opens only on "Fix number", or by itself if the AI fails or is unsure.
- Before the photo there is one large "Take photo" button, with "Type it instead" below.
- Shows the electricity amount for occupied Units, a quick sense check.
- "Meter replaced?" stays exactly as it works now.

### 3. Review bills
```
 Review November          9 bills
 Flat 1  Ramesh K.
 125 units  ₹1,375 + rent ₹7,000     ₹8,375
 ────────────────────────────────────
 Flat 2  Sunita P.      Part month
 …
 [ Finalise 9 bills · ₹74,200     ]
```
- Each row shows its working, so a wrong reading stands out.
- Tap a row to change rent, rate or extras, then return to the same place in the list.

### 4. Send
- One tenant at a time: a preview of the WhatsApp message and a "Send to Ramesh" button.
- On returning from WhatsApp, the next tenant is ready. Sent ones collapse into a list with Undo.

### 5. Tenant
- Top: Unit, name, balance. Two main buttons: **Got paid** and **Remind**. Call and Message become small icons.
- Then one **timeline** of bills and payments, newest first, replacing the Bills / Payments / Readings switcher. Each bill opens to its meter readings and photos.
- Tenancy details, documents and Move Out go under "Details".

### 6. Everything else
Bill, Add tenant, Move Out, Settings, Templates and Login keep their steps and fields, and take the new look. The `/pay` page tenants see gets the same style.

## Must not change

- Billing rules (`web/src/domain`), backend, Sheet layout and message wording.
- Screens keyed by route in `main.tsx`, and the frozen Final Bill month in Move Out. Both fixed real bugs (see `HANDOFF.md`).
- Touch targets of at least 44 px, readable contrast, screen-reader labels, and a 360 px wide layout.

## Build order

Each step leaves a working app.

1. **Approve the look:** a mock-up of Home and Read meters, with sample data, in light and dark. Nothing else starts until you like these two.
2. **Base styles:** new colours, type and rows in `styles.css` and `components.tsx`. All screens pick them up.
3. **Home and navigation:** one Unit list, two tabs, "Got paid" shortcut, Units management moved to Settings.
4. **Billing:** read, review, send.
5. **Tenant and Bill:** timeline and details.
6. **Remaining screens** and the `/pay` page.
7. **Check:** update the `tools/ui-check` scripts, which look for today's button names and styles. Then run the web tests, both scripts, light and dark, at 360 px, and on your phone.

## Left out

Charts, themes, tablet layout, tenant login, and Hindi or Marathi. None are needed for monthly billing. Say so if you want one.
