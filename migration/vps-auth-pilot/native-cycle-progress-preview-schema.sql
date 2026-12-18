-- Candidate only. Apply after native-operational-schema on a disposable DB.
-- No gate enrollment, grants or writes to existing records.
BEGIN;
CREATE TABLE nextos_native.cycle_progress_preview_gate (
 company_id text PRIMARY KEY REFERENCES nextos_native.operational_company(company_id),
 preview_ready boolean NOT NULL DEFAULT false
);
REVOKE ALL ON nextos_native.cycle_progress_preview_gate FROM PUBLIC;
COMMIT;
