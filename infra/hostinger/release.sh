#!/usr/bin/env bash
# Build, migrate and (re)start everything on the Hostinger VPS.
#
#   bash infra/hostinger/release.sh                # deploy what is checked out now
#   bash infra/hostinger/release.sh v0.4.0         # check out a tag/commit first, then deploy
#
# Order: build images (old containers keep serving) → start data services → migrate → restart apps.
# Migrations are additive (expand → contract), so the old containers keep working while they run.
# Never `prisma migrate reset` here.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"

for f in .env app.env; do
  [ -f "$here/$f" ] || { echo "infra/hostinger/$f is missing: create it first (docs/DEPLOY_HOSTINGER.md, section 7)." >&2; exit 1; }
done

cd "$repo"
if [ "${1:-}" != "" ]; then
  git fetch --tags origin
  git checkout --detach "$1"
fi
rev="$(git rev-parse --short HEAD)"

cd "$here"
# One image at a time: a Next.js build needs 2–3 GB of RAM; parallel builds can exhaust a small VPS.
for svc in web admin worker tools; do
  echo "==> building $svc ($rev)"
  docker compose build "$svc"
done

echo "==> starting data services"
docker compose up -d --wait postgres redis minio
docker compose run --rm minio-init

echo "==> applying database migrations"
docker compose run --rm tools pnpm db:deploy

echo "==> starting applications"
apps="web admin worker"
# Caddy only when it is switched on (not on a shared VPS behind the host's nginx: compose.nginx.yml).
if docker compose config --services | grep -qx caddy; then apps="$apps caddy"; fi
docker compose up -d --wait --remove-orphans $apps

docker compose ps
echo "released $rev"
