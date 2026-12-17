-- Apply separately only after roles are created and their effective privileges
-- and object owners reviewed. Keep sales enrollment away from browser/public
-- HTTPS proof extraction, Stripe webhooks, DB admin and regular staff logins.
BEGIN;
DO $guard$
DECLARE r pg_catalog.pg_roles%ROWTYPE;
BEGIN
 FOR r IN SELECT * FROM pg_catalog.pg_roles WHERE rolname IN ('nextos_app_sales_enroll','nextos_app_sales') LOOP
   IF r.rolsuper OR r.rolinherit OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members WHERE member=r.oid)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relowner=r.oid)
   THEN RAISE EXCEPTION 'Sales role is not isolated'; END IF;
 END LOOP;
 IF has_table_privilege('nextos_app_sales_enroll','nextos_sales.checkout','SELECT, INSERT, UPDATE, DELETE')
   OR has_table_privilege('nextos_app_sales_enroll','nextos_sales.cutover_gate','SELECT, INSERT, UPDATE, DELETE')
   OR has_table_privilege('nextos_app_sales','nextos_sales.workspace_entitlement','SELECT, INSERT, UPDATE, DELETE')
   OR has_table_privilege('nextos_app_sales','nextos_sales.workspace_activation_gate','SELECT, INSERT, UPDATE, DELETE')
   OR has_table_privilege('nextos_app_sales_enroll','nextos_sales.workspace_activation_gate','SELECT, INSERT, UPDATE, DELETE')
 THEN RAISE EXCEPTION 'Unexpected sales table privileges'; END IF;
END;
$guard$;
GRANT USAGE ON SCHEMA nextos_sales TO nextos_app_sales_enroll,nextos_app_sales;
GRANT EXECUTE ON FUNCTION nextos_sales.redeem_workspace_checkout(text,text,text,text,text) TO nextos_app_sales_enroll;
GRANT EXECUTE ON FUNCTION nextos_sales.workspace_provisioned(text),nextos_sales.workspace_activation_available(text) TO nextos_app_sales;
-- Authorization guard has no runtime grant yet. Grant EXECUTE narrowly to each
-- already-reviewed, scope-authorized staff/portal/worker role while integrating.
COMMIT;
