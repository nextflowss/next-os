-- QA candidate. Not read by a launcher. Apply only after staff display tables
-- in an isolated nextos_migration_* database. No production account/role activation.
BEGIN;
DO $guard$
BEGIN
 IF pg_catalog.current_database() !~ '^nextos_migration_[a-z0-9_]{3,60}$' THEN
  RAISE EXCEPTION 'display capability requires isolated migration database';
 END IF;
END;
$guard$;
CREATE ROLE nextos_staff_display_definer NOLOGIN NOINHERIT;
CREATE ROLE nextos_app_staff_display_cap NOLOGIN NOINHERIT;
CREATE SCHEMA nextos_staff_display_api;
REVOKE ALL ON SCHEMA nextos_staff_display_api FROM PUBLIC;

GRANT USAGE ON SCHEMA nextos_auth,nextos_native TO nextos_staff_display_definer;
GRANT SELECT(token_hash,identity_id,credential_version,expires_at)
 ON nextos_auth.session TO nextos_staff_display_definer;
GRANT SELECT(id,email,enabled,credential_version)
 ON nextos_auth.identity TO nextos_staff_display_definer;
GRANT SELECT(identity_id,company_id,role,enabled)
 ON nextos_auth.membership TO nextos_staff_display_definer;
GRANT SELECT(company_id,payload,read_ready)
 ON nextos_native.operational_company TO nextos_staff_display_definer;
GRANT SELECT(company_id,identity_id,profile_id,payload)
 ON nextos_native.operational_profile TO nextos_staff_display_definer;
GRANT SELECT(company_id,profile_id,revision,display_name),
 INSERT(company_id,profile_id,revision,display_name)
 ON nextos_native.staff_display_revision TO nextos_staff_display_definer;
GRANT SELECT(company_id,profile_id,revision),
 INSERT(company_id,profile_id,revision,actor_ref)
 ON nextos_native.staff_display_event TO nextos_staff_display_definer;

-- Unexposed helper. The same active tenant/actor/admin/usuarios gate is enforced
-- again at this layer; the HTTP layer must retain validatedScope + canPerform.
-- Keep this SQL allowlist synchronized with shared/nextos-access.ts; tests
-- reject drift. No raw credential, identity or permissions leave the API.
CREATE FUNCTION nextos_staff_display_api.eligible(p_hash text,p_tenant text,p_actor text,p_profiles text[])
RETURNS TABLE(profile_id text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO pg_catalog, pg_temp SET row_security TO on
AS $elig$
 SELECT t.profile_id
 FROM nextos_auth.session s
 JOIN nextos_auth.identity a ON a.id=s.identity_id AND a.enabled AND a.credential_version=s.credential_version
 JOIN nextos_auth.membership am ON am.identity_id=a.id AND am.company_id=p_tenant AND am.enabled AND am.role='admin'
 JOIN nextos_native.operational_company c ON c.company_id=p_tenant AND c.read_ready
 JOIN nextos_native.operational_profile ap ON ap.company_id=p_tenant AND ap.identity_id=a.id
 JOIN nextos_native.operational_profile t ON t.company_id=p_tenant AND t.profile_id=ANY(p_profiles)
 JOIN nextos_auth.identity ti ON ti.id=t.identity_id AND ti.enabled
 JOIN nextos_auth.membership tm ON tm.identity_id=ti.id AND tm.company_id=p_tenant AND tm.enabled
 WHERE p_hash ~ '^[0-9a-f]{64}$'
  AND p_tenant ~ '^[A-Za-z0-9_-]{1,120}$' AND p_actor ~ '^[A-Za-z0-9_-]{1,120}$'
  AND cardinality(p_profiles) BETWEEN 1 AND 500
  AND s.token_hash=p_hash AND s.expires_at>statement_timestamp() AND a.id=p_actor
  AND c.payload->>'id'=p_tenant AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
  AND c.payload->>'plano' IN ('interno','start','business','pro','pro_max')
  AND ap.payload->>'id'=ap.profile_id AND ap.payload->>'empresa_id'=p_tenant AND ap.payload->>'user_id'=a.id
  AND ap.payload->>'papel'='admin' AND ap.payload->>'status'='ativo' AND ap.payload->'arquivado'='false'::jsonb
  AND ap.payload->>'email_normalizado'=a.email AND jsonb_typeof(ap.payload->'categorias_responsabilidade')='array'
  AND jsonb_typeof(ap.payload->'modulos_habilitados')='array'
  AND ap.payload->'modulos_habilitados' @> '["usuarios"]'::jsonb
  AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ap.payload->'modulos_habilitados')='array'
          THEN ap.payload->'modulos_habilitados' ELSE '[]'::jsonb END) AS m(v)
    WHERE NOT (m.v <@ '["hoje","visao_geral","ciclos","tarefas","pecas","roteiros_ia","clientes","propostas_ia","contratos","financeiro","financeiro_caixa","central_ia_producao","central_ia_comercial","catalogo","trabalhos","projetos","documentacao","configuracoes","usuarios"]'::jsonb)
      OR jsonb_typeof(m.v)<>'string'
  )
  AND t.payload->>'id'=t.profile_id AND t.payload->>'empresa_id'=p_tenant AND t.payload->>'user_id'=ti.id
  AND t.payload->'arquivado'='false'::jsonb AND t.payload->>'status'='ativo' AND t.payload->>'email_normalizado'=ti.email
  AND t.payload->>'papel'=CASE tm.role WHEN 'operations' THEN 'producao' WHEN 'commercial' THEN 'comercial' WHEN 'finance' THEN 'financeiro' END;
