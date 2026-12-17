# Deploying Zemmer on a Hostinger VPS (Docker)

A step-by-step guide to run the whole product (gym app, platform console, background worker, database,
Redis, file storage, HTTPS) on **one Hostinger VPS** with Docker Compose. Follow the sections in order
the first time. Later releases only need [section 10](#10-release-a-new-version).

| Address                      | Who uses it                                                           | Served by    |
| ---------------------------- | --------------------------------------------------------------------- | ------------ |
| `https://platform.zemmer.in` | **Platform admins only** (you): the operator console                  | `apps/admin` |
| `https://admin.zemmer.in`    | **Gym owners and staff**; members at `/m/`                            | `apps/web`   |
| `https://files.zemmer.in`    | Browsers, for logo/photo uploads and downloads (presigned links only) | MinIO        |

Everything this guide uses is in the repo under [`infra/hostinger/`](../infra/hostinger/):

| File                        | What it is                                                               |
| --------------------------- | ------------------------------------------------------------------------ |
| `compose.yml`               | The full stack: caddy, web, admin, worker, postgres, redis, minio, tools |
| `Caddyfile`                 | HTTPS (automatic Let's Encrypt) and routing for the three host names     |
| `.env.example`              | Infrastructure settings: host names, database / Redis / MinIO passwords  |
| `app.env.example`           | Application settings: auth secrets, email, Razorpay, Google, WhatsApp    |
| `init-env.sh`               | Optional shortcut: creates `.env` and `app.env` with secrets generated   |
| `release.sh`                | Build → migrate → restart. Used for the first deploy and every update    |
| `backup.sh`                 | Database dump + uploaded files, with retention                           |
| `tools.Dockerfile`          | One-off operations image (migrations, first platform admin, KPI rebuild) |
| `postgres-init/10-roles.sh` | Creates the three database roles on first start                          |
| `compose.nginx.yml`         | Shared VPS only: run behind the server's own nginx instead of Caddy      |
| `nginx/zemmer.conf`         | Shared VPS only: the nginx site for the three host names                 |

> **Server already runs nginx for other sites?** Follow the guide as written, but use
> [Appendix C](#appendix-c-server-already-runs-nginx-shared-vps) instead of Caddy for HTTPS. Never stop
> that nginx: the other sites would go down.

> **Verified 2026-12-16:** this exact stack was built and run end to end from empty volumes (with
> local stand-ins for the three host names), including a gym sign-up, a logo upload, a backup, a
> restore drill and a full recovery. Details and limits: [Verification record](#verification-record).

---

## 1. How it fits together

```
                 Internet  (Hostinger firewall: only 22, 80, 443 open)
                                    │
                            ┌───────▼────────┐
                            │     caddy      │  Let's Encrypt certificates, HTTP→HTTPS
                            └──┬──────┬────┬─┘
      admin.zemmer.in          │      │    │          files.zemmer.in
              ┌────────────────▼┐ ┌───▼─────────┐ ┌────▼────────┐
              │   web :3000     │ │ admin :3001 │ │ minio :9000 │ private bucket
              │ gyms + members  │ │  platform   │ └─────────────┘
              └───────┬─────────┘ └──────┬──────┘
                      │     platform.zemmer.in
       ┌──────────────┼──────────────────┼──────────────┐
       │        ┌─────▼────┐       ┌─────▼──┐      ┌────▼───┐
       │        │ postgres │       │ redis  │      │ worker │ background jobs
       │        └──────────┘       └────────┘      └────────┘
       └── private Docker network: nothing here is reachable from the internet
```

- **Least privilege, as the code is designed:** web and worker connect as `gym_app` (row-level
  security applies), the platform console as `gym_platform` (no gym data), migrations as `gym_owner`.
  None of them is a superuser, and the Postgres superuser password never reaches an app container.
- **Data lives in Docker volumes** on the VPS disk: `zemmer_postgres-data`, `zemmer_redis-data`,
  `zemmer_minio-data`, `zemmer_caddy-data` (certificates).

---

## 2. Before you start: what you need

| You need                                                                  | Why                                                                                          |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| DNS A records `platform`, `admin`, `files` on `zemmer.in` → VPS IP        | Done. Check them in [section 5](#5-check-the-dns)                                            |
| A **Resend** account, `zemmer.in` verified there, and an API key (`re_…`) | Every sign-in sends an email code. Without it nobody can log in                              |
| Read access to this Git repository                                        | The VPS clones it and builds the images itself                                               |
| An SSH key on your laptop (**Ed25519**)                                   | Hostinger accepts Ed25519/ECDSA only. Create one: `ssh-keygen -t ed25519 -C "zemmer-deploy"` |
| Optional: Razorpay keys, Google OAuth client, Meta app                    | Can be added after go-live ([section 9](#9-connect-the-integrations))                        |

**Ask before you go live (CLAUDE.md):** a production deploy, real email and real payments all need the
product owner's go-ahead.

---

## 3. Create the VPS

### 3.1 Pick a plan

The VPS **builds** the Docker images itself; a Next.js build needs about 2–3 GB of RAM on its own.

| Plan (Hostinger, Dec 2026) | vCPU | RAM   | Disk        | Use                                                      |
| -------------------------- | ---- | ----- | ----------- | -------------------------------------------------------- |
| KVM 1                      | 1    | 4 GB  | 50 GB NVMe  | **Not enough** (builds run out of memory)                |
| **KVM 2**                  | 2    | 8 GB  | 100 GB NVMe | Minimum. Fine for a pilot with a few gyms                |
| **KVM 4**                  | 4    | 16 GB | 200 GB NVMe | Recommended for production (faster builds, room to grow) |

Choose the data-centre location closest to your gyms (India, if offered for your plan).

### 3.2 Install the Docker template

1. hPanel → **VPS** → **Manage** → sidebar **OS & Panel** → **Operating System**.
2. Open the **Docker Application** tab (or search "Docker"), pick the Docker template on the newest
   Ubuntu release shown, then **Change OS**. Set a strong root password when asked.
   ⚠️ Changing the OS **erases everything on the VPS**. Only do it on a new or empty server.
3. Note the VPS **IPv4 address** shown on the overview page (it must match your DNS records).

### 3.3 Add your SSH key

hPanel → VPS → **Manage** → sidebar **Settings** → **SSH keys** tab → **Add SSH key** → paste the
contents of `~/.ssh/id_ed25519.pub` from your laptop.

### 3.4 Turn on the Hostinger firewall

The Hostinger firewall filters traffic **before it reaches the VPS**, so it also covers ports that
Docker publishes. (Docker bypasses `ufw` inside the server, so don't rely on `ufw` for this.) Once it
is active, **everything not explicitly allowed is dropped**.

hPanel → VPS → **Manage** → **Security** → **Firewall** → **Add Firewall** → name it `zemmer` →
**Create** → **⋯** → **Edit**, then add these rules (**Add rule** for each, then **Apply changes**):

| Action | Protocol | Port | Source                                                 |
| ------ | -------- | ---- | ------------------------------------------------------ |
| Accept | TCP      | 22   | Your office/home IP if it is fixed, otherwise Anywhere |
| Accept | TCP      | 80   | Anywhere (Let's Encrypt and the HTTP→HTTPS redirect)   |
| Accept | TCP      | 443  | Anywhere                                               |
| Accept | UDP      | 443  | Anywhere (HTTP/3; optional)                            |

Add the **SSH rule first**, then make sure the firewall is **active**. Changes apply within about two
minutes. Do **not** open 5432, 6379, 9000, 9001, 3000, 3001 or 4100: nothing needs them from outside.

---

## 4. Prepare the server

Connect from your laptop:

```bash
ssh root@<VPS_IP>
```

### 4.1 Update and check Docker

```bash
apt update && apt -y upgrade
apt -y install git openssl unattended-upgrades
dpkg-reconfigure -plow unattended-upgrades      # answer "Yes": automatic security updates

docker --version
docker compose version     # must print a version (v2 or newer)
```

If `docker compose version` fails, install the plugin: `apt -y install docker-compose-plugin`.

Check that **ports 80 and 443 are free**. Zemmer's Caddy must own them to get the HTTPS certificates:

```bash
ss -ltnp | grep -E ':(80|443)\s' || echo "80 and 443 are free"
docker ps --format '{{.Names}}  {{.Ports}}'
```

If something is listening, find out what it serves before you touch it:

- **A web server that serves other sites** (e.g. `nginx` with other projects in `/etc/nginx/conf.d/`):
  **don't stop it.** Zemmer goes behind it: uncomment the `COMPOSE_FILE` line in `.env` (section
  7.2), and after the first deploy (section 8) do
  [Appendix C](#appendix-c-server-already-runs-nginx-shared-vps) before section 8.2.
- **Something you don't need** (a default web server page, a container from an earlier Docker Manager
  project): stop it. See the troubleshooting row "`failed to bind host port … :80`".

### 4.2 Add swap (protects the image builds)

```bash
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
free -h                     # "Swap: 4.0Gi" should appear
```

### 4.3 Create a deploy user (recommended)

Working as `root` all the time makes mistakes expensive. A `deploy` user in the `docker` group can run
everything in this guide.

```bash
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy
mkdir -p /home/deploy/.ssh && cp /root/.ssh/authorized_keys /home/deploy/.ssh/
chown -R deploy:deploy /home/deploy/.ssh && chmod 700 /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys
mkdir -p /opt/zemmer && chown deploy:deploy /opt/zemmer
```

In a **second terminal**, check that `ssh deploy@<VPS_IP>` works. Only then turn off password logins
(keys only), back in the root session:

```bash
sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/' /etc/ssh/sshd_config
systemctl restart ssh
```

From here on, work as `deploy`: `ssh deploy@<VPS_IP>`.

---

## 5. Check the DNS

Your three A records must all point at the VPS IPv4 address:

| Type | Name       | Value      |
| ---- | ---------- | ---------- |
| A    | `platform` | `<VPS_IP>` |
| A    | `admin`    | `<VPS_IP>` |
| A    | `files`    | `<VPS_IP>` |

Check from your laptop (each must print the VPS IP):

```bash
nslookup platform.zemmer.in
nslookup admin.zemmer.in
nslookup files.zemmer.in
```

- If the DNS is on **Cloudflare**, set these three records to **DNS only** (grey cloud). Caddy must
  answer Let's Encrypt's checks itself, and the apps read the visitor's IP from Caddy's headers.
- Don't add AAAA (IPv6) records unless you have confirmed IPv6 works on the VPS.

Caddy requests the certificates at its first start. If DNS is wrong then, it keeps retrying, but Let's
Encrypt rate-limits repeated failures, so get DNS right first.

---

## 6. Get the code

As `deploy`:

```bash
git clone <repo-url> /opt/zemmer
```

**Private repository (GitHub):** give the server a read-only **deploy key** instead of your own
credentials.

```bash
ssh-keygen -t ed25519 -f ~/.ssh/zemmer_repo -N "" -C "zemmer-vps"
cat ~/.ssh/zemmer_repo.pub
# GitHub → the repo → Settings → Deploy keys → Add deploy key → paste, leave "Allow write access" OFF
cat >> ~/.ssh/config <<'EOF'
Host github.com
  IdentityFile ~/.ssh/zemmer_repo
  IdentitiesOnly yes
EOF
git clone git@github.com:<org>/<repo>.git /opt/zemmer
```

---

## 7. Create the settings files (by hand)

The stack reads two settings files. You create both yourself, **on the server**, in
`/opt/zemmer/infra/hostinger/`:

| File      | Holds                                                        | Read by                                 |
| --------- | ------------------------------------------------------------ | --------------------------------------- |
| `.env`    | Host names and the database / Redis / file-storage passwords | Docker Compose (builds the connections) |
| `app.env` | Application settings: sign-in secrets, email, payments, …    | The web, platform and worker apps       |

Rules for both files:

- One `NAME=value` per line, **no spaces around `=`**. Quotes only when the value has spaces
  (`APP_NAME="Zemmer"`). Lines starting with `#` are comments.
- Every password and secret is a **fresh random value** from step 7.1: 64 characters, only `0-9` and
  `a-f`. Don't invent your own: characters such as `@ : / #` break the database connection URLs.
- Every secret is **different**. Never reuse a value, and never use the `dev-only-…` values from the
  repo's root `.env.example`.
- Create the files **on the server with `nano`** as shown. If you ever prepare one on Windows, save it
  with **LF** line endings (VS Code: click `CRLF` in the bottom bar → `LF`), or the values get a hidden
  character at the end.
- Both files are git-ignored. Never commit them, and never paste them into chat or tickets.

> **Shortcut (optional):** `bash infra/hostinger/init-env.sh` creates both files with every secret
> already generated. Then skip 7.1, and in 7.2 and 7.3 only check the host names and fill in the Resend
> key. The rest of this section is the same.

### 7.1 Generate the secrets (run once)

As `deploy` on the server:

```bash
for name in POSTGRES_PASSWORD GYM_OWNER_PASSWORD GYM_APP_PASSWORD GYM_PLATFORM_PASSWORD \
            REDIS_PASSWORD MINIO_ROOT_PASSWORD S3_SECRET_ACCESS_KEY \
            AUTH_SECRET ADMIN_AUTH_SECRET DATA_ENCRYPTION_KEY PLATFORM_INTERNAL_SECRET; do
  echo "$name=$(openssl rand -hex 32)"
done
```

It prints 11 lines like `POSTGRES_PASSWORD=3f9c…` (64 characters after the `=`). **Copy all 11 lines
into your password manager now**, in a secure note called e.g. "Zemmer production secrets". You paste
them into the two files next. Run the command only once: values from a second run won't match the first.

### 7.2 Create `.env` (infrastructure)

```bash
cd /opt/zemmer/infra/hostinger
nano .env
```

Paste this, then replace each `PASTE_FROM_7.1` with the value of the **same name** from step 7.1:

```ini
# Host names (DNS A records → this VPS)
APP_HOST=admin.zemmer.in
ADMIN_HOST=platform.zemmer.in
FILES_HOST=files.zemmer.in
# Let's Encrypt certificate warnings go here: a mailbox someone reads
ACME_EMAIL=support@zemmer.in

# Database (created on the first start)
POSTGRES_PASSWORD=PASTE_FROM_7.1
GYM_OWNER_PASSWORD=PASTE_FROM_7.1
GYM_APP_PASSWORD=PASTE_FROM_7.1
GYM_PLATFORM_PASSWORD=PASTE_FROM_7.1

# Redis
REDIS_PASSWORD=PASTE_FROM_7.1

# File storage (MinIO)
MINIO_ROOT_USER=zemmer-root
MINIO_ROOT_PASSWORD=PASTE_FROM_7.1
S3_BUCKET=zemmer-uploads
S3_ACCESS_KEY_ID=zemmer-app
S3_SECRET_ACCESS_KEY=PASTE_FROM_7.1

# Only on a shared VPS whose own nginx serves other sites (Appendix C): remove the # below.
# COMPOSE_FILE=compose.yml:compose.nginx.yml
```

Save and exit nano: **Ctrl+O**, **Enter**, **Ctrl+X**.

| Setting                                     | What it is                                                            |
| ------------------------------------------- | --------------------------------------------------------------------- |
| `APP_HOST`                                  | Gym owners, staff and members (`apps/web`)                            |
| `ADMIN_HOST`                                | Your platform console (`apps/admin`)                                  |
| `FILES_HOST`                                | File storage, used by browsers for uploads/downloads                  |
| `ACME_EMAIL`                                | Let's Encrypt contact for certificate expiry warnings                 |
| `POSTGRES_PASSWORD`                         | Database superuser. Used only inside the database container (backups) |
| `GYM_OWNER_PASSWORD`                        | Role that runs migrations (`release.sh`)                              |
| `GYM_APP_PASSWORD`                          | Role for the gym app and worker (row-level security applies)          |
| `GYM_PLATFORM_PASSWORD`                     | Role for the platform console (no access to gym data)                 |
| `REDIS_PASSWORD`                            | Redis (job queues)                                                    |
| `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`   | File-storage administrator. The apps never get it                     |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | The apps' file-storage key, limited to the `S3_BUCKET` bucket         |

⚠️ The database, Redis and file-storage passwords are **stored inside the data volumes at the first
start**. Don't change them in `.env` afterwards: the apps would no longer connect (see Troubleshooting
if it happens). Host names and `ACME_EMAIL` can be changed at any time (then `docker compose up -d`).

### 7.3 Create `app.env` (application)

```bash
nano app.env
```

Paste this, then replace each `PASTE_…` (the four secrets from 7.1, and your Resend API key):

```ini
NODE_ENV=production
LOG_LEVEL=info
APP_NAME="Zemmer"

# Secrets (from 7.1)
AUTH_SECRET=PASTE_FROM_7.1
ADMIN_AUTH_SECRET=PASTE_FROM_7.1
DATA_ENCRYPTION_KEY=PASTE_FROM_7.1
DATA_ENCRYPTION_KEY_PREVIOUS=
PLATFORM_INTERNAL_SECRET=PASTE_FROM_7.1

# Email (Resend): every sign-in sends a code by email
EMAIL_PROVIDER=resend
RESEND_API_KEY=PASTE_RESEND_API_KEY
RESEND_FROM_EMAIL="Zemmer <noreply@zemmer.in>"
EMAIL_FROM="Zemmer <noreply@zemmer.in>"
PLATFORM_SUPPORT_EMAIL=support@zemmer.in

# File storage region label (keep as is)
S3_REGION=ap-south-1

# Test-only fakes: must stay false in production
PAYMENTS_FAKE_ENABLED=false
WHATSAPP_FAKE_ENABLED=false
AI_FAKE_ENABLED=false

# Optional: Zemmer's own Razorpay account (all three together, or leave empty)
PLATFORM_RAZORPAY_KEY_ID=
PLATFORM_RAZORPAY_KEY_SECRET=
PLATFORM_RAZORPAY_WEBHOOK_SECRET=

# Optional: Google sign-in for gym staff (both or neither)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# Optional: WhatsApp (Meta Cloud API)
META_APP_ID=
META_APP_SECRET=
META_WEBHOOK_VERIFY_TOKEN=
META_EMBEDDED_SIGNUP_CONFIG_ID=

# Optional: marketing site(s) allowed to read the public price list
PUBLIC_SITE_ORIGINS=https://zemmer.in
```

Save and exit: **Ctrl+O**, **Enter**, **Ctrl+X**.

| Setting                                                                               | Required        | What to put                                                                  |
| ------------------------------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------- |
| `AUTH_SECRET`, `ADMIN_AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `PLATFORM_INTERNAL_SECRET` | **Yes**         | From 7.1. Four different values                                              |
| `RESEND_API_KEY`                                                                      | **Yes**         | Resend → API keys (starts with `re_`)                                        |
| `RESEND_FROM_EMAIL`, `EMAIL_FROM`                                                     | **Yes**         | A sender on the domain verified in Resend: `"Zemmer <noreply@zemmer.in>"`    |
| `PLATFORM_SUPPORT_EMAIL`                                                              | Yes             | Where replies to emails go                                                   |
| `APP_NAME`                                                                            | Yes             | Product name in emails and titles                                            |
| `PAYMENTS_FAKE_ENABLED`, `WHATSAPP_FAKE_ENABLED`, `AI_FAKE_ENABLED`                   | Must be `false` | The apps refuse to run otherwise in production                               |
| `DATA_ENCRYPTION_KEY_PREVIOUS`                                                        | Leave empty     | Only used while rotating the encryption key (`docs/RUNBOOKS.md`)             |
| `PLATFORM_RAZORPAY_*`                                                                 | Optional        | Zemmer's own Razorpay account: key id + secret **+ webhook secret** together |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                            | Optional        | Google sign-in for gym staff. Both or neither                                |
| `META_*`                                                                              | Optional        | WhatsApp, once the Meta app exists                                           |
| `PUBLIC_SITE_ORIGINS`                                                                 | Optional        | Marketing site(s) that read the public price list: `https://zemmer.in`       |

Not in this file on purpose: `APP_URL`, `ADMIN_URL`, the database URLs, `REDIS_URL` and the S3
connection. `compose.yml` builds them from `.env`, so each container gets only what it needs.

You can change `app.env` at any time (for example to add Razorpay keys later). Apply the change with
`docker compose up -d web admin worker`. **Except `DATA_ENCRYPTION_KEY`:** never change it once the apps
have run, or stored credentials become unreadable.

### 7.4 Lock and check the files

```bash
cd /opt/zemmer/infra/hostinger
chmod 600 .env app.env
ls -la .env app.env                # both: -rw------- deploy deploy
grep -n PASTE_ .env app.env        # must print NOTHING (no placeholder left)
docker compose config --quiet && echo "settings OK"
```

- `grep` prints a line → that value is still a placeholder: fix it with `nano`.
- `docker compose config` complains `required variable … is missing a value` → that line is missing or
  empty in `.env`.

The apps check `app.env` themselves when they start, and **refuse to serve** with a clear list of
problems (missing Resend key, a fake provider switched on, a too-short secret, …). If that happens,
look for `Invalid environment configuration` in `docker compose logs web` (or `admin` / `worker`).

### 7.5 Keep a copy off the server

The two files hold the **only copy** of your passwords and encryption key. If the VPS were lost or
wiped, your database backups would be useless without them:

- `DATA_ENCRYPTION_KEY` lost → every stored Razorpay/WhatsApp/AI credential is **unreadable for good**.
- `AUTH_SECRET` / `ADMIN_AUTH_SECRET` lost → everyone is signed out (recoverable, but disruptive).
- Database passwords lost → recoverable only with root access to the server.

If you copied the 11 lines from 7.1 into your password manager, the secrets are already safe. Also save
the two finished files there, which is the simplest way:

```bash
cat /opt/zemmer/infra/hostinger/.env        # select all → copy → paste into the secure note
cat /opt/zemmer/infra/hostinger/app.env     # same
```

Or download both to your laptop (run this **on your laptop**, not on the server) and keep them in an
encrypted folder:

```bash
mkdir -p zemmer-secrets
scp deploy@<VPS_IP>:/opt/zemmer/infra/hostinger/.env deploy@<VPS_IP>:/opt/zemmer/infra/hostinger/app.env ./zemmer-secrets/
```

Update the copy every time you change either file (for example after adding Razorpay keys).

---

## 8. First deploy

```bash
cd /opt/zemmer
bash infra/hostinger/release.sh
```

What it does, in order (the first run takes about **20–40 minutes** on KVM 2, mostly image builds and
package downloads; later releases reuse the build cache):

1. Builds `web`, `admin`, `worker` and `tools` **one at a time** (parallel builds can run a small VPS
   out of memory). Expect about 3.5 GB of images in total.
2. Starts `postgres`, `redis` and `minio`. On the very first start Postgres runs
   `postgres-init/10-roles.sh`, which creates `gym_owner`, `gym_app` and `gym_platform`.
3. Creates the private bucket and a storage key limited to that bucket (`minio-init`).
4. Applies the database migrations as `gym_owner` (`prisma migrate deploy`): it ends with
   `All migrations have been successfully applied.`
5. Starts `web`, `admin`, `worker` and `caddy` and waits until the apps are healthy. (Shared VPS with
   `COMPOSE_FILE` set: no `caddy`; continue with
   [Appendix C](#appendix-c-server-already-runs-nginx-shared-vps).)

It ends with `docker compose ps`. Every service should be up and the apps `healthy`:

```
SERVICE   STATUS
admin     Up (healthy)
caddy     Up
minio     Up (healthy)
postgres  Up (healthy)
redis     Up (healthy)
web       Up (healthy)
worker    Up (healthy)
```

### 8.1 What data the production database starts with

- **No gyms, no gym owners, no members, no demo data.** Gym owners create their own accounts by signing
  up at `https://admin.zemmer.in/sign-up`.
- The migrations add only **platform reference data**: the feature catalogue, the starter SaaS plans
  and their prices, and default platform settings. Review and change these in the platform console
  (**Plans & features**, **Billing**) before you invite gyms.
- **Never run `pnpm db:seed` on this server.** It is for development demos. It refuses to run in
  production anyway (`Refusing to seed demo data: NODE_ENV is production.`, checked).

### 8.2 Create your platform admin (the only account you create by hand)

The platform console has no sign-up; this is the only way in.

```bash
cd /opt/zemmer/infra/hostinger
docker compose run --rm tools pnpm platform:create-admin
```

It asks for your email, name and a password (at least 12 characters; nothing is echoed) and prints
`Created Super Admin <email>.` Every sign-in also sends a 6-digit code to that email, so use a real
mailbox. Run it again later to add another platform admin or to reset a password.

### 8.3 Smoke test

```bash
curl -s https://admin.zemmer.in/api/health      # {"status":"ok","checks":{"database":"ok"}}
curl -s https://platform.zemmer.in/api/health   # {"status":"ok","checks":{"database":"ok"}}
curl -sI http://admin.zemmer.in | head -1        # HTTP/1.1 308 Permanent Redirect (to https)
curl -s -o /dev/null -w "%{http_code}\n" https://files.zemmer.in/minio/health/live   # 200
docker compose exec worker wget -qO- http://127.0.0.1:4100/health   # {"status":"ok","checks":{"redis":"ok","database":"ok"}}
```

Then in a browser:

1. `https://platform.zemmer.in` → sign in with the admin from 8.2 → enter the emailed code.
2. Platform console → **System health**: every queue shows `ok`, nothing failed, outbox "Nothing waiting".
3. `https://admin.zemmer.in/sign-up` → sign up a **test gym** with a mailbox you control → enter the
   emailed code → finish "Set up your gym".
4. In that gym: **Settings** → **Upload logo** (PNG/JPEG/WebP ≤ 1 MB) → "Logo updated." Reload: the
   logo shows. This proves `files.zemmer.in`, the bucket and the presigned uploads work.
5. On a phone, open `https://admin.zemmer.in/m/` and check the member app loads.

When all five pass, the deploy is done. Afterwards, **suspend** the test gym in the platform console
(**Tenants** → the gym → **Suspend**) so it can't be used as a real customer.

---

## 9. Connect the integrations

| Integration                                          | Where                                                                | URL / value to register                                                                                                                     |
| ---------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Resend (email)                                       | resend.com → Domains: verify `zemmer.in` (SPF + DKIM)                | Needed before 8.3                                                                                                                           |
| Razorpay: Zemmer's own account (gyms' subscriptions) | Razorpay → Account & Settings → Webhooks                             | `https://platform.zemmer.in/api/webhooks/razorpay-platform`, all `subscription.*` events, same secret as `PLATFORM_RAZORPAY_WEBHOOK_SECRET` |
| Razorpay: each gym's own account                     | The gym: Settings → Online payments (the page shows its webhook URL) | `https://admin.zemmer.in/api/webhooks/razorpay/<id>`                                                                                        |
| Google sign-in (gym staff)                           | Google Cloud Console → Credentials → OAuth client (Web)              | Redirect URI `https://admin.zemmer.in/api/auth/callback/google`                                                                             |
| WhatsApp (Meta Cloud API)                            | developers.facebook.com → your app → WhatsApp → Configuration        | Callback `https://admin.zemmer.in/api/webhooks/whatsapp`, verify token = `META_WEBHOOK_VERIFY_TOKEN`                                        |
| AI Copilot                                           | Platform console → **AI provider** (see `docs/RUNBOOKS.md`)          | Stored encrypted in the database, not in env                                                                                                |

After editing `app.env`, apply it (no rebuild needed):

```bash
cd /opt/zemmer/infra/hostinger && docker compose up -d web admin worker
```

Then: platform console → Billing → Setup → **Create plans in Razorpay**. Start with `rzp_test_` keys and
switch to `rzp_live_` keys only after a full test payment.

---

## 10. Release a new version

On your side: merge to `main`, check CI is green, tag it (`git tag v0.5.0 && git push --tags`). On the VPS:

```bash
cd /opt/zemmer
bash infra/hostinger/release.sh v0.5.0
```

The old containers keep serving while the new images build. Migrations run before the new containers
start, and the only downtime is the few seconds each container takes to restart. Then repeat the health
`curl`s from 8.3.

Rules that keep this safe (from `docs/RUNBOOKS.md`):

- Migrations are additive (expand → contract). A release never drops or renames something the previous
  release still uses.
- **Never** run `prisma migrate reset`, `docker compose down -v` or `docker volume rm` on this server:
  they delete the data.

### Roll back

```bash
bash infra/hostinger/release.sh v0.4.0        # the previous tag
```

The previous code runs against the newer schema, which the expand → contract rule keeps compatible. Do
not roll migrations back. If a migration itself is wrong, write a new forward migration.

### Free disk space after releases

```bash
docker image prune -f            # untagged old images only; safe
docker builder prune -f --filter until=168h
df -h /
```

---

## 11. Backups and restore

You need **two layers**: Hostinger's VPS backups (the whole disk), and the app's own nightly dumps,
copied off the server.

### 11.1 Hostinger backups

hPanel → VPS → **Manage** → **Backups & Monitoring** → **Snapshots & Backups**. Weekly backups are on
by default (daily is a paid upgrade); up to four are kept. Take a **snapshot** before risky changes
(only one exists at a time, and it expires after a day). Restoring one **overwrites the whole VPS**, and
these backups are not encrypted at rest.

### 11.2 Nightly app backup

`backup.sh` writes to `infra/hostinger/backups/`:

- `gym-<time>.dump`: a full Postgres dump (custom format), checked to be readable;
- `files-<time>.tar.gz`: all uploaded files.

It keeps 14 days (change with `KEEP_DAYS=30`). Test it once, then schedule it:

```bash
bash /opt/zemmer/infra/hostinger/backup.sh
# → "… backup ok: gym-20261216T170159Z.dump (620K), files-20261216T170159Z.tar.gz"
crontab -e
# add this line (02:30 UTC every night):
30 2 * * * bash /opt/zemmer/infra/hostinger/backup.sh >> /home/deploy/zemmer-backup.log 2>&1
```

**Copy the backups off the server.** A backup on the same disk does not survive losing the VPS. The
simplest way is from a machine you control, on a schedule:

```bash
rsync -av deploy@<VPS_IP>:/opt/zemmer/infra/hostinger/backups/ ./zemmer-backups/
```

(Or push them to object storage with `rclone`: Cloudflare R2, Backblaze B2, S3.) The dumps contain
member personal data: keep the copies private and encrypted.

### 11.3 Restore drill (do one before go-live, then every quarter)

Restores the latest dump into a **separate** database and compares it with the live one. It changes
nothing live.

```bash
cd /opt/zemmer/infra/hostinger
f=$(ls backups/gym-*.dump | tail -1)
docker compose exec -T postgres createdb -U postgres -O gym_owner gym_restore
docker compose exec -T postgres pg_restore -U postgres -d gym_restore --exit-on-error < "$f"
for db in gym gym_restore; do
  docker compose exec -T postgres psql -U postgres -d $db -Atc \
    "select '$db', (select count(*) from platform.tenant), (select count(*) from app.member_profile), (select max(created_at) from app.audit_log)"
done
docker compose exec -T postgres dropdb -U postgres gym_restore
```

The two lines should match (unless something happened since the dump). Record the date, the dump used,
the time taken and the counts in `docs/IMPLEMENTATION_STATUS.md`.

### 11.4 Real recovery (data lost or damaged)

⚠️ This replaces the live database. Get the product owner's go-ahead, and take a fresh `backup.sh` of
the current state first.

```bash
cd /opt/zemmer/infra/hostinger
f=backups/gym-<time>.dump                         # the dump to go back to
docker compose stop web admin worker
docker compose exec -T postgres dropdb -U postgres --force gym
docker compose exec -T postgres createdb -U postgres -O gym_owner gym
docker compose exec -T postgres pg_restore -U postgres -d gym --exit-on-error < "$f"
# Database-level permissions are not part of a dump; put them back:
docker compose exec -T postgres psql -U postgres -d gym \
  -c "REVOKE ALL ON DATABASE gym FROM PUBLIC" -c "GRANT CONNECT ON DATABASE gym TO gym_app, gym_platform"
docker compose up -d web admin worker
```

Uploaded files (only if they were lost):

```bash
docker compose stop minio
docker run --rm -v zemmer_minio-data:/data -v "$PWD/backups":/backup alpine \
  sh -c "rm -rf /data/* /data/.minio.sys && tar xzf /backup/files-<time>.tar.gz -C /data"
docker compose up -d minio
```

Payments made at Razorpay after the dump are pulled back in by reconciliation (nightly, or Payments →
Reconciliation → "Check with Razorpay now" in each gym).

---

## 12. Day-to-day operations

All commands run from `/opt/zemmer/infra/hostinger`.

| Task                                  | Command                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------- |
| Status                                | `docker compose ps`                                                     |
| Logs (follow)                         | `docker compose logs -f --tail=100 web` (or `admin`, `worker`, `caddy`) |
| Errors only (JSON logs)               | `docker compose logs --no-log-prefix web \| grep -E '"level":(50\|60)'` |
| Restart one app                       | `docker compose restart worker`                                         |
| Apply an `app.env` change             | `docker compose up -d web admin worker`                                 |
| Add a platform admin / reset password | `docker compose run --rm tools pnpm platform:create-admin`              |
| Rebuild KPI rollups                   | `docker compose run --rm tools pnpm metrics:rebuild`                    |
| Database shell (careful)              | `docker compose exec postgres psql -U postgres -d gym`                  |
| Disk usage                            | `df -h / && docker system df`                                           |

Logs are kept per container, at most 5 × 10 MB (set in `compose.yml`).

**Uptime monitoring:** point a free external monitor (UptimeRobot, Better Stack, …) at
`https://admin.zemmer.in/api/health` and `https://platform.zemmer.in/api/health`. Both check the database
and return HTTP 503 when it is down. Platform console → **System health** shows queue depths, failed jobs
(with Retry) and webhook counters. The log messages worth alerting on are listed in
`infra/staging/README.md` (`webhook rejected`, `job failed`, `reconciliation found differences`).

**Server updates and reboots:** `unattended-upgrades` installs security updates. Reboot now and then
(`sudo reboot`); every service has `restart: unless-stopped` and comes back on its own. Check with
`docker compose ps` afterwards.

---

## 13. Troubleshooting

| Symptom                                                                                              | Cause and fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Certificate error in the browser / caddy logs `challenge failed`                                     | DNS doesn't point at the VPS, or 80/443 aren't open in the Hostinger firewall. Fix it, then `docker compose restart caddy`. On Cloudflare use "DNS only"                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `release.sh` ends with `failed to bind host port 0.0.0.0:80/tcp: address already in use` (or `:443`) | Another program holds the port. Find it: `sudo ss -ltnp \| grep -E ':(80\|443)\s'` and `docker ps --format '{{.Names}} {{.Ports}}'`. **If it is a web server that serves other sites, don't stop it:** follow [Appendix C](#appendix-c-server-already-runs-nginx-shared-vps). Only if nothing else needs it: `sudo systemctl stop nginx && sudo systemctl disable nginx` (or `apache2` / `caddy`), or for a leftover container `docker stop <name> && docker rm <name>`; then `docker compose up -d caddy`. Either way there is no need to re-run the build: it and the migrations already finished |
| A page shows an error and the logs say `Invalid environment configuration`                           | Each line names a bad setting in `app.env` or `.env`. Fix it, then `docker compose up -d web admin worker`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `RESEND_API_KEY: required when EMAIL_PROVIDER=resend`                                                | Put the Resend key in `app.env`, then `docker compose up -d web admin worker`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `release.sh` stops in `pnpm install` with `ERR_PNPM_META_FETCH_FAIL` / `fetch failed`                | A network hiccup reaching the npm registry (pnpm checks every package). Nothing changed on the running site: run `release.sh` again                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Build killed / `exit code 137` during `release.sh`                                                   | Out of memory: check that swap is on (`free -h`), or move to a bigger plan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `password authentication failed for user "gym_app"`                                                  | A password in `.env` was changed after the database was created. Put the old value back (from your off-server copy), or set the new one in Postgres: `docker compose exec postgres psql -U postgres -c "ALTER ROLE gym_app PASSWORD '<value from .env>'"`                                                                                                                                                                                                                                                                                                                                           |
| Migrations fail                                                                                      | `docker compose run --rm tools pnpm db:deploy` shows the error. Never "fix" it with `migrate reset`; restore a backup or write a forward migration                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Logo upload fails in the browser                                                                     | `curl -s -o /dev/null -w "%{http_code}" https://files.zemmer.in/minio/health/live` must print 200. Check the `files` DNS record, and `docker compose logs minio-init`                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Sign-in code emails don't arrive                                                                     | Resend dashboard → Logs. Addresses on test domains (`example.com`, `.test`, …) are never sent by design                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `docker compose up -d --wait` (no service names) reports `minio-init exited (0)`                     | Expected: `minio-init` is a one-shot job. Name the services (`… --wait web admin worker caddy`) as `release.sh` does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Visitor IPs in audit logs all look the same                                                          | Something (e.g. Cloudflare proxy) sits in front of Caddy. Use "DNS only", or configure Caddy `trusted_proxies`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Disk full                                                                                            | `docker image prune -f`, `docker builder prune -f`, lower `KEEP_DAYS`, move backups off the server                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

---

## 14. Security checklist (before go-live)

- [ ] Hostinger firewall active: only 22, 80, 443 open. `nmap -Pn <VPS_IP>` from outside shows nothing else.
- [ ] SSH: keys only (`PasswordAuthentication no`). Ideally port 22 allowed only from your IP.
- [ ] `.env` and `app.env` are mode 600, not in git (`git status` shows nothing), and copied off-server.
- [ ] All three `*_FAKE_ENABLED` are `false` (the apps refuse to run otherwise).
- [ ] Every secret is a freshly generated value; none of the `dev-only-…` values from the root `.env.example`.
- [ ] Only your platform admin account exists (platform console → no unexpected admins); no demo data seeded.
- [ ] Razorpay webhook secrets set; test-mode keys until a full test payment has succeeded.
- [ ] Optional: limit `platform.zemmer.in` to your office/VPN IPs (commented block in `Caddyfile`).
- [ ] `backup.sh` in cron, off-server copy scheduled, one restore drill done and recorded.
- [ ] External uptime monitor on both `/api/health` URLs.
- [ ] Open items in `docs/IMPLEMENTATION_STATUS.md` reviewed (e.g. the pending Next.js upgrade).

---

## Appendix A: Use managed S3 or R2 instead of MinIO

MinIO on the VPS keeps everything in one place. To move files to Cloudflare R2, AWS S3 or another
S3-compatible store instead:

1. Create a **private** bucket and an access key limited to it. Add a CORS rule allowing `POST` from
   `https://admin.zemmer.in` (browser uploads).
2. In `compose.yml`, for `web` and `worker`, set `S3_ENDPOINT` to the provider's endpoint (on AWS S3,
   remove the `S3_ENDPOINT` line and set `S3_FORCE_PATH_STYLE: "false"`). Set `S3_BUCKET`,
   `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` in `.env` and `S3_REGION` in `app.env` (`auto` for R2).
3. Remove the `minio` and `minio-init` services, `minio` from caddy's `depends_on`, the caddy network
   alias, the `{$FILES_HOST}` block in `Caddyfile` and the files part of `backup.sh`. Copy existing
   files across with `mc mirror` or `rclone` first.

## Appendix B: Hostinger's Docker Manager

Once the stack runs, hPanel → VPS → **Docker Manager** → **Projects** shows it (project `zemmer`) and can
show logs and restart containers. Deploy and update with **SSH and `release.sh`** only: a release builds
four images from this monorepo and runs the migrations before the apps restart, which a plain
`compose up` from the Docker Manager does not do. Don't press **Delete** on the project there: it removes
the containers.

## Appendix C: Server already runs nginx (shared VPS)

Use this when the VPS's own nginx already listens on 80/443 for other projects. Caddy is then switched
off; the host's nginx serves the three Zemmer names and `certbot` gets their certificates. Zemmer's
containers publish only on `127.0.0.1` (not reachable from the internet), on three ports nothing else
uses:

| Name                 | nginx proxies to | Container   |
| -------------------- | ---------------- | ----------- |
| `admin.zemmer.in`    | `127.0.0.1:3110` | web :3000   |
| `platform.zemmer.in` | `127.0.0.1:3111` | admin :3001 |
| `files.zemmer.in`    | `127.0.0.1:9110` | minio :9000 |

Everything else in this guide stays the same (settings files, migrations, first platform admin,
backups, releases). Run the commands from `infra/hostinger` in **your** copy of the repo (this guide
writes `/opt/zemmer`; if you cloned somewhere else, e.g. `~/zemmer-monorepo`, use that path).

### C.1 Switch Zemmer to nginx mode

```bash
cd /opt/zemmer/infra/hostinger
git pull                      # brings compose.nginx.yml, nginx/zemmer.conf and the updated release.sh

# 1. One setting: tells docker compose (and release.sh) to use the nginx override from now on.
grep -q '^COMPOSE_FILE=' .env || echo 'COMPOSE_FILE=compose.yml:compose.nginx.yml' >> .env
docker compose config --services     # caddy must NOT be in the list

# 2. Remove the Caddy container left over from a failed start (harmless if there is none).
docker rm -f zemmer-caddy-1 2>/dev/null || true

# 3. The three local ports must be free (no output = free).
ss -ltnp | grep -E ':(3110|3111|9110)\s'

# 4. Start (or restart) the apps with their local ports.
bash release.sh
```

If step 3 printed something, pick other ports: add `WEB_LOCAL_PORT=…`, `ADMIN_LOCAL_PORT=…` and
`FILES_LOCAL_PORT=…` to `.env` and use the same numbers in `nginx/zemmer.conf`.

With nothing changed in the code, `release.sh` reuses the build cache (a few minutes), finds no new
migrations, and recreates the containers with their local ports. When it finishes, check that the apps
answer locally:

```bash
curl -s http://127.0.0.1:3110/api/health; echo     # {"status":"ok",...}
curl -s http://127.0.0.1:3111/api/health; echo     # {"status":"ok",...}
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:9110/minio/health/live    # 200
docker compose ps                                  # web/admin/minio show 127.0.0.1:… ports; no caddy
```

### C.2 Add the nginx site

```bash
sudo cp nginx/zemmer.conf /etc/nginx/conf.d/zemmer.conf
sudo nginx -t                     # must end with "test is successful"
sudo systemctl reload nginx       # reload, not restart: the other sites stay up
```

If `nginx -t` fails, it names the file and line; fix it or `sudo rm /etc/nginx/conf.d/zemmer.conf`
before reloading, so the other sites are never affected. If your nginx keeps its sites somewhere else
(`sudo nginx -T | grep -n include` shows what it reads), put the file there instead.

Quick test over plain HTTP (before certificates):

```bash
curl -s http://admin.zemmer.in/api/health; echo
```

**`502 Bad Gateway`** on a RHEL-family server (AlmaLinux, Rocky, CentOS; prompt like `[root@srv… ]#`)
is usually SELinux stopping nginx from connecting to the local ports:

```bash
getenforce                                    # Enforcing?
sudo setsebool -P httpd_can_network_connect 1
```

### C.3 HTTPS certificates with certbot

Check if certbot is already there (it usually is when other sites on the server use HTTPS):

```bash
certbot --version
```

If not, install it: AlmaLinux/Rocky/CentOS `sudo dnf install -y epel-release && sudo dnf install -y certbot python3-certbot-nginx`;
Ubuntu/Debian `sudo apt install -y certbot python3-certbot-nginx`. Then:

```bash
sudo certbot --nginx -d admin.zemmer.in -d platform.zemmer.in -d files.zemmer.in --redirect
sudo nginx -t && sudo systemctl reload nginx
```

certbot adds the HTTPS parts and the HTTP→HTTPS redirect to `/etc/nginx/conf.d/zemmer.conf` and renews
the certificates on its own timer (`sudo certbot renew --dry-run` tests renewal). `ACME_EMAIL` in `.env`
is not used in this mode, but leave it set (`compose.yml` needs it).

### C.4 Check it, then carry on

```bash
curl -s https://admin.zemmer.in/api/health; echo
curl -s https://platform.zemmer.in/api/health; echo
curl -s -o /dev/null -w "%{http_code}\n" https://files.zemmer.in/minio/health/live    # 200
curl -sI http://admin.zemmer.in | head -1                                             # 301 to https
```

Then continue with [8.2 Create your platform admin](#82-create-your-platform-admin) and the
[8.3 smoke test](#83-smoke-test). The logo upload in 8.3 is what proves `files.zemmer.in` works through
nginx.

### C.5 What differs from the Caddy setup

- **Releases:** unchanged: `bash infra/hostinger/release.sh`. It reads `COMPOSE_FILE` from `.env` and does not start Caddy.
- **Certificates:** certbot renews them, not Caddy. The `zemmer_caddy-data` volume is unused.
- **The live nginx file** now holds certbot's HTTPS lines. Don't copy `nginx/zemmer.conf` over it
  again; edit `/etc/nginx/conf.d/zemmer.conf` itself (or copy, then run the certbot command again).
- **Restricting `platform.zemmer.in` to your IPs:** the commented `allow`/`deny` lines in
  `/etc/nginx/conf.d/zemmer.conf`, not the `Caddyfile`.
- **Logs:** `/var/log/nginx/` for the proxy; `docker compose logs web admin worker` as before.
- **Other projects on the same server** may publish databases or Redis on `0.0.0.0` (`docker ps`
  shows `0.0.0.0:5434->5432` and the like). Docker's published ports bypass the server's own
  firewall, so keep the **Hostinger firewall** (section 3) active with only 22, 80 and 443 open.
  Zemmer's own Postgres, Redis and MinIO publish nothing to the internet.

---

## Verification record

Run on 2026-12-16, Windows 11 + Docker Desktop (8 CPU, 8 GB), commit `0b783c7` plus these files, with
compose project `zemmer-verify`, **empty volumes**, and `app/admin/files.zemmer.localhost` standing in for
the real host names. A local-only override (not in the repo) swapped Let's Encrypt for Caddy's internal
CA, let the apps skip TLS verification for that CA, and caught email in Mailpit instead of Resend.

| Step                                                                        | Result                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `init-env.sh`; a second run                                                 | Files written, all secrets 64-hex; second run refused (exit 1)                                                                                                                                                                                                                                                            |
| Section 7 by hand: 7.1 generator, the two templates, 7.4 checks             | 11 secrets × 64 hex; `grep PASTE_` empty; `compose config` OK; web, admin and worker settings schemas accept the files in production mode (zemmer.in hosts); a leftover placeholder is rejected                                                                                                                           |
| `docker compose config`                                                     | Valid; each app gets only its own database URL                                                                                                                                                                                                                                                                            |
| Image builds (web, admin, worker, tools)                                    | All built (web 19 min, admin 6, worker 3, tools 5; one earlier admin attempt failed on a local network outage and passed on retry)                                                                                                                                                                                        |
| Postgres first start                                                        | `10-roles.sh` ran; `gym_owner`/`gym_app`/`gym_platform` not superuser, no BYPASSRLS; `gym` owned by `gym_owner`                                                                                                                                                                                                           |
| Redis                                                                       | Refuses unauthenticated clients; `maxmemory-policy noeviction`                                                                                                                                                                                                                                                            |
| `release.sh` (no tag)                                                       | Builds → data services → `minio-init` → "All migrations have been successfully applied." (25 migrations, as `gym_owner`) → all apps healthy, 1 min 30 s with warm cache                                                                                                                                                   |
| Production guard                                                            | `PAYMENTS_FAKE_ENABLED=true` → `Invalid environment configuration … must not be enabled in production`                                                                                                                                                                                                                    |
| `pnpm db:seed` in the tools container                                       | `Refusing to seed demo data: NODE_ENV is production.`                                                                                                                                                                                                                                                                     |
| `pnpm platform:create-admin` (env-supplied)                                 | `Created Super Admin …`; database then had 1 platform user, **0 gyms**                                                                                                                                                                                                                                                    |
| Health through Caddy                                                        | Both `/api/health` → `{"status":"ok",…}`; worker → redis ok, database ok; HTTP → 308 to HTTPS; `X-Frame-Options: DENY`, `nosniff` present                                                                                                                                                                                 |
| Storage                                                                     | `files` host health 200; anonymous bucket listing 403; app key: other bucket / admin API → Access Denied, own bucket OK                                                                                                                                                                                                   |
| Browser (Playwright): platform admin sign-in + emailed code → System health | Pass; all 15 queues `ok`, no failures                                                                                                                                                                                                                                                                                     |
| Browser: gym owner sign-up → email code → onboarding                        | Pass                                                                                                                                                                                                                                                                                                                      |
| Browser: logo upload → `files` host (CORS) → presigned GET                  | Pass (MinIO 204; image loads)                                                                                                                                                                                                                                                                                             |
| Member PWA manifest                                                         | 200                                                                                                                                                                                                                                                                                                                       |
| `backup.sh`                                                                 | 620 KB dump (verified with `pg_restore --list`) + files archive containing the logo                                                                                                                                                                                                                                       |
| Restore drill (11.3)                                                        | 6 s; counts and latest audit time identical; `gym_app` grants intact                                                                                                                                                                                                                                                      |
| Real recovery (11.4) incl. files                                            | Database dropped and restored, files restored; all services healthy; restored logo present; full browser run passed again                                                                                                                                                                                                 |
| `docker compose down` + `up` (no `-v`)                                      | All data kept; all services back                                                                                                                                                                                                                                                                                          |
| Appendix C (nginx mode), 2026-12-17, project `zemmer-ngx`                   | With `COMPOSE_FILE` set: services listed without caddy; ports only on `127.0.0.1` 3110/3111/9110; `nginx -t` on `nginx/zemmer.conf` successful; through nginx: MinIO health 200, presigned upload 204, presigned download 200, too-large upload 400, tampered link 403, CORS header for `https://admin.zemmer.in` present |

**Only checkable on the real VPS:** Let's Encrypt issuance for the three zemmer.in names, the Hostinger
firewall rules, real email through Resend, build time and memory on your plan, and Razorpay/Meta
webhooks reaching the server. In nginx mode (Appendix C) also: certbot on the real host, SELinux, and the
gym app and platform console signed in through the host's nginx (the nginx test above covered file
storage only).
