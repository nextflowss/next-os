#!/usr/bin/env bash
# Temporary combined Next OS staff and portal validation only. No production routes,
# network access to live services, production volumes, or external ports.
set -Eeuo pipefail
umask 077
[[ "$(hostname -s)" == srv2225762 ]] || { echo "VPS incorreta; nada feito." >&2; exit 1; }
revision=77610948d49e32a22effce96ee5dd9b5f0dafd5a
# Previously available official Node 24 bookworm, fixed by content identity.
node_image=sha256:2eff7bfe375e165896a9398f15ec98647a1882909c9fb31fca16dd3e1dfe3624
docker image inspect "$node_image" >/dev/null
# Reuse only the pinned PG major's image ID, never attach its container or volumes.
pg_image=$(docker inspect --format '{{.Image}}' nextos-staging-db)
[[ "$pg_image" =~ ^sha256:[a-f0-9]{64}$ ]]
work=$(mktemp -d /tmp/nextos-staff-pg16-XXXXXX)
pg_id=
cleanup() {
  local result=$?
  trap - EXIT
  if [[ -n "$pg_id" ]]; then docker stop -t 4 "$pg_id" >/dev/null || result=1; fi
  case "$work" in /tmp/nextos-staff-pg16-??????) rm -rf -- "$work" || result=1;; esac
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$work/repo" "$work/test"
git -C "$work/repo" init -q
timeout 45 git -C "$work/repo" -c credential.helper= fetch -q --depth=1 https://github.com/nextflowss/next-os.git "$revision"
[[ "$(git -C "$work/repo" rev-parse FETCH_HEAD)" == "$revision" ]]
git -C "$work/repo" archive FETCH_HEAD migration/vps-auth-pilot \
  base44/shared src \
  public/{next-os-n-v4-192.png,next-os-n-v4-180.png,next-os-n-v4-32.png,next-os-icon-192.png,next-os-icon-512.png,next-os-icon.webp,next-logo-white.webp,next-logo-black.webp} |
  tar -xf - --directory "$work/test"
# Prepare the test-only pinned package in a disposable sandbox without DB or credentials.
printf '%s\n' '{"private":true,"dependencies":{"pg":"8.16.3"}}' > "$work/test/package.json"
timeout 90 docker run --rm --pull=never --cap-drop ALL --security-opt no-new-privileges \
  --pids-limit 80 --memory 384m --read-only --tmpfs /tmp:rw,nosuid,nodev,size=64m \
  --mount "type=bind,src=$work/test,dst=/qa" -w /qa "$node_image" \
  npm install --ignore-scripts --no-audit --no-fund --fetch-retries=1 --cache /tmp/npm
openssl rand -hex 32 > "$work/pgpass"
pg_id=$(docker run -d --rm --pull=never --network none --security-opt no-new-privileges \
  --pids-limit 100 --memory 512m \
  --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=192m \
  -e POSTGRES_DB=nextos_staff_qa -e POSTGRES_USER=nextos_qa_owner \
  -e POSTGRES_PASSWORD_FILE=/run/nextos-qa-pgpass \
  --mount "type=bind,src=$work/pgpass,dst=/run/nextos-qa-pgpass,readonly" \
  "$pg_image" -c listen_addresses=127.0.0.1)
ready=0
for i in $(seq 1 30); do
  if docker exec "$pg_id" pg_isready -q -h 127.0.0.1 -d nextos_staff_qa -U nextos_qa_owner; then ready=1; break; fi
  sleep 1
done
[[ "$ready" == 1 ]]
# The test runner shares ONLY the disposable PostgreSQL container's loopback.
timeout 45 docker run --rm --pull=never --network "container:$pg_id" --cap-drop ALL \
  --security-opt no-new-privileges --read-only --pids-limit 100 --memory 384m \
  --tmpfs /tmp:rw,nosuid,nodev,size=32m \
  --mount "type=bind,src=$work/test,dst=/qa,readonly" \
  --mount "type=bind,src=$work/pgpass,dst=$work/pgpass,readonly" \
  -e "NEXTOS_QA_PASSWORD_FILE=$work/pgpass" -e NEXTOS_QA_PORT=5432 \
  -w /qa "$node_image" node migration/vps-auth-pilot/unified-candidate-pg16-smoke.mjs
docker stop -t 4 "$pg_id" >/dev/null
pg_id=
echo NEXTOS_VPS_UNIFIED_QA_OK
printf '%s\n' 'Backend QA only: no original browser UI, live account, or public deployment.'
