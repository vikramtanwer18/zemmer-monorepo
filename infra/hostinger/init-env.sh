#!/usr/bin/env bash
# Creates .env and app.env from the examples, with a fresh random value for every CHANGE_ME.
# Refuses to overwrite existing files (that would orphan the database passwords).
#
#   bash infra/hostinger/init-env.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here"

for f in .env app.env; do
  if [ -e "$f" ]; then
    echo "infra/hostinger/$f already exists; not touching it." >&2
    exit 1
  fi
done

umask 077
# 64 hex characters each: long enough for every secret check, safe inside URLs.
fill() {
  local src="$1" dst="$2"
  : > "$dst"
  while IFS= read -r line || [ -n "$line" ]; do
    if [[ "$line" == *=CHANGE_ME ]]; then
      line="${line%CHANGE_ME}$(openssl rand -hex 32)"
    fi
    printf '%s\n' "$line" >> "$dst"
  done < "$src"
}
fill .env.example .env
fill app.env.example app.env

echo "Wrote infra/hostinger/.env and infra/hostinger/app.env (secrets generated, mode 600)."
echo "Next: check the host names and ACME_EMAIL in .env, and set RESEND_API_KEY / senders in app.env."
