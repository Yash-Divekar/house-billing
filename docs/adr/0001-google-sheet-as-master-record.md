# Google Sheet is the master record; photos live in Drive

The whole system must cost nothing to run, forever, for one landlord with 9 Units who uses it a few days a month. We keep all records in a Google Sheet owned by the Landlord, accessed through a Google Apps Script backend. Meter photos are saved on the phone and backed up, compressed, to Google Drive. The installable phone app is only a cache: if a phone is lost or browser storage is cleared, the Landlord just signs in again.

## Considered Options

- **Supabase free tier**: rejected. Free projects pause after 7 days without use, and this app is used monthly.
- **Firebase**: rejected. Photo storage now needs the paid Blaze plan.
- **Cloudflare D1 + R2**: rejected. R2 needs a card on file, and the Landlord can't see or fix data without the app.
- **Phone-only storage**: rejected. A lost phone means lost billing history and lost evidence.

## Consequences

- Each action takes 1–2 s. That's acceptable at this scale, and the app saves to the phone first so the screen doesn't wait.
- The Landlord can read and fix data directly in the Sheet, so the app must cope with rows edited by hand.
- The Sheet's version history acts as the backup.
