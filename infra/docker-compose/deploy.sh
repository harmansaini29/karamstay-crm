#!/bin/bash
# ==============================================================================
# KaramStay — Turnkey 1-Command Production Deployment Script (AWS Lightsail)
# ==============================================================================
set -e

echo "🚀 [KaramStay] Starting Production Deployment..."

# 1. Ensure 2 GB swapfile exists on 1 GB RAM instances so builds never OOM
if [ "$(swapon --show | wc -l)" -eq 0 ] && [ ! -f /swapfile ]; then
    echo "💾 [0/5] Creating 2 GB swapfile for memory safety on 1 GB Lightsail..."
    sudo fallocate -l 2G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
    sudo swapon /swapfile
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab > /dev/null
fi

if [ ! -f .env.production ]; then
    echo "⚠️ .env.production not found! Copying from .env.production.example..."
    cp .env.production.example .env.production
    echo "❗ Edit .env.production with your DB_PASSWORD, JWT_SECRET_KEY, and AWS S3 keys, then rerun ./deploy.sh"
    exit 1
fi

COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"

echo "📦 [1/4] Building KaramStay backend container..."
$COMPOSE build backend

echo "🗄️ [2/4] Starting PostgreSQL 16 and Redis 7..."
$COMPOSE up -d --wait postgres redis

echo "🔄 [3/4] Running Alembic database migrations..."
$COMPOSE run --rm backend alembic upgrade head

echo "🌐 [4/4] Launching Backend & Nginx Reverse Proxy..."
$COMPOSE up -d --wait

echo "✅ [KaramStay] Production Deployment Complete!"
$COMPOSE ps
echo "👉 Local Health Check: curl -s http://localhost/healthz"
