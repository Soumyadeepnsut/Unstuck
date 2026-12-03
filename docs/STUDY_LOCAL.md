# Running the study from a laptop

Everything runs on one machine: the lab site and the API on one port, data in SQLite
(`data/unstuck.db`, WAL mode). No hosted database, no Render. `render.yaml` and the Postgres path
(`DATABASE_URL`) still work but are unused in this mode.

## One-time setup (Windows)

```powershell
# Node 20+ and Python 3.11, then from the repo root:
npm install
cd server
py -3.11 -m venv .venv
.venv\Scripts\pip install -e ".[dev]"
cd ..

# Cloudflare quick tunnel client
winget install --id Cloudflare.cloudflared
```

## Each study session

1. **Start the study server** (builds the lab site, migrates the database, serves on port 8000):

   ```powershell
   npm run study
   ```

   On first run it generates an admin token and saves it in `server/.env` (gitignored). It prints
   the export command with the token filled in. Keep that terminal open.

2. **Open a public link** in a second terminal:

   ```powershell
   cloudflared tunnel --url http://localhost:8000
   ```

   It prints a `https://<random>.trycloudflare.com` address. Share that link with participants.
   The link changes every time cloudflared starts, and stops working when the laptop sleeps, loses
   network or the terminal closes. Quick tunnels have no uptime guarantee, so keep sessions short
   and supervised. Disable sleep while a session is running.

3. **Back up after each session window**:

   ```powershell
   npm run backup
   ```

   This writes `data/backups/unstuck-YYYYmmdd-HHMMSS.db` using SQLite's online backup, which is safe
   while the server is running. Copy the `data/backups` folder to an encrypted drive. Never commit
   it.

4. **Export** for `ml/extract` (the command `npm run study` printed):

   ```powershell
   curl.exe -H "Authorization: Bearer <token from server\.env>" http://localhost:8000/api/admin/export -o data/export.jsonl
   npm run check -w @unstuck/extract -- ../../data/export.jsonl
   ```

## Privacy notes for this mode

- The server listens on `127.0.0.1` only. Participants reach it through the tunnel, never directly.
- Uvicorn runs with the access log off, and the app never reads or stores client IP addresses.
  The tunnel provider (Cloudflare) does see connection metadata, including participants' IP
  addresses, as the transport. Say so in the consent text if your ethics review requires it.
- `/api/admin/export` is reachable through the tunnel but requires the admin token. Do not share
  the token or `server/.env`. Rotate it by deleting the `ADMIN_TOKEN` line and restarting.
- Delete a participant's data with `DELETE /api/lab/participants/<id>` (also offered on the
  study's final screen). Backups taken before the deletion still contain it. Delete or rebuild
  backups as your retention policy requires (`[TBD by project owner]`).
