-- Optional validation-only capability for the isolated private activation launcher.
-- Apply in reviewed PostgreSQL only after native-platform-principal-digest-activation.sql.
BEGIN;
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_migration_[a-z0-9_]{1,42}$' OR
  EXISTS (SELECT 1 FROM pg_proc p WHERE
    p.oid='nextos_platform.issue_google_principal_session(uuid,text,text,text,timestamptz)'::regprocedure
    AND p.proowner<>current_user::regrole::oid) THEN
  RAISE EXCEPTION 'private_platform_activation_migration_scope_invalid';
 END IF;
END
$guard$;
CREATE FUNCTION nextos_platform.is_principal_digest_nomination_armed(p_grant uuid,p_approval uuid)
 RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp
 AS $fn$
 SELECT EXISTS (
  SELECT 1 FROM nextos_platform.principal_digest_nomination n
  WHERE n.grant_id=p_grant AND n.approval_ref=p_approval
   AND n.armed_at IS NOT NULL AND n.armed_at<=clock_timestamp()
   AND n.expires_at>clock_timestamp()
   AND n.consumed_at IS NULL AND n.revoked_at IS NULL
 )
$fn$;
REVOKE ALL ON FUNCTION nextos_platform.is_principal_digest_nomination_armed(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nextos_platform.is_principal_digest_nomination_armed(uuid,uuid) TO nextos_app_google_principal;
COMMIT;
