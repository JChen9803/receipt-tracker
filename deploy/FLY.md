# A public demo on Fly.io

This puts the **demo-only** copy of Receipt Tracker online, for anyone with the link (a recruiter, say):

- It opens straight into the demo's made-up receipts. There's no sign-in page, no first-run setup and no accounts, so nobody can claim it.
- Nothing can be changed, and **Ask** is off (it needs Ollama, which runs on your own PC).
- Your real receipts never leave your own server. This copy is a separate app with its own empty database.

It runs the `ghcr.io/jchen9803/receipt-tracker:demo` image, which CI publishes from `main`. The settings are in [`fly.toml`](../fly.toml).

## Cost

One small machine (shared CPU, 512 MB) that **suspends when nobody's visiting** and wakes in about a second. That usually comes to a few cents to a couple of dollars a month; check the current prices on fly.io. Fly asks for a card when you sign up. Nothing is stored on a disk: the demo rebuilds its receipts each day, so no volume is needed.

## One-time setup

1. **Make the image public**, so Fly can download it. On GitHub: your profile → **Packages** → **receipt-tracker** → **Package settings** → **Change visibility** → **Public**. (The normal `:latest` image is in the same package. Neither has any receipts or personal data in it; those only ever live in your server's volumes.)

2. **Install the Fly command-line tool and sign in** (PowerShell):

   ```powershell
   iwr https://fly.io/install.ps1 -useb | iex
   ```

   ```powershell
   fly auth signup
   ```

   (Or `fly auth login` if you already have an account.)

3. **Create the app.** The name becomes its address, `https://<name>.fly.dev`, so pick something you'd put on a resume. If `receipt-tracker-demo` is taken, use another name and change `app` in `fly.toml` to match.

   ```powershell
   fly apps create receipt-tracker-demo
   ```

4. **Deploy it**, from the project folder. `--ha=false` keeps it to one machine: each machine would have its own database, and one is plenty.

   ```powershell
   fly deploy --ha=false
   ```

5. **Open it** at `https://<name>.fly.dev`. You should land on the dashboard with a "You're looking at a demo" note at the top.

## Updates

Each merge to `main` publishes a new `:demo` image. To run it:

- **By hand:** `fly deploy --ha=false` from the project folder.
- **Automatically:** let CI deploy after each merge. Once:
  1. Make a deploy token: `fly tokens create deploy -a receipt-tracker-demo`
  2. On GitHub, in the repository's **Settings → Secrets and variables → Actions**:
     - **Secrets** tab: add `FLY_API_TOKEN` with that token.
     - **Variables** tab: add `FLY_APP` with the app's name.

  The `fly` job in CI is skipped until `FLY_APP` exists.

## Your own address (optional)

To use a domain you own, such as `demo.example.com`:

```powershell
fly certs add demo.example.com
```

It prints the DNS record to add at your domain's registrar. Once that's in, Fly sets up HTTPS on its own.

## Checking on it

- `fly status`: is it running or suspended.
- `fly logs`: what the server is printing.
- `fly scale show`: should say 1 machine, 512 MB. If it shows 2, run `fly scale count 1`.

## If a deploy times out waiting for health checks

The app listens on port 5000. Fly's check fails if it looks anywhere else. Launching from Fly's dashboard writes its own `fly.toml` with `internal_port = 8080` and pushes it to a `flyio-new-files` branch. Don't merge that branch: the `fly.toml` in this repository (port 5000, 512 MB) is the one to deploy.
