-- Native cycle Drive delivery: additive schema, explicit operator approval.
BEGIN;
CREATE TABLE nextos_native.cycle_drive_gate (
 company_id text PRIMARY KEY REFERENCES nextos_native.operational_company(company_id),
 enabled boolean NOT NULL DEFAULT false,
 root_folder_id text NOT NULL UNIQUE CHECK(root_folder_id ~ '^[A-Za-z0-9_-]{1,200}$'),
 credential_ref text NOT NULL CHECK(credential_ref ~ '^[A-Za-z0-9_-]{1,120}$'),
 public_links_reviewed boolean NOT NULL DEFAULT false
);
ALTER TABLE nextos_native.cycle_drive_outbox ADD COLUMN attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5);
ALTER TABLE nextos_native.cycle_drive_outbox ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE nextos_native.cycle_drive_outbox ADD COLUMN delivered_at timestamptz;
ALTER TABLE nextos_native.cycle_drive_outbox ADD COLUMN failure_code text CHECK(failure_code IN ('DRIVE_REVIEW_REQUIRED','DRIVE_PROVIDER_UNAVAILABLE','DRIVE_CREDENTIAL_UNAVAILABLE','DRIVE_SNAPSHOT_CHANGED'));
ALTER TABLE nextos_native.cycle_drive_outbox ADD CONSTRAINT cycle_drive_confirmed CHECK((status='delivered')=(delivered_at IS NOT NULL));
CREATE INDEX cycle_drive_due ON nextos_native.cycle_drive_outbox(next_attempt_at) WHERE status='pending';
CREATE TABLE nextos_native.drive_folder_reservation (
 company_id text NOT NULL REFERENCES nextos_native.cycle_drive_gate(company_id),
 client_id text NOT NULL,
 context_key text NOT NULL,
 folder_role text NOT NULL,
 folder_id text NOT NULL UNIQUE CHECK(folder_id ~ '^[A-Za-z0-9_-]{1,200}$'),
 parent_id text NOT NULL CHECK(parent_id ~ '^[A-Za-z0-9_-]{1,200}$'),
 specification jsonb NOT NULL CHECK(jsonb_typeof(specification)='object'),
 provider_generated boolean NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,client_id,context_key,folder_role)
);
CREATE TABLE nextos_native.drive_delivery_receipt (
 company_id text NOT NULL,
 cycle_id text NOT NULL,
 client_revision bigint NOT NULL CHECK(client_revision>1),
 cycle_revision bigint NOT NULL CHECK(cycle_revision>1),
 recording_count integer NOT NULL CHECK(recording_count BETWEEN 0 AND 120),
 confirmed_at timestamptz NOT NULL,
 PRIMARY KEY(company_id,cycle_id),
 FOREIGN KEY(company_id,cycle_id) REFERENCES nextos_native.cycle_drive_outbox(company_id,cycle_id)
);
REVOKE ALL ON nextos_native.cycle_drive_gate,nextos_native.drive_folder_reservation,nextos_native.drive_delivery_receipt FROM PUBLIC;
COMMIT;
