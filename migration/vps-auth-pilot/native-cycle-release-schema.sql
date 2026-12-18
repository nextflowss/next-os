-- Candidate: one bounded transaction. Creates no enrolled gates and modifies
-- no data. Requires reviewed preflight and tested rollback before applying to live.
BEGIN;
SET LOCAL lock_timeout='250ms';
SET LOCAL statement_timeout='7s';
DO $guard$
BEGIN
 IF pg_catalog.current_database() <> 'nextos_migration_p0_20261216'
    AND pg_catalog.current_database() !~ '^nextos_migration_cycle_qa_[a-z0-9_]+$' THEN
  RAISE EXCEPTION 'unexpected cycle release database';
 END IF;
 IF NOT EXISTS (
   SELECT 1 FROM pg_catalog.pg_constraint f
   WHERE f.conrelid='nextos_native.operational_record'::regclass
   AND f.confrelid='nextos_native.operational_company'::regclass
   AND f.contype='f' AND f.convalidated AND NOT f.condeferrable
   AND f.conkey=ARRAY[(SELECT a.attnum FROM pg_catalog.pg_attribute a
     WHERE a.attrelid=f.conrelid AND a.attname='company_id')]
   AND f.confkey=ARRAY[(SELECT a.attnum FROM pg_catalog.pg_attribute a
     WHERE a.attrelid=f.confrelid AND a.attname='company_id')])
 THEN RAISE EXCEPTION 'exact immediate company FK required'; END IF;
