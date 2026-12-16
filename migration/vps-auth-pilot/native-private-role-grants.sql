-- Restricted private candidate; run manually on the reconciled target only.
-- Provision fresh distinct LOGIN NOINHERIT roles/passwords out of band first.
-- No owners, membership, credentials, user data, gate or domain changes here.
BEGIN;
DO $role_check$
DECLARE n text; r record;
BEGIN
 FOREACH n IN ARRAY ARRAY['nextos_app_auth','nextos_app_audit','nextos_app_limiter','nextos_app_projects','nextos_app_portal','nextos_app_clients','nextos_app_deliveries','nextos_app_crm','nextos_app_operational','nextos_app_social_state','nextos_app_social_federation','nextos_app_google_enroll'] LOOP
  SELECT * INTO r FROM pg_roles WHERE rolname=n;
  IF NOT FOUND OR NOT r.rolcanlogin OR r.rolsuper OR r.rolcreaterole
   OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls OR r.rolinherit
   OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)
   OR EXISTS(SELECT 1 FROM pg_database WHERE datdba=r.oid)
   OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspowner=r.oid)
   OR EXISTS(SELECT 1 FROM pg_class WHERE relowner=r.oid)
   OR EXISTS(SELECT 1 FROM pg_proc WHERE proowner=r.oid) THEN
    RAISE EXCEPTION 'Private runtime role not eligible';
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I',current_database(),n);
 END LOOP;
