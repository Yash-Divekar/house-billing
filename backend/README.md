# House Billing: backend (Google Apps Script)

This is the free backend. It stores data in a Google Sheet you own, photos and documents in your Google Drive (`/House/...`), and reads meter photos with Gemini. The API contract is in `../shared/api.ts`.

## One-time setup

You need [Bun](https://bun.sh) and a Google account.

1. **Install the tools**
   ```sh
   cd backend
   bun install
   ```
2. **Turn on the Apps Script API** for your account: https://script.google.com/home/usersettings → *Google Apps Script API* → On.
3. **Log in to clasp** (this opens a browser):
   ```sh
   bunx clasp login
   ```
4. **Create the script project**, using `build/` as the folder that gets uploaded:
   ```sh
   mkdir -p build
   bunx clasp create --type standalone --title "House Billing API" --rootDir build
   ```
   This writes `.clasp.json` (it's gitignored; `.clasp.json.example` shows its shape). If clasp writes it inside `build/`, move it to `backend/` and keep `"rootDir": "build"`.
5. **Build and upload**:
   ```sh
   bun run push
   ```
6. **Get a free Gemini API key** at https://aistudio.google.com/apikey. Use a project **without billing turned on**, so running out of quota gives an error instead of a charge. *(Optional)* For a second provider as backup, also get a free Groq key at https://console.groq.com/keys, again without adding a card.
7. **Set Script Properties**: `bunx clasp open-script` → ⚙️ *Project Settings* → *Script Properties* → add:

   | Property | Value |
   |---|---|
   | `APP_USERNAME` | the username you'll log in with |
   | `APP_PASSWORD` | your password (it's replaced by a hash on first login) |
   | `GEMINI_API_KEY` | the key from step 6 |
   | `GEMINI_MODEL` | *(optional)* defaults to `gemini-flash-latest` |
   | `GROQ_API_KEY` | *(optional)* backup used when Gemini is unavailable |
   | `GROQ_MODEL` | *(optional)* defaults to `qwen/qwen3.8-27b` |

8. **Run `setup()`**: in the editor, pick `setup` from the function dropdown → *Run* → approve the permissions. It creates the **House Billing** Sheet (with all tabs, default settings and message templates) and the **House** Drive folder, then logs both links. It's safe to run again.
9. **Deploy as a web app**: *Deploy* → *New deployment* → type *Web app* → *Execute as: Me* → *Who has access: Anyone* → *Deploy*. Copy the **Web app URL** (ending in `/exec`) into the web app's `.env` as `VITE_API_URL`.

## Updating the code later

```sh
bun run push                       # upload new code
```
Then *Deploy* → *Manage deployments* → ✏️ on the existing deployment → *Version: New version* → *Deploy*. The `/exec` URL stays the same.

## Resetting the password

Set `APP_PASSWORD` in Script Properties again. The next login with that password replaces the stored hash.

## Script Properties written by the backend

`SHEET_ID`, `DRIVE_ROOT_FOLDER_ID`, `GEMINI_MODEL`, `PASSWORD_HASH`, `PASSWORD_SALT`, `session_<token>` (one per logged-in device, expires after 30 days). Don't edit these by hand.

## Development

```sh
bun run build       # → build/Code.js + build/appsscript.json
bun run typecheck
bun test
```

How it works:
- **Single endpoint**: `doPost` takes a `text/plain` JSON body `{ action, token, payload }` and returns `{ ok, data | error, code }`. `text/plain` avoids the browser's pre-check (CORS preflight) request, which Apps Script can't answer.
- **Sheet cells are plain text**: the schema in `shared/schema.ts` converts them back into numbers and true/false values. Columns are matched by header name, so you can reorder or add your own columns in the Sheet.
- **Writes use a script lock and upsert by id**, so a retried request never creates duplicates. Re-uploading a file with the same name moves the older copy to the Drive trash.
- **Meter reading tries free models in order**: `GEMINI_MODEL`, then `gemini-3.5-flash-lite`, then Groq if its key is set. It moves on only when a model is unavailable (quota, outage, renamed), not when the photo is unreadable.
- **If every model fails, the photo upload still succeeds**: the response just has `ai: null` and an `aiError` message.
