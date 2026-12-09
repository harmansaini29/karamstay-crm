#!/bin/bash
# ==============================================================================
# KaramStay — Automated PostgreSQL Backup (Local + Optional AWS S3 Offsite Sync)
# ==============================================================================
# Recommended cron on Ubuntu Lightsail (runs daily at 03:30 AM IST / 22:00 UTC):
#   0 22 * * * /home/ubuntu/karamstay-crm/infra/docker-compose/backup.sh >> /var/log/karamstay-backup.log 2>&1
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [ ! -f .env.production ]; then
    echo "❌ .env.production missing in $SCRIPT_DIR"
    exit 1
fi

# Safely parse .env.production without executing unquoted spaces (e.g. JSON values)
while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in
        ''|\#*) continue ;;
        *=*)
            key="${line%%=*}"
            val="${line#*=}"
            export "$key=$val"
            ;;
    esac
done < .env.production

BACKUP_DIR="${BACKUP_DIR:-$SCRIPT_DIR/backups}"
mkdir -p "$BACKUP_DIR"

TIMESTAMP="$(date -u +%Y%m%d_%H%M%S)"
FILENAME="karamstay_${DB_NAME:-karamstay_prod}_${TIMESTAMP}.sql.gz"
TARGET_PATH="$BACKUP_DIR/$FILENAME"

echo "🗄️ [$(date -u)] Starting PostgreSQL backup -> $FILENAME"

docker exec karamstay_postgres pg_dump \
    -U "${DB_USER:-karamstay_user}" \
    -d "${DB_NAME:-karamstay_prod}" \
    --no-owner \
    --no-acl \
    | gzip -9 > "$TARGET_PATH"

gzip -t "$TARGET_PATH"
echo "✅ Backup verified cleanly ($(du -h "$TARGET_PATH" | cut -f1))"

# Upload to AWS S3 if bucket and credentials are configured
if [ -n "${AWS_S3_BUCKET:-}" ] && [ -n "${AWS_ACCESS_KEY_ID:-}" ] && [ -n "${AWS_SECRET_ACCESS_KEY:-}" ]; then
    echo "☁️ Uploading backup to s3://${AWS_S3_BUCKET}/backups/db/${FILENAME}..."
    docker cp "$TARGET_PATH" "karamstay_backend:/tmp/${FILENAME}"
    docker exec karamstay_backend python -c "
import os, boto3
s3 = boto3.client(
    's3',
    region_name=os.environ.get('AWS_REGION', 'ap-south-1'),
    aws_access_key_id=os.environ['AWS_ACCESS_KEY_ID'],
    aws_secret_access_key=os.environ['AWS_SECRET_ACCESS_KEY'],
)
s3.upload_file('/tmp/${FILENAME}', os.environ['AWS_S3_BUCKET'], 'backups/db/${FILENAME}')
"
    docker exec karamstay_backend rm -f "/tmp/${FILENAME}"
    echo "✅ Offsite S3 backup complete."
fi

# Retain last 7 days of local compressed dumps
find "$BACKUP_DIR" -name "*.sql.gz" -type f -mtime +7 -delete
echo "🧹 Old local backups (>7 days) cleaned."
