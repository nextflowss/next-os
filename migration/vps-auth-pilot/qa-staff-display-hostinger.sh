#!/usr/bin/env bash
# Runs only on an explicitly authorized Docker host, using a new synthetic PG16 cluster.
set -euo pipefail
umask 077
export LC_ALL=C
unset DOCKER_HOST DOCKER_CONTEXT
DOCKER=(docker --host unix:///var/run/docker.sock)
EXPECTED_COMMIT=57b348db1b05e3daea9390a9e0cae5cb46f96533
EXPECTED_TREE=c10225e083b3d06816dfdf3b7816c594aabdc30a
EXPECTED_IMAGE=sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37
DB=nextos_migration_display_concurrency_qa
API_ROLE=nextos_app_staff_display_cap
SRC_REL=migration/vps-auth-pilot
cid=
a_pid=
b_pid=
dir=
die(){ printf 'NEXTOS_DISPLAY_CONCURRENCY_NO_GO: %s\n' "$*" >&2; exit 1; }
cleanup(){
 local status=$?
 trap - EXIT INT TERM
 if [[ -n "$cid" && "$cid" =~ ^[a-f0-9]{64}$ ]]; then
  "${DOCKER[@]}" rm -fv "$cid" >/dev/null 2>&1 || true
 fi
 if [[ -n "$a_pid" ]]; then wait "$a_pid" 2>/dev/null || true; fi
 if [[ -n "$b_pid" ]]; then wait "$b_pid" 2>/dev/null || true; fi
 if [[ -n "$dir" && "$dir" == /tmp/nextos-display-fixture.* ]]; then rm -rf -- "$dir"; fi
 exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
[[ $# = 2 && "$2" = "--isolated-qa" && -d "$1" ]] || die "usage: $0 /path/to/exact-git-repository --isolated-qa"
repo=$(cd -- "$1" && pwd -P)
[[ $(git -C "$repo" rev-parse --verify "${EXPECTED_COMMIT}^{commit}") = "$EXPECTED_COMMIT" ]] || die 'candidate commit is unavailable'
[[ $(git -C "$repo" rev-parse --verify "${EXPECTED_COMMIT}^{tree}") = "$EXPECTED_TREE" ]] || die 'candidate tree mismatch'
for requirement in git docker mktemp grep; do command -v "$requirement" >/dev/null || die "missing $requirement"; done
dir=$(mktemp -d /tmp/nextos-display-fixture.XXXXXX)
# Read only checked Git objects, never modified working tree artifacts.
for src in schema.sql native-operational-schema.sql native-staff-display-schema.sql native-staff-display-function-capability.sql; do
 git -C "$repo" show "$EXPECTED_COMMIT:$SRC_REL/$src" > "$dir/$src"
 [[ -s "$dir/$src" ]] || die "missing reviewed file: $src"
done
[[ $("${DOCKER[@]}" image inspect --format '{{.Id}}' "$EXPECTED_IMAGE") = "$EXPECTED_IMAGE" ]] || die 'approved immutable PostgreSQL image not loaded locally'
# No host volume, host port, app repository, real database, secret, or service enters the container.
cid=$("${DOCKER[@]}" run --pull=never --detach --rm --network=none --pids-limit=128 --memory=512m   --label nextos.disposable.fixture=display-concurrency   --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=320m   --env PGDATA=/var/lib/postgresql/data/fixture   --env POSTGRES_DB="$DB" --env POSTGRES_HOST_AUTH_METHOD=trust   "$EXPECTED_IMAGE" -c listen_addresses='' -c max_connections=15)
[[ "$cid" =~ ^[a-f0-9]{64}$ ]] || die 'expected a new disposable container id'
[[ $("${DOCKER[@]}" inspect --format '{{.HostConfig.NetworkMode}}' "$cid") = none ]] || die 'container network isolation missing'
[[ $("${DOCKER[@]}" inspect --format '{{len .HostConfig.PortBindings}} {{len .HostConfig.Binds}}' "$cid") = '0 0' ]] || die 'unexpected bind or port mapping'
admin() {
 "${DOCKER[@]}" exec -i "$cid" psql -X -qAt -v ON_ERROR_STOP=1 --no-password   -h /var/run/postgresql -U postgres -d "$DB" "$@"
}
app() {
 local tag=$1; shift
 "${DOCKER[@]}" exec -i --env "PGAPPNAME=$tag"   --env 'PGOPTIONS=-c search_path=pg_catalog,pg_temp -c statement_timeout=21000' "$cid"   psql -X -qAt -v ON_ERROR_STOP=1 --no-password -h /var/run/postgresql -U "$API_ROLE" -d "$DB" "$@"
}
ready=0
for _ in {1..30}; do
 if [[ $(admin -c "SELECT current_database()='${DB}' AND current_setting('server_version_num')::int=160016 AND current_setting('listen_addresses')=''" 2>/dev/null || :) = t ]]; then
  ready=1; break
 fi
 sleep 1
done
[[ $ready = 1 ]] || die 'isolated PostgreSQL 16.16 failed startup'
{
 cat "$dir/schema.sql"
 printf '\nCREATE SCHEMA nextos_native;\nREVOKE ALL ON SCHEMA nextos_native FROM PUBLIC;\n'
 cat "$dir/native-operational-schema.sql" "$dir/native-staff-display-schema.sql" "$dir/native-staff-display-function-capability.sql"
} | admin >/dev/null
admin >/dev/null <<'SQL'
-- All the following rows and ACL deltas are synthetic in this disposable container.
CREATE FUNCTION nextos_auth.fixture_legacy_public_access() RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION nextos_native.fixture_legacy_public_access() RETURNS boolean LANGUAGE sql AS 'SELECT true';
ALTER ROLE nextos_app_staff_display_cap LOGIN;
REVOKE TEMP ON DATABASE nextos_migration_display_concurrency_qa FROM PUBLIC;
INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
SELECT id,jsonb_build_object('id',id,'status','ativa','arquivado',false,'plano','business'),true
FROM (VALUES('tenant-fixture'),('other-tenant-fixture')) c(id);
INSERT INTO nextos_auth.identity(id,email,password_hash,enabled)
SELECT id,id||'@example.test','scrypt.v1.'||repeat('2',32)||'.'||repeat('3',64),enabled
FROM (VALUES('acting-admin',true),('active-staff',true),('pending-staff',false),('other-admin',true)) i(id,enabled);
INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled)
VALUES('acting-admin','tenant-fixture','admin',true),('active-staff','tenant-fixture','operations',true),
 ('pending-staff','tenant-fixture','operations',false),('other-admin','other-tenant-fixture','admin',true);
INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload)
SELECT m.company_id,m.identity_id,m.identity_id||'-profile',jsonb_build_object('id',m.identity_id||'-profile',
 'empresa_id',m.company_id,'user_id',m.identity_id,'nome','Fixture original', 'email_normalizado',i.email,
 'papel',CASE WHEN m.role='admin' THEN 'admin' ELSE 'producao' END,
 'status',CASE WHEN i.enabled THEN 'ativo' ELSE 'convidado' END,'arquivado',false,
 'modulos_habilitados',CASE WHEN m.role='admin' THEN '["usuarios"]'::jsonb ELSE '["tarefas"]'::jsonb END,
 'categorias_responsabilidade','[]'::jsonb)
FROM nextos_auth.membership m JOIN nextos_auth.identity i ON i.id=m.identity_id;
INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at)
SELECT repeat(c.token,64),i.id,i.credential_version,now()+c.expires FROM nextos_auth.identity i
JOIN (VALUES('acting-admin','1',interval '1 hour'),('other-admin','2',interval '1 hour'),
 ('active-staff','3',interval '1 hour'),('acting-admin','4',interval '-1 hour')) c(id,token,expires) ON c.id=i.id;
CREATE TABLE nextos_native.fixture_profile_before AS
 SELECT company_id,profile_id,sha256(convert_to(payload::text,'UTF8')) AS digest FROM nextos_native.operational_profile;
CREATE TABLE nextos_native.fixture_pending_before AS
 SELECT p.payload AS profile,i.enabled AS identity_enabled,i.credential_version,m.enabled AS membership_enabled,m.role
 FROM nextos_native.operational_profile p JOIN nextos_auth.identity i ON i.id=p.identity_id
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=p.company_id WHERE i.id='pending-staff';
DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='nextos_staff_display_definer' AND (rolcanlogin OR rolsuper OR rolinherit))
 OR NOT has_function_privilege('nextos_app_staff_display_cap','nextos_auth.fixture_legacy_public_access()','EXECUTE')
 OR NOT has_function_privilege('nextos_app_staff_display_cap','nextos_native.fixture_legacy_public_access()','EXECUTE')
 OR has_schema_privilege('nextos_app_staff_display_cap','nextos_auth','USAGE')
 OR has_schema_privilege('nextos_app_staff_display_cap','nextos_native','USAGE')
 OR has_column_privilege('nextos_app_staff_display_cap','nextos_auth.identity','password_hash','SELECT')
 OR has_function_privilege('nextos_app_staff_display_cap','nextos_staff_display_api.eligible(text,text,text,text[])','EXECUTE')
 THEN RAISE EXCEPTION 'fixture boundary is not configured'; END IF;