END;
$role_check$;
GRANT USAGE ON SCHEMA nextos_auth TO nextos_app_social_state,nextos_app_social_federation;
GRANT SELECT,INSERT,DELETE ON nextos_auth.social_flow TO nextos_app_social_state;
GRANT SELECT,INSERT,UPDATE ON nextos_auth.social_start_limit TO nextos_app_social_state;
GRANT EXECUTE ON FUNCTION nextos_auth.issue_social_session(text,text,text,text,timestamptz) TO nextos_app_social_federation;
GRANT USAGE ON SCHEMA nextos_auth,nextos_native TO nextos_app_operational;
GRANT SELECT(id,email,enabled,credential_version) ON nextos_auth.identity TO nextos_app_operational;
GRANT SELECT(identity_id,company_id,role,enabled) ON nextos_auth.membership TO nextos_app_operational;
GRANT SELECT(token_hash,identity_id,credential_version,expires_at) ON nextos_auth.session TO nextos_app_operational;
GRANT USAGE ON SCHEMA nextos_read_model TO nextos_app_operational;
GRANT SELECT ON nextos_native.crm_gate,nextos_native.crm_write_grant,nextos_read_model.staff_client_grant,nextos_read_model.client_summary,nextos_native.crm_lifecycle_command TO nextos_app_operational;
GRANT INSERT(company_id,client_id,payload),UPDATE(payload,revision) ON nextos_native.client TO nextos_app_operational;
GRANT INSERT(company_id,client_id,display_name,person_type,status,archived),UPDATE(display_name,person_type,status,archived) ON nextos_read_model.client_summary TO nextos_app_operational;
GRANT INSERT(company_id,command_id,actor_id,action,client_id,fingerprint,revision) ON nextos_native.crm_lifecycle_command TO nextos_app_operational;
GRANT SELECT ON nextos_native.push_gate,nextos_native.push_subscription TO nextos_app_operational;
GRANT INSERT(subscription_id,company_id,identity_id,endpoint_hash,encrypted_subscription,nonce,auth_tag),UPDATE(encrypted_subscription,nonce,auth_tag,active,disabled_at,last_seen_at) ON nextos_native.push_subscription TO nextos_app_operational;
GRANT SELECT ON nextos_native.module_lifecycle_gate,nextos_native.module_lifecycle_command,nextos_read_model.project,nextos_native.project_completion_gate TO nextos_app_operational;
GRANT INSERT(company_id,project_id,command_id,movement_id,cost_cents) ON nextos_native.project_completion_receipt TO nextos_app_operational;
GRANT INSERT(company_id,resource,record_id,command_id,actor_id,action,fingerprint,revision,responsible_before,responsible_after) ON nextos_native.module_lifecycle_command TO nextos_app_operational;
GRANT INSERT(company_id,project_id,title,status,archived),UPDATE(title,status,archived) ON nextos_read_model.project TO nextos_app_operational;
GRANT SELECT ON nextos_native.client,nextos_native.operational_company,nextos_native.operational_profile,nextos_native.operational_record,nextos_native.operational_task_command TO nextos_app_operational;
GRANT UPDATE(payload,revision) ON nextos_native.operational_record TO nextos_app_operational;
GRANT INSERT(company_id,resource,record_id,payload) ON nextos_native.operational_record TO nextos_app_operational;
GRANT SELECT ON nextos_native.operational_finance_gate,nextos_native.operational_finance_command,nextos_native.operational_finance_batch TO nextos_app_operational;
GRANT INSERT(company_id,batch_id,actor_id,fingerprint,line_count) ON nextos_native.operational_finance_batch TO nextos_app_operational;
GRANT SELECT ON nextos_native.operational_automation_gate,nextos_native.operational_automation_command TO nextos_app_operational;
GRANT INSERT(company_id,kind,command_id,actor_id,source_id,fingerprint,created_ids,event_count) ON nextos_native.operational_automation_command TO nextos_app_operational;
GRANT INSERT(company_id,command_id,actor_id,source_id,movement_id,fingerprint) ON nextos_native.operational_finance_command TO nextos_app_operational;
GRANT INSERT(company_id,command_id,actor_id,task_id,fingerprint,event_status) ON nextos_native.operational_task_command TO nextos_app_operational;
GRANT SELECT ON nextos_native.agenda_gate,nextos_native.agenda_command,nextos_native.calendar_sync_job TO nextos_app_operational;
GRANT INSERT(company_id,command_id,actor_id,action,agenda_id,fingerprint,revision) ON nextos_native.agenda_command TO nextos_app_operational;
GRANT INSERT(company_id,agenda_id,revision),UPDATE(revision,status,attempts,next_attempt_at,failure_code) ON nextos_native.calendar_sync_job TO nextos_app_operational;
GRANT USAGE ON SCHEMA nextos_auth,nextos_read_model TO nextos_app_deliveries;
GRANT SELECT(id,enabled,credential_version) ON nextos_auth.identity TO nextos_app_deliveries;
GRANT SELECT(identity_id,company_id,enabled) ON nextos_auth.membership TO nextos_app_deliveries;
GRANT SELECT(token_hash,identity_id,credential_version,expires_at) ON nextos_auth.session TO nextos_app_deliveries;
GRANT SELECT ON nextos_read_model.project,nextos_read_model.staff_project_grant,nextos_read_model.staff_delivery_item,nextos_read_model.staff_delivery_grant,nextos_read_model.staff_delivery_item_grant TO nextos_app_deliveries;
GRANT USAGE ON SCHEMA nextos_portal_pilot TO nextos_app_portal;
GRANT SELECT ON nextos_portal_pilot.eligible_link,nextos_portal_pilot.file_binding,nextos_portal_pilot.login_identifier,nextos_portal_pilot.contract_snapshot,nextos_portal_pilot.contract_receipt TO nextos_app_portal;
GRANT SELECT,INSERT,UPDATE ON nextos_portal_pilot.pin_attempt TO nextos_app_portal;
GRANT USAGE ON SCHEMA nextos_auth TO nextos_app_auth;
GRANT SELECT ON nextos_auth.identity,nextos_auth.membership TO nextos_app_auth;
GRANT SELECT,INSERT,DELETE ON nextos_auth.session TO nextos_app_auth;
GRANT USAGE ON SCHEMA nextos_privacy TO nextos_app_audit,nextos_app_limiter;
GRANT INSERT(id,occurred_at,action,outcome,provider,actor_ref,company_ref) ON nextos_privacy.auth_event TO nextos_app_audit;
GRANT SELECT,INSERT,UPDATE ON nextos_privacy.staff_global_attempt,nextos_privacy.staff_account_attempt TO nextos_app_limiter;
GRANT USAGE ON SCHEMA nextos_auth,nextos_read_model TO nextos_app_projects;
GRANT SELECT(id,enabled,credential_version) ON nextos_auth.identity TO nextos_app_projects;
GRANT SELECT ON nextos_auth.membership,nextos_auth.session TO nextos_app_projects;
GRANT SELECT ON nextos_read_model.project,nextos_read_model.staff_project_grant TO nextos_app_projects;
GRANT USAGE ON SCHEMA nextos_auth,nextos_read_model TO nextos_app_clients;
GRANT SELECT(id,enabled,credential_version) ON nextos_auth.identity TO nextos_app_clients;
GRANT SELECT(identity_id,company_id,enabled) ON nextos_auth.membership TO nextos_app_clients;
GRANT SELECT(token_hash,identity_id,credential_version,expires_at) ON nextos_auth.session TO nextos_app_clients;
GRANT SELECT ON nextos_read_model.client_summary,nextos_read_model.staff_client_grant TO nextos_app_clients;
GRANT USAGE ON SCHEMA nextos_auth,nextos_read_model,nextos_native TO nextos_app_crm;
GRANT SELECT(id,enabled,credential_version) ON nextos_auth.identity TO nextos_app_crm;
GRANT SELECT(identity_id,company_id,role,enabled) ON nextos_auth.membership TO nextos_app_crm;
GRANT SELECT(token_hash,identity_id,credential_version,expires_at) ON nextos_auth.session TO nextos_app_crm;
GRANT SELECT ON nextos_read_model.client_summary,nextos_read_model.staff_client_grant,nextos_native.crm_gate,nextos_native.crm_write_grant,nextos_native.client,nextos_native.crm_command TO nextos_app_crm;
GRANT UPDATE(payload,revision) ON nextos_native.client TO nextos_app_crm;
GRANT UPDATE(display_name,person_type,status) ON nextos_read_model.client_summary TO nextos_app_crm;
GRANT INSERT(company_ref,actor_ref,command_id,client_ref,fingerprint,revision) ON nextos_native.crm_command TO nextos_app_crm;
GRANT SELECT,INSERT,DELETE ON nextos_portal_pilot.portal_session TO nextos_app_portal;
GRANT USAGE ON SCHEMA nextos_auth TO nextos_app_google_enroll;
GRANT EXECUTE ON FUNCTION nextos_auth.redeem_google_staff_invitation(text,text,text,text,text) TO nextos_app_google_enroll;
COMMIT;
