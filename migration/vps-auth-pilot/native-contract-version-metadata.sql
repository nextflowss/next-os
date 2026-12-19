-- Additive, empty metadata index; review and provision separately. No files or portal grants.
BEGIN;
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_migration_[a-z0-9_]{3,60}$'
 THEN RAISE EXCEPTION 'Dedicated Next OS migration database required'; END IF;
END $guard$;
CREATE ROLE nextos_contractmeta_definer NOLOGIN NOINHERIT;
CREATE ROLE nextos_app_contractmeta_reader NOLOGIN NOINHERIT;
CREATE SCHEMA nextos_contractmeta;
REVOKE ALL ON SCHEMA nextos_contractmeta FROM PUBLIC;
CREATE TABLE nextos_contractmeta.version_index (
 company_id text NOT NULL, contract_id text NOT NULL, client_id text NOT NULL,
 display_ref uuid NOT NULL, document_version text NOT NULL CHECK(document_version ~ '^[A-Za-z0-9_./-]{1,120}$'),
 status text NOT NULL CHECK(status IN ('emitido','substituido')),
 issued_at timestamptz NOT NULL,
 review_state text NOT NULL CHECK(review_state IN ('snapshot_verified','quarantined')),
 PRIMARY KEY(company_id,contract_id,display_ref), UNIQUE(company_id,contract_id,document_version)
);
REVOKE ALL ON nextos_contractmeta.version_index FROM PUBLIC;
CREATE VIEW nextos_contractmeta.contract_scope AS
 SELECT company_id,record_id AS contract_id,payload->>'cliente_id' AS client_id
 FROM nextos_native.operational_record WHERE resource='Contrato'
  AND payload->>'id'=record_id AND payload->>'empresa_id'=company_id;
CREATE VIEW nextos_contractmeta.admin_session_scope AS
 SELECT s.token_hash,s.expires_at,m.company_id
 FROM nextos_auth.session s
 JOIN nextos_auth.identity i ON i.id=s.identity_id AND i.enabled AND i.credential_version=s.credential_version
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.enabled AND m.role='admin'
 JOIN nextos_native.operational_company c ON c.company_id=m.company_id AND c.read_ready
 JOIN nextos_native.operational_profile p ON p.company_id=m.company_id AND p.identity_id=i.id
 WHERE c.payload->>'id'=m.company_id AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
  AND p.payload->>'id'=p.profile_id AND p.payload->>'user_id'=i.id AND p.payload->>'empresa_id'=m.company_id
  AND p.payload->>'email_normalizado'=i.email AND p.payload->>'papel'='admin'
  AND p.payload->>'status'='ativo' AND p.payload->'arquivado'='false'::jsonb
  AND jsonb_typeof(p.payload->'modulos_habilitados')='array' AND p.payload->'modulos_habilitados' ? 'contratos';
CREATE FUNCTION nextos_contractmeta.list_reviewed_versions(p_session_hash text,p_company text,p_contract text)
 RETURNS TABLE(display_ref uuid,document_version text,status text,issued_at timestamptz)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $fn$
 SELECT v.display_ref,v.document_version,v.status,v.issued_at
 FROM nextos_contractmeta.version_index v
 JOIN nextos_contractmeta.contract_scope c USING(company_id,contract_id,client_id)
 WHERE p_session_hash ~ '^[a-f0-9]{64}$' AND p_company ~ '^[A-Za-z0-9_-]{1,120}$' AND p_contract ~ '^[A-Za-z0-9_-]{1,120}$'
 AND v.company_id=p_company AND v.contract_id=p_contract AND v.review_state='snapshot_verified'
 AND EXISTS(SELECT 1 FROM nextos_contractmeta.admin_session_scope s
  WHERE (s.token_hash,s.company_id)=(p_session_hash,p_company) AND s.expires_at>statement_timestamp())
 ORDER BY v.issued_at DESC,v.display_ref LIMIT 50
$fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA nextos_contractmeta FROM PUBLIC;
ALTER FUNCTION nextos_contractmeta.list_reviewed_versions(text,text,text) OWNER TO nextos_contractmeta_definer;
GRANT USAGE ON SCHEMA nextos_contractmeta TO nextos_contractmeta_definer,nextos_app_contractmeta_reader;
GRANT SELECT ON nextos_contractmeta.version_index,nextos_contractmeta.contract_scope,nextos_contractmeta.admin_session_scope TO nextos_contractmeta_definer;
-- The app role is NOLOGIN until independently provisioned. Do not grant it table/view rights.
GRANT EXECUTE ON FUNCTION nextos_contractmeta.list_reviewed_versions(text,text,text) TO nextos_app_contractmeta_reader;
COMMIT;
