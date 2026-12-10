# KaramStay — Turnkey AWS Lightsail / Cloud Production Stack

This directory contains the production-ready Docker Compose stack to run KaramStay on **AWS Lightsail (`ap-south-1` Mumbai)** or any Ubuntu 22.04/24.04 VPS for **`karamstay.in`** & **`api.karamstay.in`**.

Defaults in `docker-compose.prod.yml` are tuned for **$7/mo (1 GB RAM / 2 vCPU)** with automatic 2 GB swap, and scale cleanly to **$12 (2 GB)** or **$24 (4 GB)** by updating `WEB_WORKERS`, `PG_SHARED_BUFFERS`, and `REDIS_MAXMEMORY` in `.env.production`.

---

## Step 1: Point Hostinger DNS (`karamstay.in`) to Lightsail

In AWS Lightsail Networking:
- Attach a **Static IP** to `karamstay-prod`
- Open TCP ports **`80`** (HTTP), **`443`** (HTTPS), and **`22`** (SSH)

In **Hostinger -> Domains -> `karamstay.in` -> DNS / Nameservers**:
- Add **`A`** record `@` -> `<YOUR_LIGHTSAIL_STATIC_IP>`
- Add **`A`** record `www` -> `<YOUR_LIGHTSAIL_STATIC_IP>`
- Add **`A`** record `api` -> `<YOUR_LIGHTSAIL_STATIC_IP>`

---

## Step 2: Prepare Ubuntu Server & Deploy Stack

```bash
sudo apt-get update && sudo apt-get upgrade -y
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker

git clone https://github.com/harmansaini29/karamstay-crm.git
cd karamstay-crm/infra/docker-compose
cp .env.production.example .env.production
nano .env.production
```

Fill in `.env.production`:
- `DB_PASSWORD` (strong password, no `@` or `/` URL chars)
- `JWT_SECRET_KEY` (generate with `openssl rand -hex 32`)
- `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
- `HDFC_1_WEBHOOK_SECRET` (exact Basic Auth password configured in HDFC SmartGateway)
- `WHATSAPP_CLOUD_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`

Deploy:
```bash
chmod +x deploy.sh backup.sh init-ssl.sh
./deploy.sh
```

Create the initial Owner login account (`jasmeetsaini32@gmail.com`):
```bash
docker exec -it karamstay_backend python scripts/create_owner.py \
  --email jasmeetsaini32@gmail.com \
  --name "Jasmeet Singh Saini" \
  --phone "+919833111626" \
  --password "<STRONG_OWNER_PASSWORD>"
```

---

## Step 3: Enable Free HTTPS (Let's Encrypt SSL + HSTS + Auto-Redirect)

Once Hostinger DNS `A` records resolve to your Lightsail Static IP:
```bash
./init-ssl.sh
```

This issues one multi-domain TLS certificate for `karamstay.in`, `www.karamstay.in`, and `api.karamstay.in`, activates `nginx.ssl.conf`, enables HTTP -> HTTPS 301 redirects, TLS 1.2/1.3, HSTS, and reloads Nginx cleanly.

Live URLs after SSL:
- **Public Verification Website (HDFC):** `https://karamstay.in/` (`/privacy-policy`, `/terms`, `/refund-policy`, `/contact`)
- **Owner Command Portal:** `https://karamstay.in/owner/`
- **Mobile API Base URL:** `https://api.karamstay.in/api/v1`
- **HDFC Webhook URL:** `https://api.karamstay.in/api/v1/payments/webhook/smart-collect`

---

## Step 4: Automated Backups & SSL Renewal (`crontab -e`)

```cron
# Nightly encrypted Postgres dump + optional AWS S3 sync (03:30 AM IST / 22:00 UTC)
0 22 * * * /home/ubuntu/karamstay-crm/infra/docker-compose/backup.sh >> /var/log/karamstay-backup.log 2>&1

# Daily SSL certificate renewal check + Nginx reload
0 3 * * * docker run --rm -v /home/ubuntu/karamstay-crm/infra/docker-compose/certbot_conf:/etc/letsencrypt -v /home/ubuntu/karamstay-crm/infra/docker-compose/certbot_www:/var/www/certbot certbot/certbot renew --quiet && docker exec karamstay_nginx nginx -s reload >> /var/log/karamstay-ssl.log 2>&1
```

---

## Step 5: Free Firebase Push Notifications (FCM — Works Without AWS)

1. In [Firebase Console](https://console.firebase.google.com/), create project **KaramStay** (or open existing).
2. **Backend (`.env.production`):** Project Settings -> **Service accounts** -> **Generate new private key** (JSON). Paste minified JSON into `FIREBASE_SERVICE_ACCOUNT_JSON` (or mount file at `FIREBASE_SERVICE_ACCOUNT_FILE`).
3. **Android App (`apps/mobile/`):** Project Settings -> **Add Android app** (`com.karamstay.app`) -> download `google-services.json` -> save as `apps/mobile/google-services.json` and add `"googleServicesFile": "./google-services.json"` under `expo.android` in `apps/mobile/app.json` before building EAS APK/AAB.
