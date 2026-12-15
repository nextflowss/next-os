-- Candidate-only read projections for the independent Calendar role.
BEGIN;
CREATE VIEW nextos_native.calendar_agenda_source WITH (security_barrier=true) AS
 SELECT company_id,resource,record_id,payload,revision
 FROM nextos_native.operational_record WHERE resource='Agenda';
CREATE VIEW nextos_native.calendar_company_source WITH (security_barrier=true) AS
 SELECT company_id,read_ready,
  (payload->>'status'='ativa' AND payload->'arquivado'='false'::jsonb) AS active
 FROM nextos_native.operational_company;
REVOKE ALL ON nextos_native.calendar_agenda_source,nextos_native.calendar_company_source FROM PUBLIC;
COMMIT;
