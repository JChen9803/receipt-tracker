# Running Receipt Tracker on TrueNAS SCALE

The app runs 24/7 on the NAS. Receipts are read by Ollama on a PC with a GPU (fast);
when that PC is off, the app still works and reads receipts with the built-in OCR reader instead.

```
phone ──► NAS <NAS_IP>:5000 (this app, data on the pool)
                   │
                   └──► GPU PC <PC_IP>:11434 (Ollama), when it's on
```

The container image is built and published by GitHub Actions (`.github/workflows/ci.yml`)
on every push to `main`: `ghcr.io/jchen9803/receipt-tracker:latest`.

**Fill in your own values** wherever these placeholders appear below and in
[`truenas-compose.yaml`](truenas-compose.yaml):

| Placeholder | What it is | Where to find it |
|---|---|---|
| `<NAS_IP>` | The TrueNAS server's address on your home network | The address you use to open the TrueNAS web page |
| `<PC_IP>` | The address of the PC running Ollama | `ipconfig` on that PC (IPv4 Address) |
| `<POOL>` | Your TrueNAS storage pool | **Storage** page in TrueNAS |
| `<ADMIN_USER>` | Your TrueNAS admin account | Usually `truenas_admin` (or `admin` on older installs) |

## 1. Let the NAS reach Ollama on the PC

By default Ollama only accepts connections from the PC itself.

1. **Give the PC a fixed address.** In your router, add a DHCP reservation so the PC always gets the same `<PC_IP>`.
2. **Make Ollama listen on the network.** In PowerShell:
   ```powershell
   setx OLLAMA_HOST 0.0.0.0:11434
   ```
   Then quit Ollama from the tray icon and start it again.
3. **Allow only the NAS through the firewall.** In PowerShell **as administrator**:
   ```powershell
   New-NetFirewallRule -DisplayName "Ollama from TrueNAS" -Direction Inbound -Protocol TCP -LocalPort 11434 -RemoteAddress <NAS_IP> -Action Allow
   ```
   Ollama has no password, so this rule lets the NAS in and nothing else on the network.

## 2. Make the container image public (once, for your own fork)

GitHub publishes new images as private. On GitHub: your profile → **Packages** → **receipt-tracker**
→ **Package settings** → **Change visibility** → **Public**. (It contains only code, never receipts.)

## 3. Create the storage on TrueNAS

**Datasets** → select your pool → **Add Dataset**:

1. `apps` (skip if you already have it)
2. inside it, `receipt-tracker`, with **Dataset Preset: Apps**
3. inside that, `data` and `uploads`, both with **Dataset Preset: Apps**
   (if TrueNAS offers the ACL Manager, choose **Cancel**: the datasets inherit the Apps permissions)

You end up with `/mnt/<POOL>/apps/receipt-tracker/data` and `.../uploads`, owned by the `apps` user (568).
Any location works; adjust the paths in the compose file to match.

## 4. Move existing receipts (optional)

Do this before installing the app. Turn on **System → Services → SSH** (allow password login for
your admin user), then from the project folder on the PC:

```powershell
scp data/receipts.db <ADMIN_USER>@<NAS_IP>:/mnt/<POOL>/apps/receipt-tracker/data/
```
```powershell
scp uploads/*.* <ADMIN_USER>@<NAS_IP>:/mnt/<POOL>/apps/receipt-tracker/uploads/
```
```powershell
ssh <ADMIN_USER>@<NAS_IP> "sudo chown -R 568:568 /mnt/<POOL>/apps/receipt-tracker"
```

Turn SSH off again afterwards if you don't otherwise use it. The PC keeps its copy as a backup;
from now on, add receipts on the NAS only.

## 5. Install the app

Paste [`truenas-compose.yaml`](truenas-compose.yaml), with the placeholders filled in, into either:

- **Dockge:** **+ Compose** → stack name `receipt-tracker` → paste → **Deploy**, or
- **TrueNAS Apps:** **Apps** → **Discover Apps** → **⋮** (top right) → **Install via YAML** → name it `receipt-tracker` → paste → **Save**.

Open `http://<NAS_IP>:5000`. The **Settings** page should say *Local model ready* while the PC is on.

## Updating

Push to `main`. When the CI run finishes (about 2 minutes), pull the new image: in Dockge, open the
stack and click **Update**; in TrueNAS Apps, restart the app (`pull_policy: always` pulls on start).

## Security notes

- Everyone signs in, and each person only sees their own receipts. The first account created is the
  admin; add the others in Settings → People.
- The app is served over plain HTTP, so passwords cross your home network unencrypted. Keep it on
  your home network: don't forward port 5000 on your router or expose it to the internet. For remote
  access, use a VPN into your home network (e.g. WireGuard or Tailscale).
- Ollama also has no login, which is why the firewall rule above admits only the NAS.

## Backups

Everything is in the `apps/receipt-tracker` dataset: include it in your snapshot task.
