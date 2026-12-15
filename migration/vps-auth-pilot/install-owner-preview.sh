#!/usr/bin/env bash
# Deploy only the synthetic Next OS owner preview, isolated from all existing services.
set -Eeuo pipefail
umask 077
[[ $(hostname -s) == srv2225762 && $EUID -eq 0 ]]
rev=f8d81261185f5c2a1e9fd9e54b5fc7d178ad906d
base=/opt/nextos-owner-preview
app=nextos-owner-preview-app
db=nextos-owner-preview-db
net=nextos-owner-preview-private
front=nextos-owner-preview-local
vol=nextos-owner-preview-data
pgimg=postgres@sha256:38fc304aa5b136f221507ef048367b45c83eb46f171b72bb944de128966a79d6
nodeimg=sha256:2eff7bfe375e165896a9398f15ec98647a1882909c9fb31fca16dd3e1dfe3624
[[ ! -e $base && -z $(ss -Htl '( sport = :18444 )') ]]
for n in "$db" "$app"; do if docker container inspect "$n" >/dev/null 2>&1; then exit 1; fi; done
if docker network inspect "$net" >/dev/null 2>&1 || docker network inspect "$front" >/dev/null 2>&1 || docker volume inspect "$vol" >/dev/null 2>&1; then exit 1; fi
docker image inspect "$nodeimg" "$pgimg" >/dev/null
install -d -m 0700 "$base" "$base/private"
install -d -m 0755 "$base/src" "$base/config"
tmp=$(mktemp -d)
created_net=0; created_front=0; created_vol=0; started_db=0; started_app=0
cleanup(){
  rc=$?
  trap - EXIT
  if [[ $rc != 0 ]]; then
    if [[ $started_app == 1 ]]; then docker logs --tail 10 "$app" >&2 || true; docker rm -f "$app" >/dev/null || true; fi
    if [[ $started_db == 1 ]]; then docker rm -f "$db" >/dev/null || true; fi
    if [[ $created_vol == 1 ]]; then docker volume rm "$vol" >/dev/null || true; fi
    if [[ $created_net == 1 ]]; then docker network rm "$net" >/dev/null || true; fi
    if [[ $created_front == 1 ]]; then docker network rm "$front" >/dev/null || true; fi
    echo NEXTOS_PREVIEW_FAILED >&2
  fi
  rm -rf -- "$tmp"
  exit "$rc"
}
trap cleanup EXIT
git init -q "$tmp"
timeout 50 git -C "$tmp" -c credential.helper= fetch -q --depth=1 https://github.com/nextflowss/next-os.git "$rev"
[[ $(git -C "$tmp" rev-parse FETCH_HEAD) == "$rev" ]]
git -C "$tmp" archive "$rev" migration/vps-auth-pilot base44/shared/client-portal-security.ts | tar -xf - -C "$base/src"
printf '%s\n' '{"private":true,"type":"module","dependencies":{"pg":"8.16.3"}}' > "$base/src/package.json"
docker run --rm --pull=never --cap-drop ALL --security-opt no-new-privileges --read-only --memory 350m --pids-limit 80 \
 --tmpfs /tmp:rw,nosuid,nodev,size=64m --mount "type=bind,src=$base/src,dst=/src" -w /src "$nodeimg" \
 npm install --ignore-scripts --no-audit --no-fund --fetch-retries=1 --cache /tmp/npm >/dev/null
openssl rand -hex 32 > "$base/private/pgpass"
chmod 0444 "$base/private/pgpass"
openssl req -x509 -newkey rsa:2048 -nodes -days 90 -keyout "$base/config/tls.key" -out "$base/config/tls.pem" \
 -subj /CN=nextos-owner-preview -addext subjectAltName=IP:127.0.0.1,DNS:localhost,DNS:homologacao-nextos.digital-nextstudio.tech >/dev/null 2>&1
