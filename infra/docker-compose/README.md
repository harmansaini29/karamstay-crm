# KaramStay — Turnkey AWS Lightsail / Cloud Production Stack

This directory contains the production-ready Docker Compose stack to run KaramStay on **AWS Lightsail (`ap-south-1` Mumbai)** or any Ubuntu 22.04/24.04 VPS.

Defaults in `docker-compose.prod.yml` are tuned for **$7/mo (1 GB RAM / 2 vCPU)** with automatic 2 GB swap, and scale seamlessly to **$12 (2 GB)** or **$24 (4 GB)** by updating `WEB_WORKERS`, `PG_SHARED_BUFFERS`, and `REDIS_MAXMEMORY` in `.env.production`.

---

## Quick Start (5 Minutes to Live)

### 1. Prepare Ubuntu Server & Install Docker
```bash
sudo apt-get update && sudo apt-get upgrade -y
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker
```

### 2. Clone Repository & Configure Secrets
```bash
git clone https://github.com/harmansaini29/karamstay-crm.git
cd karamstay-crm/infra/docker-compose
cp .env.production.example .env.production
nano .env.production
```
Fill in:
- `DB_PASSWORD` (strong password, no `@` or `/` URL chars)
- `JWT_SECRET_KEY` (generate with `openssl rand -hex 32`)
- `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
- `HDFC_1_WEBHOOK_SECRET` (exact Basic Auth password configured in HDFC SmartGateway)
- `WHATSAPP_CLOUD_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`

### 3. Deploy All Containers + Run Migrations
```bash
chmod +x deploy.sh backup.sh
./deploy.sh
```

### 4. Verify Endpoints
```bash
curl -s http://localhost/healthz
# Returns: {"status":"ok"}
```
- **Public Verification Website (for HDFC):** `https://<YOUR_DOMAIN>/` (`/privacy-policy`, `/terms`, `/refund-policy`, `/contact`)
- **Owner Command Portal:** `https://<YOUR_DOMAIN>/owner/`
- **HDFC SmartGateway Webhook URL:** `https://<YOUR_DOMAIN>/api/v1/payments/webhook/smart-collect`

---

## Automated Nightly Database Backups

Add a daily cron job (`crontab -e`) on Ubuntu so PostgreSQL is dumped & uploaded to AWS S3 every night at 03:30 AM IST (`22:00 UTC`):
```cron
0 22 * * * /home/ubuntu/karamstay-crm/infra/docker-compose/backup.sh >> /var/log/karamstay-backup.log 2>&1
```

---

## Enabling Free HTTPS (Let's Encrypt SSL)

Once your domain DNS `A` record points to your Lightsail Static IP:
```bash
docker run -it --rm --name certbot \
  -p 80:80 \
  -v "$(pwd)/certbot_conf:/etc/letsencrypt" \
  -v "$(pwd)/certbot_www:/var/www/certbot" \
  certbot/certbot certonly --standalone \
  -d yourdomain.in -d www.yourdomain.in
```
Then add the `listen 443 ssl;` server block in `nginx.conf` (or place Cloudflare Free SSL Full/Strict in front).
