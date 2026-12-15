-- Apply only after reviewed runtime role creation in the isolated target.
-- No CREATE ROLE, password, LOGIN grant, gate activation or production action.
BEGIN;
-- PostgreSQL requires UPDATE privilege on at least one column for row locks.
-- These inert markers can only be false. Runtime roles cannot alter gate state.
ALTER TABLE nextos_native.operational_company ADD COLUMN worker_lock_marker boolean NOT NULL DEFAULT false CHECK(worker_lock_marker=false);
ALTER TABLE nextos_native.daily_maintenance_gate ADD COLUMN worker_lock_marker boolean NOT NULL DEFAULT false CHECK(worker_lock_marker=false);
ALTER TABLE nextos_native.cycle_drive_gate ADD COLUMN worker_lock_marker boolean NOT NULL DEFAULT false CHECK(worker_lock_marker=false);
GRANT USAGE ON SCHEMA nextos_native,nextos_auth,nextos_read_model TO nextos_scheduler;
GRANT USAGE ON SCHEMA nextos_native,nextos_auth TO nextos_drive_worker;
GRANT SELECT(id,enabled) ON nextos_auth.identity TO nextos_scheduler;
GRANT SELECT(id,email,enabled) ON nextos_auth.identity TO nextos_drive_worker;
GRANT SELECT(identity_id,company_id,enabled) ON nextos_auth.membership TO nextos_scheduler,nextos_drive_worker;
GRANT SELECT ON nextos_native.operational_profile,nextos_native.operational_company,nextos_native.daily_maintenance_gate TO nextos_scheduler,nextos_drive_worker;
GRANT UPDATE(worker_lock_marker) ON nextos_native.operational_company,nextos_native.daily_maintenance_gate TO nextos_scheduler,nextos_drive_worker;
GRANT SELECT ON nextos_native.client,nextos_native.operational_record TO nextos_scheduler,nextos_drive_worker;
GRANT INSERT(company_id,resource,record_id,payload),UPDATE(payload,revision) ON nextos_native.operational_record TO nextos_scheduler;
GRANT UPDATE(payload,revision) ON nextos_native.operational_record,nextos_native.client TO nextos_drive_worker;
GRANT SELECT(company_id,project_id,status,archived),UPDATE(status) ON nextos_read_model.project TO nextos_scheduler;
GRANT SELECT ON nextos_native.daily_maintenance_job TO nextos_scheduler;
GRANT INSERT(company_id,business_date,next_attempt_at),UPDATE(status,attempts,next_attempt_at,completed_at,result,failure_code) ON nextos_native.daily_maintenance_job TO nextos_scheduler;
GRANT INSERT(company_id,business_date,resource,record_id,event_kind,action,fields,original_command,original_correlation),SELECT(id) ON nextos_native.daily_maintenance_event TO nextos_scheduler;
GRANT INSERT(company_id,cycle_id,client_id,month_ref,business_date) ON nextos_native.cycle_drive_outbox TO nextos_scheduler;
GRANT SELECT ON nextos_native.cycle_drive_gate,nextos_native.cycle_drive_outbox,nextos_native.drive_folder_reservation TO nextos_drive_worker;
GRANT UPDATE(worker_lock_marker) ON nextos_native.cycle_drive_gate TO nextos_drive_worker;
GRANT UPDATE(status,attempts,next_attempt_at,delivered_at,failure_code) ON nextos_native.cycle_drive_outbox TO nextos_drive_worker;
GRANT INSERT(company_id,client_id,context_key,folder_role,folder_id,parent_id,specification,provider_generated) ON nextos_native.drive_folder_reservation TO nextos_drive_worker;
GRANT INSERT(company_id,cycle_id,client_revision,cycle_revision,recording_count,confirmed_at) ON nextos_native.drive_delivery_receipt TO nextos_drive_worker;
COMMIT;
