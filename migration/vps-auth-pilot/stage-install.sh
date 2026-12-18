#!/usr/bin/env bash
# Persistent, synthetic Next OS portal on srv2225762. No production volumes/routes.
set -euo pipefail
umask 077
[[ $(hostname -s) == srv2225762 && $EUID -eq 0 ]]
[[ ${1:-} =~ ^[a-f0-9]{40}$ ]]
revision=$1
dir=/opt/nextos-staging
net=nextos-stage-private
ingress=nextos-stage-ingress
db=nextos-staging-db
app=nextos-staging-portal
vol=nextos-stage-pgdata
nodeimage=node@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
appimage=postgres@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37
pgimage=postgres@sha256:38fc304aa5b136f221507ef048367b45c83eb46f171b72bb944de128966a79d6
[[ ! -e $dir && -z $(ss -Htl '( sport = :18443 )') ]]
for n in "$db" "$app"; do if docker container inspect "$n" >/dev/null 2>&1; then exit 1; fi; done
if docker volume inspect "$vol" >/dev/null 2>&1 || docker network inspect "$net" >/dev/null 2>&1 || docker network inspect "$ingress" >/dev/null 2>&1; then exit 1; fi
docker image inspect "$nodeimage" "$pgimage" "$appimage" >/dev/null
install -d -m 0700 "$dir" "$dir/src" "$dir/runtime" "$dir/db-secret"
curl --fail --silent --show-error --location --proto '=https' --max-time 80 \
  "https://codeload.github.com/nextflowss/next-os/tar.gz/$revision" |
  tar -xz -C "$dir/src" --strip-components=1 --no-same-owner
test -f "$dir/src/migration/vps-auth-pilot/stage-server.mjs"
printf '%s\n' "$revision" > "$dir/REVISION"
echo NEXTOS_STAGE_BUILD_BEGIN
docker run --rm --memory 1g --cpus 1.25 -v "$dir/src:/src" -w /src "$nodeimage" sh -ec \
  'npm ci --ignore-scripts --no-audit --no-fund >/tmp/nextos-npm.log 2>&1; ./node_modules/.bin/vite build --config migration/vps-auth-pilot/react/vite.config.mjs'
mv "$dir/src/migration/vps-auth-pilot/react/dist" "$dir/runtime/ui"
docker run --rm --network none --entrypoint cat "$nodeimage" /usr/local/bin/node > "$dir/runtime/node"
chmod 0555 "$dir/runtime/node"
openssl rand -hex 24 > "$dir/runtime/pg-admin"
install -m 0444 "$dir/runtime/pg-admin" "$dir/db-secret/pg-admin"
chmod 0711 "$dir/db-secret"
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -keyout "$dir/runtime/tls.key" -out "$dir/runtime/tls.pem" \
  -subj /CN=nextos-homologacao -addext subjectAltName=IP:127.0.0.1 >/dev/null 2>&1
"$dir/runtime/node" "$dir/src/migration/vps-auth-pilot/stage-seed.mjs" "$dir/runtime"
echo NEXTOS_STAGE_DB_BEGIN
docker network create --internal --label com.nextos.stage=true "$net" >/dev/null
docker volume create --label com.nextos.stage=true "$vol" >/dev/null
docker run -d --name "$db" --restart unless-stopped --network "$net" --memory 512m --cpus 0.8 \
  --label com.nextos.stage=true -v "$vol:/var/lib/postgresql/data" -v "$dir/db-secret:/run/nextos-db:ro" \
  -e POSTGRES_PASSWORD_FILE=/run/nextos-db/pg-admin -e POSTGRES_DB=nextos_stage "$pgimage" >/dev/null
for _ in $(seq 1 25); do
  docker exec "$db" pg_isready -h 127.0.0.1 -d nextos_stage >/dev/null 2>&1 && break
  sleep 1
done
for f in "$dir/src/migration/vps-auth-pilot/portal-schema.sql" "$dir/runtime/seed.sql"; do
  docker exec -i "$db" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d nextos_stage < "$f"
done
mkdir -m 0700 "$dir/private"
mv "$dir/runtime/seed.sql" "$dir/runtime/login.json" "$dir/runtime/pg-admin" "$dir/private/"
chown 10001:10001 "$dir/runtime/"{tls.key,tls.pem,runtime.json} "$dir/runtime/pdfs/"*.pdf
chmod 0755 "$dir/runtime" "$dir/runtime/pdfs"
chmod -R a+rX "$dir/runtime/ui" "$dir/src/migration/vps-auth-pilot" "$dir/src/base44/shared"
chmod a+rx "$dir/src" "$dir/src/migration" "$dir/src/base44"
docker network create --label com.nextos.stage=true "$ingress" >/dev/null
docker run -d --name "$app" --restart unless-stopped --label com.nextos.stage=true \
  --user 10001:10001 --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 \
  --memory 320m --cpus 0.75 --network "$ingress" -p 127.0.0.1:18443:18443 \
  -v "$dir/runtime:/staging:ro" -v "$dir/src:/src:ro" \
  --entrypoint /staging/node "$appimage" /src/migration/vps-auth-pilot/stage-server.mjs >/dev/null
docker network connect "$net" "$app"
"$dir/runtime/node" "$dir/src/migration/vps-auth-pilot/stage-smoke.mjs" "$dir"
echo NEXTOS_STAGE_PRIVATE_TLS_PASS
