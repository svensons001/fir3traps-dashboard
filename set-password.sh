#!/bin/sh
set -eu

dir=${APP_DIR:-$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)}
compose_dir=${COMPOSE_DIR:-$(dirname -- "$dir")}
service=${COMPOSE_SERVICE:-fir3traps-dashboard}
passfile=$(mktemp "$dir/.password.XXXXXX")
tmp=$(mktemp "$dir/.env.XXXXXX")
cleanup() { rm -f "$passfile" "$tmp"; }
trap cleanup EXIT
umask 077

printf 'New dashboard password: ' >&2
stty -echo
IFS= read -r password
stty echo
printf '\n' >&2
[ -n "$password" ] || { echo 'Password must not be empty.' >&2; exit 1; }
printf '%s' "$password" > "$passfile"

awk -v pf="$passfile" 'BEGIN { getline p < pf; found=0 } /^DASHBOARD_PASSWORD=/ { print "DASHBOARD_PASSWORD=" p; found=1; next } { print } END { if (!found) exit 2 }' "$dir/.env" > "$tmp"
chmod 600 "$tmp"
mv "$tmp" "$dir/.env"
cd "$compose_dir"
docker compose up -d --no-build "$service" >/dev/null
sleep 3
echo 'Dashboard password updated.'
