# Receipt Tracker

Upload a photo of a receipt, or type one in by hand. From a photo, the app extracts the merchant, date, total, and line items, guesses a category, and lets you review and correct it. Either way, it shows spending analytics (by month, by category).

## Run it

Needs Node.js 22.13 or newer (it uses the built-in `node:sqlite`).

Receipts are read by a local vision model through [Ollama](https://ollama.com): free, and the images never leave your machine. Install Ollama, then download the model once:

```
ollama pull bonsai-2:9b
```

If Ollama isn't running, uploads fall back to the built-in OCR reader (tesseract.js, runs inside Node) and the review screen says so.

```
npm install
npm run dev        # http://localhost:5000, with hot reload
```

| Command | What it does |
|---|---|
| `npm run dev` | API + React app on one port (Vite runs inside the Express server) |
| `npm test` | Vitest: parsers + API tests on generated receipt images (Ollama is mocked, so tests don't need it) |
| `npm run typecheck` | `tsc --noEmit` over server, client and tests |
| `npm run build` | Typecheck, then build the client into `client/dist` |
| `npm start` | Production mode: serves `client/dist` and the API |

### Run it with Docker

Each push to `main` runs the tests and publishes an image with GitHub Actions: `ghcr.io/jchen9803/receipt-tracker`.

```
docker run -p 5000:5000 -v ./data:/app/data -v ./uploads:/app/uploads   -e OLLAMA_HOST=http://<ollama-machine>:11434 ghcr.io/jchen9803/receipt-tracker:latest
```

Receipts live only in the two volumes, never in the image. To run it on a home server with Ollama on another PC, see [deploy/TRUENAS.md](deploy/TRUENAS.md). To put a public demo online for others to try, see [deploy/FLY.md](deploy/FLY.md).

### Settings (environment variables)

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `5000` | Port for the app |
| `RECEIPT_PARSER` | `auto` | `auto` = local model, OCR if that fails. Or `ollama` (model only) or `ocr` (OCR only) |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Where Ollama runs. Point it at another PC or a server on your network |
| `OLLAMA_MODEL` | `bonsai-2:9b` | Any Ollama vision model. `lfm3-vl:2b` is smaller and faster but missed some dates in testing |
| `OLLAMA_TIMEOUT_MS` | `180000` | How long to wait for one receipt. The first one after Ollama starts also loads the model |
| `DATA_DIR` | `data` | Folder for the database. Handy for trying a change on a copy |
| `UPLOAD_DIR` | `uploads` | Folder for the receipt photos |
| `DEMO` | on | `off` hides the sign-in page's **Try the demo** button |
| `DEMO_ONLY` | off | `on` makes a public demo copy: no accounts or sign-in page, visitors go straight into the demo, and Ask is off. The `:demo` image has it on |

Check that Ollama uses your GPU with `ollama ps` (the PROCESSOR column should say GPU). On CPU a receipt takes about a minute instead of a couple of seconds.

### Accounts

The first time you open the app it asks you to create an account. That first account is the **admin**, and it keeps any receipts that were already in the app. The admin adds other people in **Settings → People**, as a normal **user** or another admin.

Everyone only sees their own receipts, photos, charts and Ask answers. Category corrections are remembered per person too. Change your password in **Settings → Your account**; doing so signs out your other browsers.

**Try the demo** on the sign-in page opens a separate demo account with made-up receipts: 20–30 a month for the last six months, from a mix of stores, bills and the odd trip. The ten newest store visits have pictures of the receipt, saved with the app in `server/demo-pictures/` (never in `uploads/`); they print the time but no date, so they fit whatever day they land on. To change them, edit `PICTURED` in `server/demo.ts` and run `npm run demo:pictures`. A few real receipts are mixed in (`REAL` in the same file), with order, card and loyalty numbers and names blacked out and all metadata removed. Nothing in the demo can be changed, and it's rebuilt each day so the dates stay current. It doesn't count as an account: first-run setup still waits for the real admin, and the demo isn't listed in People.

The first start after updating to this version backs up the database to `data/receipts.db.before-users.bak` before adding accounts to it.

## How it works

```
upload -> parser (image -> structured data) -> categorizer -> SQLite -> review screen -> dashboard
```

| Piece | File | Notes |
|---|---|---|
| JSON API | `server/app.ts` | Express 5. `GET/POST /api/receipts` (`sort=highest` for the biggest first, `bills=hide` to leave out Housing and Utilities), `POST /api/receipts/manual` (a receipt typed in by hand: merchant, date, total, optional category and items; saved as confirmed), `GET/PATCH/DELETE /api/receipts/:id`, `/api/summary?group=month|day|category|merchant|item` (`bills=hide` as above; month rows include a per-category split; day rows are oldest first; merchant rows include their most common category; `item` is the line items on the most receipts, with first and latest price, days between purchases and usual merchant) |
| Storage | `server/db.ts` | SQLite via `node:sqlite` |
| Parsers | `server/parsers/` | `ollama` (local vision model, JSON schema output, default with OCR fallback), `ocr` (tesseract.js + regex) |
| Ask (assistant) | `server/assistant.ts` | `POST /api/ask`. The local model turns a question into a plan (metric, grouping, dates, filters) as JSON; the server checks it and runs fixed, parameterized SQL. The model then words the answer, and any dollar amount that isn't in the results gets the answer replaced by a computed one |
| Categorization | `server/categorize.ts` | Learned merchant rules, then keywords in the merchant name, then the model's guess, then keywords in the receipt text |
| Frontend | `client/src/` | React + React Router + Chart.js. `api.ts` is the typed API client |
| Shared types | `shared/types.ts` | `Receipt`, `SummaryRow`, `CATEGORIES`, used by both sides |

**Human in the loop:** every upload lands as "needs review" (receipts typed in by hand are saved as confirmed). When you change a category, the app remembers it for that merchant next time.

**Safety basics already in:** upload size cap, extension allowlist, random server-side filenames, duplicate detection by image hash, whitelisted SQL group-by.

## Next steps

- [ ] Evaluation script: run both parsers on labeled receipts (SROIE / CORD datasets) and report field-level accuracy
- [x] Login so each user only sees their own receipts
- [ ] Let the admin reset someone's password or remove an account
- [ ] Budgets per category, CSV export
- [ ] Deploy (Render / Fly.io / Hugging Face Spaces)

## Privacy

Receipts can contain names, addresses, and partial card numbers. Don't commit real receipts; use synthetic or public-dataset samples for demos. `uploads/` and `data/` are git-ignored.
