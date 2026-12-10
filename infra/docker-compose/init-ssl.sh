#!/bin/bash
# ==============================================================================
# KaramStay — Free Let's Encrypt SSL Setup for karamstay.in / api.karamstay.in
# ==============================================================================
# Prerequisites:
#   1. Hostinger DNS A records for @, www, and api point to this server IP.
#   2. Port 80 and Port 443 are open in AWS Lightsail firewall.
#   3. ./deploy.sh has already started the Nginx container on port 80.
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

DOMAIN="${DOMAIN:-karamstay.in}"
EMAIL="${SSL_EMAIL:-jasmeetsaini32@gmail.com}"
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"

mkdir -p certbot_conf certbot_www

if ! docker ps --format '{{.Names}}' | grep -qx "karamstay_nginx"; then
    echo "Starting Nginx HTTP bootstrap so Certbot ACME challenge can verify $DOMAIN..."
    cp nginx.conf active-nginx.conf
    $COMPOSE up -d nginx
fi

echo "Requesting Let's Encrypt SSL certificate for $DOMAIN, www.$DOMAIN, api.$DOMAIN..."
docker run --rm \
    -v "$SCRIPT_DIR/certbot_conf:/etc/letsencrypt" \
    -v "$SCRIPT_DIR/certbot_www:/var/www/certbot" \
    certbot/certbot certonly --webroot -w /var/www/certbot \
    --email "$EMAIL" \
    --agree-tos \
    --no-eff-email \
    --non-interactive \
    --expand \
    -d "$DOMAIN" \
    -d "www.$DOMAIN" \
    -d "api.$DOMAIN"

echo "Activating HTTPS + HSTS + TLS 1.2/1.3 configuration (nginx.ssl.conf)..."
cp nginx.ssl.conf active-nginx.conf

$COMPOSE exec -T nginx nginx -t
$COMPOSE exec -T nginx nginx -s reload

echo "SSL enabled cleanly!"
echo "Verify:"
echo "  curl -I https://$DOMAIN"
echo "  curl -s https://api.$DOMAIN/healthz"
echo ""
echo "Recommended auto-renewal cron (crontab -e):"
echo "  0 3 * * * docker run --rm -v $SCRIPT_DIR/certbot_conf:/etc/letsencrypt -v $SCRIPT_DIR/certbot_www:/var/www/certbot certbot/certbot renew --quiet && docker exec karamstay_nginx nginx -s reload >> /var/log/karamstay-ssl.log 2>&1"