cat > "$base/src/seed-owner-preview.mjs" <<'SEED'
import {readFileSync,writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {hashPassword} from './migration/vps-auth-pilot/session.mjs';
import {stageAccessVerifier} from './migration/vps-auth-pilot/stage-access.mjs';
const old=JSON.parse(readFileSync('/existing/runtime.json','utf8'));
const access={issuer:old.access?.issuer,audience:old.access?.audience,email:old.access?.email};
stageAccessVerifier(access);
const keys=Object.fromEntries(['audit','limiter','identifier','portal'].map(k=>[k,randomBytes(32).toString('hex')]));
const roles=['preview_auth','preview_audit','preview_limit','preview_projects','preview_portal','preview_clients','preview_deliveries'];
const credentials=Object.fromEntries(roles.map(k=>[k,randomBytes(24).toString('hex')]));
const email='teste-nextos@example.invalid',password=randomBytes(18).toString('base64url');
const hash=await hashPassword(password);
writeFileSync('/out/runtime.json',JSON.stringify({access,keys,credentials,email,password}),{mode:0o600,flag:'wx'});
const data=roles.map(r=>"CREATE ROLE "+r+" LOGIN PASSWORD '"+credentials[r]+"';").join('\n');
process.stdout.write(`BEGIN;
REVOKE CONNECT,TEMPORARY ON DATABASE nextos_owner_preview FROM PUBLIC;
${data}
GRANT CONNECT ON DATABASE nextos_owner_preview TO ${roles.join(', ')};
GRANT USAGE ON SCHEMA nextos_auth TO preview_auth,preview_projects,preview_clients,preview_deliveries;
GRANT USAGE ON SCHEMA nextos_privacy TO preview_audit,preview_limit;
GRANT USAGE ON SCHEMA nextos_read_model TO preview_projects,preview_clients,preview_deliveries;
GRANT USAGE ON SCHEMA nextos_portal_pilot TO preview_portal;
GRANT SELECT ON nextos_auth.identity,nextos_auth.membership TO preview_auth;
GRANT SELECT,INSERT,DELETE ON nextos_auth.session TO preview_auth;
GRANT SELECT(id,enabled,credential_version) ON nextos_auth.identity TO preview_projects,preview_clients,preview_deliveries;
GRANT SELECT ON nextos_auth.membership,nextos_auth.session TO preview_projects,preview_clients,preview_deliveries;
GRANT INSERT(id,occurred_at,action,outcome,provider,actor_ref,company_ref) ON nextos_privacy.auth_event TO preview_audit;
GRANT SELECT,INSERT,UPDATE ON nextos_privacy.staff_global_attempt,nextos_privacy.staff_account_attempt TO preview_limit;
GRANT SELECT ON nextos_read_model.project,nextos_read_model.staff_project_grant TO preview_projects,preview_deliveries;
GRANT SELECT ON nextos_read_model.client_summary,nextos_read_model.staff_client_grant TO preview_clients;
GRANT SELECT ON nextos_read_model.staff_delivery_item,nextos_read_model.staff_delivery_grant,nextos_read_model.staff_delivery_item_grant TO preview_deliveries;
GRANT SELECT ON nextos_portal_pilot.eligible_link,nextos_portal_pilot.file_binding,nextos_portal_pilot.login_identifier,nextos_portal_pilot.contract_snapshot,nextos_portal_pilot.contract_receipt TO preview_portal;
GRANT SELECT,INSERT,UPDATE ON nextos_portal_pilot.pin_attempt TO preview_portal;
 GRANT SELECT,INSERT,DELETE ON nextos_portal_pilot.portal_session TO preview_portal;
INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES ('fixture-owner','${email}','${hash}',true);
INSERT INTO nextos_auth.membership VALUES ('fixture-owner','DEMO-A','operations',true),('fixture-owner','DEMO-B','finance',true);
INSERT INTO nextos_read_model.staff_project_grant VALUES ('DEMO-A','fixture-owner');
INSERT INTO nextos_read_model.project VALUES ('DEMO-A','p01','Campanha de exemplo','em_andamento',false);
INSERT INTO nextos_read_model.staff_delivery_item VALUES ('DEMO-A','p01','d01','Reel de exemplo',current_date,'producao',false);
INSERT INTO nextos_read_model.staff_delivery_grant VALUES ('DEMO-A','p01','fixture-owner');
INSERT INTO nextos_read_model.staff_delivery_item_grant VALUES ('DEMO-A','p01','d01','fixture-owner');
COMMIT;\n`);
SEED
# Extract only existing owner policy fields on host; never mount old runtime credentials.
python3 - "$base/private/owner-access.json" <<'ACCESS'
import json, sys
with open('/opt/nextos-staging/runtime/runtime.json', encoding='utf-8') as f:
    source = json.load(f)['access']
with open(sys.argv[1], 'x', encoding='utf-8') as f:
    json.dump({'access': {key: source[key] for key in ('issuer', 'audience', 'email')}}, f)
ACCESS
docker run --rm --pull=never --network none --cap-drop ALL --security-opt no-new-privileges --read-only --memory 200m \
 --mount "type=bind,src=$base/private/owner-access.json,dst=/existing/runtime.json,readonly" \
 --mount "type=bind,src=$base/src,dst=/src,readonly" --mount "type=bind,src=$base/config,dst=/out" \
 "$nodeimg" node /src/seed-owner-preview.mjs > "$base/private/seed.sql"
cat > "$base/src/run-owner-preview.mjs" <<'APP'
import {readFileSync} from 'node:fs';
import {createServer} from 'node:https';
import pg from 'pg';
import {createUnifiedCandidate} from './migration/vps-auth-pilot/unified-candidate.mjs';
import {stageAccessVerifier,publicStagingOrigin} from './migration/vps-auth-pilot/stage-access.mjs';
import * as portalCrypto from './base44/shared/client-portal-security.ts';
const cfg=JSON.parse(readFileSync('/config/runtime.json','utf8'));
const owner=stageAccessVerifier(cfg.access);
const publicHost=new URL(publicStagingOrigin).host;
const roles={auth:'preview_auth',audit:'preview_audit',limiter:'preview_limit',projects:'preview_projects',portal:'preview_portal',clients:'preview_clients',deliveries:'preview_deliveries'};
const pools=Object.fromEntries(Object.entries(roles).map(([name,user])=>[name,new pg.Pool({
 host:'nextos-owner-preview-db',port:5432,user,database:'nextos_owner_preview',password:cfg.credentials[user],max:2,
 idleTimeoutMillis:8000,connectionTimeoutMillis:2500,statement_timeout:3500
})]));
const setup=origin=>createUnifiedCandidate({origin,pools,staffKeys:{auditKey:Buffer.from(cfg.keys.audit,'hex'),limiterKey:Buffer.from(cfg.keys.limiter,'hex')},identifierKey:Buffer.from(cfg.keys.identifier,'hex'),portalKey:cfg.keys.portal,portalCrypto,readPrivatePdf:async()=>null});
const remoteApp=await setup(publicStagingOrigin);
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"};
const resBlock=(res,status,text)=>{res.writeHead(status,{...headers,'Content-Type':'text/plain; charset=utf-8'});res.end(text);};
const server=createServer({key:readFileSync('/config/tls.key'),cert:readFileSync('/config/tls.pem'),minVersion:'TLSv1.2',headersTimeout:6000,requestTimeout:10000},async(req,res)=>{
 try{
  const h=req.headers.host;
  if(h==='localhost:18444'&&req.method==='GET'&&req.url==='/__preview_health'){
   const r=await pools.projects.query("SELECT count(*)::int n FROM nextos_read_model.project WHERE company_id='DEMO-A'");
   return resBlock(res,r.rows[0]?.n===1?200:503,r.rows[0]?.n===1?'NEXTOS_PERSISTENT_PREVIEW_READY':'Unavailable');
  }
  // Reject every browser request unless a signed, owner-scoped Access assertion is present.
  if(h!==publicHost||!await owner(req.headers['cf-access-jwt-assertion']))return resBlock(res,403,'Acesso protegido');
  if(req.method==='GET'&&req.url==='/testar'){
   if(!/^[A-Za-z0-9_-]{24}$/.test(cfg.password)||cfg.email!=='teste-nextos@example.invalid')return resBlock(res,503,'Conta de teste indisponivel');
   res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8'});
   return res.end('<!doctype html><html lang="pt-BR"><title>Next OS | Teste privado</title><meta name="viewport" content="width=device-width,initial-scale=1"><h1>Next OS: ambiente de teste</h1><p>Todos os dados são fictícios. Este não é o ambiente de produção.</p><p>E-mail: <code>'+cfg.email+'</code></p><p>Senha de teste: <code>'+cfg.password+'</code></p><p><a href="/entrar">Abrir o painel de teste</a></p></html>');
  }
  return await remoteApp(req,res);
 }catch{
  if(res.headersSent)return res.destroy();
  return resBlock(res,503,'Ambiente de teste indisponivel');
 }
});
server.maxConnections=45;
server.listen(18444,'0.0.0.0');
APP
chown 10001:10001 "$base/config/"{runtime.json,tls.key,tls.pem}
chmod 0400 "$base/config/"{runtime.json,tls.key,tls.pem}
chmod -R a+rX "$base/src"
docker network create --internal --label com.nextos.preview=owner "$net" >/dev/null; created_net=1
docker network create --label com.nextos.preview=owner "$front" >/dev/null; created_front=1
docker volume create --label com.nextos.preview=owner "$vol" >/dev/null; created_vol=1
docker run -d --name "$db" --restart unless-stopped --network "$net" --label com.nextos.preview=owner --memory 450m --cpus .7 \
 --security-opt no-new-privileges --mount "type=volume,src=$vol,dst=/var/lib/postgresql/data" \
 --mount "type=bind,src=$base/private/pgpass,dst=/run/pgpass,readonly" \
 -e POSTGRES_DB=nextos_owner_preview -e POSTGRES_PASSWORD_FILE=/run/pgpass "$pgimg" >/dev/null; started_db=1
for _ in $(seq 1 30); do
 docker exec "$db" pg_isready -h 127.0.0.1 -q -U postgres -d nextos_owner_preview && break
 sleep 1
done
for file in schema privacy-schema staff-federated-schema staff-limiter-schema staff-projects-schema staff-clients-schema portal-schema staff-deliveries-schema; do
 docker exec -i "$db" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d nextos_owner_preview < "$base/src/migration/vps-auth-pilot/$file.sql"
done
docker exec -i "$db" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d nextos_owner_preview < "$base/private/seed.sql"
rm -f -- "$base/private/seed.sql"
docker run -d --name "$app" --restart unless-stopped --network "$front" --label com.nextos.preview=owner \
 --user 10001:10001 --read-only --cap-drop ALL --security-opt no-new-privileges --memory 320m --pids-limit 64 --cpus .75 \
 -p 127.0.0.1:18444:18444 --mount "type=bind,src=$base/src,dst=/src,readonly" \
 --mount "type=bind,src=$base/config,dst=/config,readonly" "$nodeimg" node /src/run-owner-preview.mjs >/dev/null; started_app=1
docker network connect "$net" "$app"
for _ in $(seq 1 25); do
 if curl -fsS --max-time 2 --cacert "$base/config/tls.pem" https://localhost:18444/__preview_health 2>/dev/null; then break; fi
 sleep 1
done
[[ $(curl -fsS --max-time 4 --cacert "$base/config/tls.pem" https://localhost:18444/__preview_health) == NEXTOS_PERSISTENT_PREVIEW_READY ]]
[[ $(curl -sS -o /dev/null -w '%{http_code}' --max-time 4 --cacert "$base/config/tls.pem" --resolve homologacao-nextos.digital-nextstudio.tech:18444:127.0.0.1 -H 'Host: homologacao-nextos.digital-nextstudio.tech' https://homologacao-nextos.digital-nextstudio.tech:18444/testar) == 403 ]]
printf '%s\n' "$rev" > "$base/REVISION"
echo NEXTOS_PERSISTENT_PREVIEW_LOOPBACK_OK
