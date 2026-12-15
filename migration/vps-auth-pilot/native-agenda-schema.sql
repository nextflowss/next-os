-- Candidate Agenda writes and durable Google Calendar work. No activation.
BEGIN;
CREATE TABLE nextos_native.agenda_gate (
 company_id text PRIMARY KEY REFERENCES nextos_native.operational_company(company_id),
 write_ready boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_native.agenda_command (
 company_id text NOT NULL REFERENCES nextos_native.operational_company(company_id),
 command_id text NOT NULL CHECK(command_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
 actor_id text NOT NULL,
 action text NOT NULL CHECK(action IN ('create','update','archive','restore')),
 agenda_id text NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 revision bigint NOT NULL CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,command_id)
);
CREATE TABLE nextos_native.calendar_sync_gate (
 company_id text PRIMARY KEY REFERENCES nextos_native.agenda_gate(company_id),
 enabled boolean NOT NULL DEFAULT false,
 calendar_id text NOT NULL UNIQUE CHECK(length(calendar_id) BETWEEN 1 AND 300 AND calendar_id<>'primary'),
 credential_ref text NOT NULL UNIQUE CHECK(credential_ref ~ '^[A-Za-z0-9_-]{1,120}$'),
 destination_reviewed boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_native.calendar_sync_job (
 company_id text NOT NULL REFERENCES nextos_native.agenda_gate(company_id),
 agenda_id text NOT NULL,
 revision bigint NOT NULL CHECK(revision>0),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','delivered','blocked')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 provider_id text,
 provider_calendar_id text,
 last_confirmed_revision bigint,
 failure_code text,
 PRIMARY KEY(company_id,agenda_id),
 CHECK(last_confirmed_revision IS NULL OR last_confirmed_revision<=revision)
);
CREATE INDEX calendar_sync_due ON nextos_native.calendar_sync_job(next_attempt_at) WHERE status='pending';
REVOKE ALL ON nextos_native.agenda_gate,nextos_native.agenda_command,nextos_native.calendar_sync_gate,nextos_native.calendar_sync_job FROM PUBLIC;
COMMIT;
