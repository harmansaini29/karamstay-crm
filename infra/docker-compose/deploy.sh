#!/bin/bash
# ==============================================================================
# KaramStay — Turnkey 1-Command Production Deployment Script
# ==============================================================================
set -e

echo "🚀 [KaramStay] Starting Production Deployment..."

if [ ! -f .env.production ]; then
    echo "⚠️ .env.production not found! Copying from .env.production.example..."
    cp .env.production.example .env.production
    echo "❗ Please edit infra/docker-compose/.env.production with your DB password and secrets, then rerun ./deploy.sh"
    exit 1
fi

echo "📦 [1/4] Pulling latest containers and building backend..."
docker compose -f docker-compose.prod.yml build --no-cache backend

echo "🗄️ [2/4] Starting PostgreSQL and Redis..."
docker compose -f docker-compose.prod.yml up -d postgres redis

echo "⏳ Waiting for PostgreSQL to be healthy..."
docker compose -f docker-compose.prod.yml exec -T postgres sh -c "until pg_isready -U \${POSTGRES_USER}; do sleep 1; done"

echo "🔄 [3/4] Running Alembic Database Migrations..."
docker compose -f docker-compose.prod.yml run --rm backend alembic upgrade head

echo "🌐 [4/4] Launching Backend & Nginx Reverse Proxy..."
docker compose -f docker-compose.prod.yml up -d

echo "✅ [KaramStay] Production Deployment Complete!"
echo "👉 Health Check: http://localhost/healthz"
echo "👉 Owner Portal: http://localhost"
echo "👉 API Swagger Docs: http://localhost/api/v1/docs"