END
$guard$;
CREATE TABLE nextos_native.cycle_reconciliation_gate (
 company_id text NOT NULL,
 cycle_id text NOT NULL,
 resource text NOT NULL DEFAULT 'CicloMensal' CHECK(resource='CicloMensal'),
 enabled boolean NOT NULL DEFAULT false,
 actor_id text NOT NULL CHECK(actor_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 profile_id text NOT NULL CHECK(profile_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 PRIMARY KEY(company_id,cycle_id),
 FOREIGN KEY(company_id,resource,cycle_id) REFERENCES nextos_native.operational_record(company_id,resource,record_id)
);
CREATE TABLE nextos_native.cycle_reconciliation_receipt (
 company_id text NOT NULL,
 command_id text NOT NULL CHECK(command_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
 cycle_id text NOT NULL,
 resource text NOT NULL DEFAULT 'CicloMensal' CHECK(resource='CicloMensal'),
 actor_id text NOT NULL CHECK(actor_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 effects jsonb NOT NULL CHECK(jsonb_typeof(effects)='array'),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,command_id),
 FOREIGN KEY(company_id,resource,cycle_id) REFERENCES nextos_native.operational_record(company_id,resource,record_id)
);
REVOKE ALL ON nextos_native.cycle_reconciliation_gate,nextos_native.cycle_reconciliation_receipt FROM PUBLIC;

CREATE ROLE nextos_cycle_release_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA nextos_cycle_release AUTHORIZATION nextos_cycle_release_owner;
REVOKE ALL ON SCHEMA nextos_cycle_release FROM PUBLIC;
GRANT USAGE ON SCHEMA nextos_auth,nextos_native TO nextos_cycle_release_owner;

-- SELECT FOR <lock> requires UPDATE on at least one column per locked
-- relation. Its sole writable column is NULL and cannot hold a value.
-- No default, no generated expression, no rewrite or semantic authority.
ALTER TABLE nextos_auth.session ADD COLUMN cycle_release_fence boolean CHECK(cycle_release_fence IS NULL);
ALTER TABLE nextos_auth.identity ADD COLUMN cycle_release_fence boolean CHECK(cycle_release_fence IS NULL);
ALTER TABLE nextos_auth.membership ADD COLUMN cycle_release_fence boolean CHECK(cycle_release_fence IS NULL);
ALTER TABLE nextos_native.operational_company ADD COLUMN cycle_release_fence boolean CHECK(cycle_release_fence IS NULL);
ALTER TABLE nextos_native.operational_profile ADD COLUMN cycle_release_fence boolean CHECK(cycle_release_fence IS NULL);
ALTER TABLE nextos_native.operational_record ADD COLUMN cycle_release_fence boolean CHECK(cycle_release_fence IS NULL);
ALTER TABLE nextos_native.client ADD COLUMN cycle_release_fence boolean CHECK(cycle_release_fence IS NULL);
ALTER TABLE nextos_native.cycle_reconciliation_gate ADD COLUMN cycle_release_fence boolean CHECK(cycle_release_fence IS NULL);
GRANT SELECT(token_hash,identity_id,credential_version,expires_at),UPDATE(cycle_release_fence) ON nextos_auth.session TO nextos_cycle_release_owner;
GRANT SELECT(id,email,enabled,credential_version),UPDATE(cycle_release_fence) ON nextos_auth.identity TO nextos_cycle_release_owner;
GRANT SELECT(identity_id,company_id,role,enabled),UPDATE(cycle_release_fence) ON nextos_auth.membership TO nextos_cycle_release_owner;
GRANT SELECT(company_id,payload,read_ready),UPDATE(cycle_release_fence) ON nextos_native.operational_company TO nextos_cycle_release_owner;
GRANT SELECT(company_id,identity_id,profile_id,payload),UPDATE(cycle_release_fence) ON nextos_native.operational_profile TO nextos_cycle_release_owner;
GRANT SELECT(company_id,resource,record_id,payload),UPDATE(cycle_release_fence) ON nextos_native.operational_record TO nextos_cycle_release_owner;
GRANT SELECT(company_id,client_id,payload),UPDATE(cycle_release_fence) ON nextos_native.client TO nextos_cycle_release_owner;
GRANT SELECT(company_id,cycle_id,enabled,actor_id,profile_id),UPDATE(cycle_release_fence) ON nextos_native.cycle_reconciliation_gate TO nextos_cycle_release_owner;

CREATE FUNCTION nextos_cycle_release.lock_scope(hash text, tenant text, cycle text)
RETURNS TABLE(actor_id text, company jsonb, profile jsonb, client jsonb)
LANGUAGE sql SECURITY DEFINER VOLATILE STRICT SET search_path=pg_catalog,pg_temp
AS $scope$
 SELECT i.id,
   jsonb_build_object('id',c.company_id,'plano',c.payload->'plano','is_plataforma',c.payload->'is_plataforma'),
   jsonb_build_object('id',p.payload->'id','user_id',i.id,'empresa_id',c.company_id,
     'papel',p.payload->'papel','status',p.payload->'status','arquivado',p.payload->'arquivado',
     'modulos_habilitados',p.payload->'modulos_habilitados','categorias_responsabilidade',p.payload->'categorias_responsabilidade'),
   jsonb_build_object('id',cl.client_id,'empresa_id',cl.company_id,'arquivado',cl.payload->'arquivado',
     'legacyActiveWithoutArchive',NOT (cl.payload ? 'arquivado') AND cl.payload->>'status'='ativo'
       AND NOT (cl.payload ?| ARRAY['arquivado_em','arquivado_por','motivo_arquivamento']))
 FROM nextos_auth.session s
 JOIN nextos_auth.identity i ON i.id=s.identity_id AND i.enabled AND i.credential_version=s.credential_version
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=$2 AND m.role='admin' AND m.enabled
 JOIN nextos_native.operational_company c ON c.company_id=m.company_id AND c.read_ready
 JOIN nextos_native.operational_profile p ON p.company_id=c.company_id AND p.identity_id=i.id
 JOIN nextos_native.cycle_reconciliation_gate g ON g.company_id=c.company_id AND g.cycle_id=$3 AND g.enabled AND g.actor_id=i.id AND g.profile_id=p.profile_id
 JOIN nextos_native.operational_record r ON r.company_id=c.company_id AND r.resource='CicloMensal' AND r.record_id=g.cycle_id
 JOIN nextos_native.client cl ON cl.company_id=c.company_id AND cl.client_id=r.payload->>'cliente_id'
 WHERE $1 ~ '^[a-f0-9]{64}$' AND $2 ~ '^[A-Za-z0-9_-]{1,120}$' AND $3 ~ '^[A-Za-z0-9_-]{1,120}$'
   AND s.token_hash=$1 AND s.expires_at>clock_timestamp()
   AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
   AND p.payload->>'status'='ativo' AND p.payload->'arquivado'='false'::jsonb
   AND p.payload->>'id'=p.profile_id AND p.payload->>'papel'='admin' AND p.payload->>'email_normalizado'=i.email
   AND (cl.payload->'arquivado'='false'::jsonb OR
    (NOT (cl.payload ? 'arquivado') AND cl.payload->>'status'='ativo'
     AND NOT (cl.payload ?| ARRAY['arquivado_em','arquivado_por','motivo_arquivamento'])))
 FOR SHARE OF s,i,m,p,g,r,cl NOWAIT
 FOR UPDATE OF c NOWAIT
$scope$;
ALTER FUNCTION nextos_cycle_release.lock_scope(text,text,text) OWNER TO nextos_cycle_release_owner;
REVOKE ALL ON FUNCTION nextos_cycle_release.lock_scope(text,text,text) FROM PUBLIC;
GRANT USAGE ON SCHEMA nextos_cycle_release TO nextos_app_operational;
GRANT EXECUTE ON FUNCTION nextos_cycle_release.lock_scope(text,text,text) TO nextos_app_operational;
GRANT SELECT(actor_id,cycle_id,company_id,command_id,fingerprint,report),
 INSERT(company_id,command_id,cycle_id,actor_id,fingerprint,report,effects)
 ON nextos_native.cycle_reconciliation_receipt TO nextos_app_operational;
COMMIT;
