#!/usr/bin/env bash
# Extend only the existing owner-only test hostname. Do not alter DNS or production.
set -Eeuo pipefail
umask 077
[[ $(hostname -s) == srv2225762 && $EUID == 0 ]]
base=/opt/nextos-staging
new=/opt/nextos-owner-preview
f=$base/src/migration/vps-auth-pilot/stage-server.mjs
backup=$base/private/stage-server-before-owner-preview.mjs
app=nextos-owner-preview-app
old=nextos-staging-portal
net=nextos-stage-ingress
[[ -f $new/REVISION && -f $f && ! -e $backup && ! -e $base/runtime/owner-preview-ca.pem ]]
[[ $(docker inspect --format '{{.State.Running}}' "$old") == true ]]
[[ $(docker inspect --format '{{.State.Running}}' "$app") == true ]]
[[ $(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/src"}}{{.Source}}{{end}}{{end}}' "$old") == "$base/src" ]]
[[ $(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/staging"}}{{.Source}}{{end}}{{end}}' "$old") == "$base/runtime" ]]
curl -fsS --max-time 4 --cacert "$base/runtime/tls.pem" https://127.0.0.1:18443/healthz >/dev/null
curl -fsS --max-time 4 --cacert "$new/config/tls.pem" https://localhost:18444/__preview_health >/dev/null
cp --preserve=mode,ownership "$f" "$backup"
net_connected=0; modified=0
rollback(){
 rc=$?
 trap - EXIT
 if [[ $rc != 0 ]]; then
   if [[ $modified == 1 ]]; then cp --preserve=mode,ownership "$backup" "$f"; docker restart "$old" >/dev/null || true; fi
   if [[ $net_connected == 1 ]]; then docker network disconnect "$net" "$app" >/dev/null || true; fi
   rm -f -- "$base/runtime/owner-preview-ca.pem"
   echo NEXTOS_PREVIEW_ROUTE_ROLLED_BACK >&2
 fi
 exit "$rc"
}
trap rollback EXIT
install -m 0444 "$new/config/tls.pem" "$base/runtime/owner-preview-ca.pem"
docker network connect "$net" "$app"
net_connected=1
python3 - "$f" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1])
s=p.read_text()
imp="import {createServer} from 'node:https';"
marker="      await external(req,res);"
if s.count(marker)!=1 or s.count(imp)!=1 or 'nextos-owner-preview-app' in s: raise SystemExit('Unexpected portal source')
patch="""      // Relay only the owner-approved preview routes; the destination also verifies Access.
      const url=String(req.url??''), path=url.split('?')[0];
      const readPaths=new Set(['/testar','/entrar','/entrar/estilo.css','/entrar/sessao.js','/os','/os/projetos',
        '/os/projetos.css','/os/projetos.js','/pilot/staff/access','/api/v1/staff/workspaces','/api/v1/staff/projects',
        '/api/v1/staff/clients','/api/v1/staff/deliveries']);
      const postPaths=new Set(['/pilot/staff/login','/pilot/staff/logout']);
      if(url.length<=2048&&((['GET','HEAD'].includes(req.method)&&readPaths.has(path))||
          (req.method==='POST'&&postPaths.has(path)&&url===path))){
        const size=Number(req.headers['content-length']??0);
        if(req.headers['transfer-encoding']||!Number.isSafeInteger(size)||size<0||size>4096){
          req.resume();res.writeHead(413,{'Cache-Control':'no-store'});res.end();return;
        }
        const relay={'Host':new URL(publicStagingOrigin).host,'cf-access-jwt-assertion':req.headers['cf-access-jwt-assertion']};
        for(const key of ['origin','content-type','content-length'])if(typeof req.headers[key]==='string')relay[key]=req.headers[key];
        const cookie=String(req.headers.cookie??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('__Host-nextos_staff='));
        if(cookie.length)relay.Cookie=cookie.join('; ');
        try{
          const forward=request({hostname:'nextos-owner-preview-app',port:18444,method:req.method,path:url,headers:relay,
            servername:new URL(publicStagingOrigin).hostname,ca:readFileSync('/staging/owner-preview-ca.pem'),
            agent:false,timeout:6500},up=>{
            const keep={};
            for(const key of ['cache-control','content-type','content-length','content-security-policy','x-content-type-options','referrer-policy','location','allow','retry-after','set-cookie'])
              if(up.headers[key]!==undefined)keep[key]=up.headers[key];
            keep['cache-control']='no-store';res.writeHead(up.statusCode??502,keep);up.on('error',()=>res.destroy());up.pipe(res);
          });
          forward.on('timeout',()=>forward.destroy(Error('preview timeout')));
          forward.on('error',()=>{if(res.headersSent)res.destroy();else{res.writeHead(502,{'Cache-Control':'no-store'});res.end('Prévia indisponível');}});
          req.on('aborted',()=>forward.destroy());req.pipe(forward);
        }catch{res.writeHead(502,{'Cache-Control':'no-store'});res.end('Prévia indisponível');}
        return;
      }
"""
p.write_text(s.replace(imp,"import {createServer,request} from 'node:https';").replace(marker,patch+marker))
PY
modified=1
docker exec "$old" /staging/node --check /src/migration/vps-auth-pilot/stage-server.mjs
docker restart -t 5 "$old" >/dev/null
for _ in $(seq 1 20); do
 curl -fsS --max-time 3 --cacert "$base/runtime/tls.pem" https://127.0.0.1:18443/healthz >/dev/null 2>&1 && break
 sleep 1
done
curl -fsS --max-time 4 --cacert "$base/runtime/tls.pem" https://127.0.0.1:18443/healthz >/dev/null
# Confirm the relay denies access with no signature without making auth requests.
[[ $(curl --cacert "$base/runtime/tls.pem" -sS -o /dev/null -w '%{http_code}' --max-time 4 -H 'Host: homologacao-nextos.digital-nextstudio.tech' https://127.0.0.1:18443/testar) == 403 ]]
# Confirm TLS from the original portal network to the new app, including trust and name.
docker exec "$old" /staging/node --input-type=module -e "import {get} from 'node:https';import {readFileSync} from 'node:fs';get({hostname:'nextos-owner-preview-app',port:18444,servername:'homologacao-nextos.digital-nextstudio.tech',path:'/testar',ca:readFileSync('/staging/owner-preview-ca.pem'),headers:{Host:'homologacao-nextos.digital-nextstudio.tech'},timeout:5000},r=>{r.resume();if(r.statusCode!==403)process.exitCode=1}).on('timeout',function(){this.destroy(Error('timeout'))}).on('error',()=>{process.exitCode=1})"
echo NEXTOS_OWNER_PREVIEW_ROUTE_OK
