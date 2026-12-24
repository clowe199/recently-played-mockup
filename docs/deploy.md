# Deploy

Every path ends the same way: open the address you were given, and the setup
screen connects stylo. What differs between hosts is only where your plays are
kept, so each section below says what that is.

Check any deploy with `/api/health`. It answers with where plays are going and
whether that place lasts:

```json
{ "ok": true, "storage": "postgres", "persistent": true }
```

`"persistent": false` means plays will be lost on the next restart. The setup
screen refuses to connect stylo until that is fixed, and tells you how.

---

## Vercel

[**Deploy with Vercel**](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fclowe199%2Frecently-played-mockup&project-name=recently-played&repository-name=recently-played&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%5D)

The button copies this repository into your GitHub account, creates a Neon
Postgres database, connects it to the project and deploys. Accept the
defaults. When it finishes, open the address and connect stylo.

Vercel has no disk that lasts, so the database is not optional there. If you
imported the repository by hand instead of using the button, add one under
**Storage → Create Database → Neon** and redeploy.

Custom domain: **Settings → Domains**.

---

## Railway

[**Deploy on Railway**](https://railway.com/new/template?template=https%3A%2F%2Fgithub.com%2Fclowe199%2Frecently-played-mockup&referralCode=PoO3nM)

Railway builds the included `Dockerfile` and keeps plays in a folder, which
needs a volume to survive a redeploy:

1. Deploy from the button, or **New Project → Deploy from GitHub repo**.
2. Right-click the service, choose **Attach Volume**, and mount it at `/data`.
3. Under **Settings → Networking**, generate a domain.

Open the domain and connect stylo. If you skipped step 2 the setup screen says
so instead of connecting.

If you build your own image, leave out any `VOLUME` line: Railway refuses a
Dockerfile that has one, and the volume attached in step 2 does its job.

Prefer a database? Add a Postgres service and reference its `DATABASE_URL`
from this one. The server uses Postgres whenever that variable exists.

---

## Docker

```bash
docker build -t recently-played .
docker run -d -p 3000:3000 -v recently-played-data:/data recently-played
```

The named volume is what keeps your history. Without `-v`, plays live in the
container and go when it does.

---

## Bare-metal Node (a VPS, a Pi, your gaming desktop)

```bash
git clone https://github.com/clowe199/recently-played-mockup
cd recently-played-mockup
npm ci
npm run build
npm run start  # listens on $PORT or 3000
```

Plays are kept in `data/` next to the code. Back that folder up and you have
backed up everything. One server at a time per folder: two running on the same
one would not see each other's plays. Set `DATA_DIR` to put it somewhere else.

Run it under a process manager so it survives reboots. A `systemd` unit
(`/etc/systemd/system/music.service`):

```ini
[Unit]
Description=Recently Played
After=network.target

[Service]
Type=simple
User=youruser
WorkingDirectory=/home/youruser/recently-played-mockup
Environment=PORT=3000
Environment=NODE_ENV=production
ExecStart=/usr/bin/npm run start
Restart=on-failure
RestartSec=5s

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now music
```

Front it with Caddy or nginx for TLS. stylo needs an `https` address to reach
it from outside your network.

---

## Connecting stylo

Open your address. A server nobody has connected to opens on `/setup`.

- **On the iPhone that has stylo:** tap **Connect stylo**.
- **On a computer:** point the iPhone camera at the QR code.

stylo opens, shows you the address it is about to connect to, and connects
when you confirm. The setup screen turns to "Connected" by itself.

You can also enter it by hand. The setup screen has the address and the key
under **Or enter it by hand**; in stylo they go in **Settings → Connections →
Your server**.

### About the key

The server generates the key the first time `/setup` is opened and shows it
until stylo connects. After that it is never shown again. Anyone who opens
`/setup` before you connect can see it, so connect first and share the address
second.

To choose the key yourself, set `CRON_SECRET` before opening `/setup`. The
server uses it, never displays it, and you type the same value into stylo.
That is also how you recover from a lost key: set `CRON_SECRET` to a new
value, then enter that value in stylo.

---

## Updating

Bring the new code into the repository your host deploys from and push it; the
host redeploys. On your own machine: `git pull && npm ci && npm run build`,
then restart.

Your plays, name and key are kept. A database from
an older version gains the new column the first time the new version starts.

---

## Settings

All optional. See [`.env.example`](../.env.example) for the full list.

| Variable | What it does |
| --- | --- |
| `SITE_NAME` | Your name. Also settable on the setup screen. |
| `ACCENT_COLOR` | Accent color as hex, for example `#1db954`. |
| `HOME_URL` | Adds a "home" link in the corner of the page. |
| `CRON_SECRET` | Your own key, in place of the generated one. |
| `DATABASE_URL` | Use this Postgres database. |
| `DATA_DIR` | Keep the plays folder here. |

---

## Custom domain

Wherever you deploy, the domain setup is roughly:

1. Add an `A` (or `CNAME`) DNS record pointing your domain at the deploy.
2. Add the domain in your provider's dashboard.
3. Wait for TLS to provision (seconds to a few minutes).

If you change the address after connecting, update it in stylo under
**Settings → Connections → Your server**. The key stays the same.
