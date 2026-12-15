-- Provision the dedicated LOGIN role separately, without elevated privileges or memberships.
BEGIN;
GRANT USAGE ON SCHEMA nextos_native,nextos_auth TO nextos_calendar_worker;
GRANT SELECT ON nextos_native.calendar_agenda_source,nextos_native.calendar_company_source TO nextos_calendar_worker;
GRANT SELECT(company_id,write_ready) ON nextos_native.agenda_gate TO nextos_calendar_worker;
GRANT SELECT(company_id,enabled,calendar_id,credential_ref,destination_reviewed) ON nextos_native.calendar_sync_gate TO nextos_calendar_worker;
GRANT SELECT ON nextos_native.calendar_sync_job TO nextos_calendar_worker;
GRANT UPDATE(status,attempts,next_attempt_at,provider_id,provider_calendar_id,last_confirmed_revision,failure_code)
 ON nextos_native.calendar_sync_job TO nextos_calendar_worker;
COMMIT;