END;
$guard$;
SQL
[[ $(app preflight -c "SELECT current_user=session_user AND current_user='${API_ROLE}' AND current_database()='${DB}'") = t ]] || die 'app must connect directly as the isolated API login'

# A obtains the unique revision and holds the uncommitted append for a bounded
# window. Wait until A demonstrably sleeps after the write, then start B and
# observe its transaction lock while A is still alive. Both use real psql
# sessions, SERIALIZABLE, the same current revision, and the API role.
app fixture-a >"$dir/a.log" 2>&1 <<'SQL' &
\set VERBOSITY verbose
BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT nextos_staff_display_api.append_name(repeat('1',64),'tenant-fixture','acting-admin',
 'active-staff-profile',0,'First fixture commit',repeat('a',64));
SELECT pg_sleep(10);
COMMIT;
SQL
a_pid=$!
observed=0
for _ in {1..30}; do
 if [[ $(admin -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='fixture-a' AND usename='${API_ROLE}' AND wait_event='PgSleep'") = 1 ]]; then observed=1; break; fi
 sleep 0.15
done
[[ $observed = 1 ]] || die 'first transaction was not observed before starting its peer'
app fixture-b >"$dir/b.log" 2>&1 <<'SQL' &
\set VERBOSITY verbose
BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT nextos_staff_display_api.append_name(repeat('1',64),'tenant-fixture','acting-admin',
 'active-staff-profile',0,'Stale fixture attempt',repeat('b',64));
COMMIT;
SQL
b_pid=$!
observed=0
for _ in {1..30}; do
 if [[ $(admin -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='fixture-b' AND usename='${API_ROLE}' AND wait_event_type='Lock'") = 1 ]]; then observed=1; break; fi
 sleep 0.15
done
[[ $observed = 1 ]] || die 'no lock wait observed from the independent concurrent connection'
wait "$a_pid" || die 'first transaction did not commit'; a_pid=
grep -qx '1' "$dir/a.log" || die 'first transaction returned no revision'
if wait "$b_pid"; then die 'concurrent peer did not reject its stale snapshot'; fi
b_pid=
grep -Eq 'ERROR:[[:space:]]+40001:' "$dir/b.log" || die 'competing transaction failed for a reason other than PostgreSQL serialization'

app scope <<'SQL' >/dev/null
BEGIN ISOLATION LEVEL SERIALIZABLE;
DO $guard$
BEGIN
 IF nextos_staff_display_api.append_name(repeat('1',64),'tenant-fixture','acting-admin','active-staff-profile',0,'Late retry',repeat('a',64))<>0
 OR nextos_staff_display_api.append_name(repeat('2',64),'tenant-fixture','other-admin','active-staff-profile',1,'Wrong tenant',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('3',64),'tenant-fixture','active-staff','active-staff-profile',1,'Wrong permission',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('4',64),'tenant-fixture','acting-admin','active-staff-profile',1,'Expired session',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('1',64),'tenant-fixture','acting-admin','pending-staff-profile',0,'Pending preserved',repeat('a',64))<>-1
 OR (SELECT count(*) FROM nextos_staff_display_api.read_names(repeat('1',64),'tenant-fixture','acting-admin',
  ARRAY['active-staff-profile','pending-staff-profile']))<>1
 THEN RAISE EXCEPTION 'stale or scope policy mismatch'; END IF;
END;
$guard$;
COMMIT;
SQL
# Explicit fail-closed check: outage of the audit event cannot save an edit.
admin -c 'REVOKE INSERT(actor_ref) ON nextos_native.staff_display_event FROM nextos_staff_display_definer;' >/dev/null
if app audit-rollback >"$dir/audit.log" 2>&1 <<'SQL'
\set VERBOSITY verbose
BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT nextos_staff_display_api.append_name(repeat('1',64),'tenant-fixture','acting-admin',
 'active-staff-profile',1,'Must not persist without audit',repeat('c',64));
COMMIT;
SQL
then die 'write succeeded without its append-only audit grant'
fi
grep -Eq 'ERROR:[[:space:]]+42501:' "$dir/audit.log" || die 'audit fixture did not fail on missing privilege'
admin -c 'GRANT INSERT(actor_ref) ON nextos_native.staff_display_event TO nextos_staff_display_definer;' >/dev/null

evidence=$(admin <<'SQL'
DO $guard$
BEGIN
 IF (SELECT count(*) FROM nextos_native.staff_display_revision)<>1
 OR (SELECT count(*) FROM nextos_native.staff_display_event)<>1
 OR NOT EXISTS(SELECT 1 FROM nextos_native.staff_display_revision r JOIN nextos_native.staff_display_event e USING(company_id,profile_id,revision)
  WHERE r.company_id='tenant-fixture' AND r.profile_id='active-staff-profile' AND r.revision=1
   AND r.display_name='First fixture commit' AND e.actor_ref=repeat('a',64))
 OR EXISTS(SELECT 1 FROM nextos_native.operational_profile p FULL JOIN nextos_native.fixture_profile_before b USING(company_id,profile_id)
  WHERE sha256(convert_to(p.payload::text,'UTF8')) IS DISTINCT FROM b.digest)
 OR NOT EXISTS(SELECT 1 FROM nextos_native.fixture_pending_before b
  JOIN nextos_native.operational_profile p ON p.identity_id='pending-staff' AND p.company_id='tenant-fixture'
  JOIN nextos_auth.identity i ON i.id=p.identity_id
  JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=p.company_id
  WHERE p.payload=b.profile AND i.enabled=b.identity_enabled AND i.credential_version=b.credential_version
    AND m.enabled=b.membership_enabled AND m.role=b.role AND NOT i.enabled AND NOT m.enabled
    AND NOT EXISTS(SELECT 1 FROM nextos_auth.session s WHERE s.identity_id=i.id))
 THEN RAISE EXCEPTION 'atomicity, signed profile, or pending profile regression'; END IF;
END;
$guard$;
SELECT 'PG16_2_REAL_CONNECTIONS_ONE_REVISION_ONE_EVENT_ROLLBACK_PENDING_UNCHANGED';
SQL
)
[[ $evidence = PG16_2_REAL_CONNECTIONS_ONE_REVISION_ONE_EVENT_ROLLBACK_PENDING_UNCHANGED ]] || die 'verification marker missing'
printf '%s commit=%s tree=%s image=%s\n' "$evidence" "$EXPECTED_COMMIT" "$EXPECTED_TREE" "$EXPECTED_IMAGE"
