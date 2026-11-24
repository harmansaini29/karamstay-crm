# KaramStay — Turnkey VPS / Cloud Production Deployment

This directory contains the production-ready Docker Compose stack to run KaramStay for **1,000+ tenants** on any standard Linux Cloud VPS (DigitalOcean, Linode/Akamai, Hetzner, AWS EC2, or any Ubuntu 22.04/24.04 server).

---

## 🚀 Quick Start (5 Minutes to Live)

### Step 1: Provision a Server
- **Recommended Spec:** 2 vCPU, 4 GB RAM, 50 GB SSD (e.g., DigitalOcean Bangalore `blr1` Droplet at $24/mo or Hetzner at €8/mo).
- **OS:** Ubuntu 22.04 LTS or Ubuntu 24.04 LTS.

### Step 2: Install Docker on the Server
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker
```

### Step 3: Clone Repository & Configure Environment
```bash
git clone https://github.com/harmansaini29/karamstay-crm.git
cd karamstay-crm/infra/docker-compose
cp .env.production.example .env.production
nano .env.production
```
*Set your `DB_PASSWORD`, `SECRET_KEY`, and `HDFC_1_WEBHOOK_SECRET`.*

### Step 4: Run Turnkey Deployment
```bash
chmod +x deploy.sh
./deploy.sh
```

### Step 5: Verify System Health
```bash
curl http://localhost/healthz
# Returns: {"status": "ok"}
```

Open your browser to your server's Public IP or domain:
- **Owner Command Portal:** `http://<SERVER_IP>/`
- **Backend API Docs:** `http://<SERVER_IP>/api/v1/docs`
- **HDFC SmartGateway Webhook URL:** `http://<SERVER_IP>/api/v1/payments/webhook/smart-collect`

---

## 🔒 Adding Free SSL (Let's Encrypt HTTPS)

Once you point your domain (e.g. `karamstay.com`) to the server IP:
```bash
docker run -it --rm --name certbot \
  -v "$(pwd)/certbot_conf:/etc/letsencrypt" \
  -v "$(pwd)/certbot_www:/var/www/certbot" \
  certbot/certbot certonly --webroot -w /var/www/certbot \
  -d karamstay.com -d api.karamstay.com
```
Then update `nginx.conf` to enable SSL.
