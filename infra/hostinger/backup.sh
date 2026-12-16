#!/usr/bin/env bash
# Nightly backup on the VPS: Postgres (custom-format dump) + MinIO files, kept for $KEEP_DAYS days.
# Copy infra/hostinger/backups/ off the server as well (see docs/DEPLOY_HOSTINGER.md → Backups):
# a backup that lives only on the same disk does not survive losing the VPS.
#
#   bash infra/hostinger/backup.sh
#   crontab: 30 2 * * * bash /opt/zemmer/infra/hostinger/backup.sh >> /var/log/zemmer-backup.log 2>&1
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here"
KEEP_DAYS="${KEEP_DAYS:-14}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$here/backups"
mkdir -p "$out"
umask 077

# Inside the container the superuser connects over the local socket: no password needed.
docker compose exec -T postgres pg_dump -U postgres -d gym --format=custom \
  > "$out/gym-$stamp.dump"
# A dump that cannot be listed is not a backup.
docker compose exec -T postgres pg_restore --list < "$out/gym-$stamp.dump" > /dev/null

# Files: tar of the MinIO volume, read through a throwaway container.
docker run --rm -v "${COMPOSE_PROJECT_NAME:-zemmer}_minio-data":/data:ro -v "$out":/backup alpine \
  tar czf "/backup/files-$stamp.tar.gz" -C /data .

find "$out" -type f \( -name 'gym-*.dump' -o -name 'files-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete
echo "$(date -u +%FT%TZ) backup ok: gym-$stamp.dump ($(du -h "$out/gym-$stamp.dump" | cut -f1)), files-$stamp.tar.gz"
