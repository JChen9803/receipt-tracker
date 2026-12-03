# Running Receipt Tracker on TrueNAS SCALE

The app runs 24/7 on the NAS. Receipts are read by Ollama on the gaming PC (fast, on the GPU);
when the PC is off, the app still works and reads receipts with the built-in OCR reader instead.

```
phone ──► TrueNAS 192.168.0.167:5000 (this app, data on the pool)
                   │
                   └──► gaming PC 192.168.0.10:11434 (Ollama + GPU), when it's on
```

The container image is built and published by GitHub Actions (`.github/workflows/ci.yml`)
on every push to `main`: `ghcr.io/jchen9803/receipt-tracker:latest`.

## 1. Let the NAS reach Ollama on the PC

By default Ollama only accepts connections from the PC itself.

1. **Give the PC a fixed address.** In your router, add a DHCP reservation so the PC always gets `192.168.0.10`.
2. **Make Ollama listen on the network.** In PowerShell:
   ```powershell
   setx OLLAMA_HOST 0.0.0.0:11434
   ```
   Then quit Ollama from the tray icon and start it again.
3. **Allow only the NAS through the firewall.** In PowerShell **as administrator**:
   ```powershell
   New-NetFirewallRule -DisplayName "Ollama from TrueNAS" -Direction Inbound -Protocol TCP -LocalPort 11434 -RemoteAddress 192.168.0.167 -Action Allow
   ```
   Ollama has no password, so this rule lets the NAS in and nothing else on the network.

## 2. Make the container image public (once)

GitHub publishes new images as private. On GitHub: your profile → **Packages** → **receipt-tracker**
→ **Package settings** → **Change visibility** → **Public**. (It contains only code, never receipts.)

## 3. Create the storage on TrueNAS

**Datasets** → select your pool → **Add Dataset**:

1. `apps` (skip if you already have it)
2. inside it, `receipt-tracker`, with **Dataset Preset: Apps**
3. inside that, `data` and `uploads`, both with **Dataset Preset: Apps**

You end up with `/mnt/POOL/apps/receipt-tracker/data` and `.../uploads`, owned by the `apps` user (568).

## 4. Move your existing receipts (optional)

Do this before installing the app. Turn on **System → Services → SSH** (allow password login for
your admin user), then from the project folder on the PC:

```powershell
scp data/receipts.db admin@192.168.0.167:/mnt/POOL/apps/receipt-tracker/data/
```
```powershell
scp uploads/*.* admin@192.168.0.167:/mnt/POOL/apps/receipt-tracker/uploads/
```
```powershell
ssh admin@192.168.0.167 "sudo chown -R 568:568 /mnt/POOL/apps/receipt-tracker"
```

Turn SSH off again afterwards if you don't otherwise use it. The PC keeps its copy as a backup;
from now on, add receipts on the NAS only.

## 5. Install the app

**Apps** → **Discover Apps** → **⋮** (top right) → **Install via YAML**. Name it `receipt-tracker`
and paste [`truenas-compose.yaml`](truenas-compose.yaml), with `POOL` replaced by your pool's name.

Open **http://192.168.0.167:5000**. The **Settings** page should say *Local model ready* while the PC is on.

## Updating

Push to `main`; when the CI run finishes, restart the app in TrueNAS (**Apps** → receipt-tracker →
**Restart**). `pull_policy: always` makes it pull the new image when it starts.

## Backups

Everything is in the `apps/receipt-tracker` dataset: include it in your snapshot task.