$elig$;

CREATE FUNCTION nextos_staff_display_api.read_names(p_hash text,p_tenant text,p_actor text,p_profiles text[])
RETURNS TABLE(profile_id text,revision integer,display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog, pg_temp SET row_security TO on
AS $read$
 SELECT DISTINCT ON (r.profile_id) r.profile_id,r.revision,r.display_name::text
 FROM nextos_staff_display_api.eligible(p_hash,p_tenant,p_actor,p_profiles) t
 JOIN nextos_native.staff_display_revision r ON r.company_id=p_tenant AND r.profile_id=t.profile_id
 JOIN nextos_native.staff_display_event e ON e.company_id=r.company_id AND e.profile_id=r.profile_id AND e.revision=r.revision
 ORDER BY r.profile_id,r.revision DESC;
$read$;

CREATE FUNCTION nextos_staff_display_api.append_name(
 p_hash text,p_tenant text,p_actor text,p_profile text,p_expected integer,p_name text,p_actor_ref text)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO pg_catalog, pg_temp SET row_security TO on
AS $write$
DECLARE v_revision integer;
BEGIN
 IF current_setting('transaction_isolation')<>'serializable' THEN
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='serializable transaction required';
 END IF;
 IF p_profile IS NULL OR p_profile !~ '^[A-Za-z0-9_-]{1,120}$'
  OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647
  OR p_name IS NULL OR length(p_name) NOT BETWEEN 1 AND 120 OR p_name<>btrim(p_name)
  OR p_name ~ '[[:cntrl:]]'
  OR p_actor_ref IS NULL OR p_actor_ref !~ '^[0-9a-f]{64}$'
 THEN
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid display request';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM nextos_staff_display_api.eligible(p_hash,p_tenant,p_actor,ARRAY[p_profile])) THEN
  RETURN -1;
 END IF;
 INSERT INTO nextos_native.staff_display_revision(company_id,profile_id,revision,display_name)
 SELECT p_tenant,p_profile,p_expected+1,p_name
 WHERE COALESCE((SELECT MAX(r.revision) FROM nextos_native.staff_display_revision r
                 WHERE r.company_id=p_tenant AND r.profile_id=p_profile),0)=p_expected
 ON CONFLICT(company_id,profile_id,revision) DO NOTHING RETURNING revision INTO v_revision;
 IF v_revision IS NULL THEN RETURN 0; END IF;
 INSERT INTO nextos_native.staff_display_event(company_id,profile_id,revision,actor_ref)
 VALUES(p_tenant,p_profile,v_revision,p_actor_ref);
 RETURN v_revision;
END;
$write$;

-- Revoke default EXECUTE in the creation transaction, before transfer.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA nextos_staff_display_api FROM PUBLIC;
GRANT USAGE ON SCHEMA nextos_staff_display_api TO nextos_staff_display_definer,nextos_app_staff_display_cap;
ALTER FUNCTION nextos_staff_display_api.eligible(text,text,text,text[]) OWNER TO nextos_staff_display_definer;
ALTER FUNCTION nextos_staff_display_api.read_names(text,text,text,text[]) OWNER TO nextos_staff_display_definer;
ALTER FUNCTION nextos_staff_display_api.append_name(text,text,text,text,integer,text,text) OWNER TO nextos_staff_display_definer;
GRANT EXECUTE ON FUNCTION nextos_staff_display_api.read_names(text,text,text,text[]),
 nextos_staff_display_api.append_name(text,text,text,text,integer,text,text) TO nextos_app_staff_display_cap;
-- Reject altered default grants rather than silently exposing a new definer.
DO $acl$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_proc p
   JOIN pg_namespace n ON n.oid=p.pronamespace
   CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) g
   WHERE n.nspname='nextos_staff_display_api'
   AND g.grantee<>p.proowner
   AND NOT (p.prosecdef AND g.grantee='nextos_app_staff_display_cap'::regrole
            AND g.privilege_type='EXECUTE' AND NOT g.is_grantable))
 OR EXISTS(SELECT 1 FROM pg_namespace n
   CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) g
   WHERE n.nspname='nextos_staff_display_api' AND n.nspowner<>g.grantee
   AND NOT (g.grantee IN ('nextos_staff_display_definer'::regrole,'nextos_app_staff_display_cap'::regrole)
            AND g.privilege_type='USAGE' AND NOT g.is_grantable))
 THEN
  RAISE EXCEPTION 'unexpected display capability ACL';
 END IF;
END;
$acl$;
COMMIT;
