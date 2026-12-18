-- Isolated candidate only. No activation, existing table changes or role grants.
BEGIN;
CREATE TABLE nextos_native.staff_display_revision (
 company_id text NOT NULL, profile_id text NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 display_name varchar(120) NOT NULL CHECK(length(display_name)>0 AND display_name=btrim(display_name) AND display_name !~ '[[:cntrl:]]'),
 PRIMARY KEY(company_id,profile_id,revision),
 FOREIGN KEY(company_id,profile_id) REFERENCES nextos_native.operational_profile(company_id,profile_id)
);
CREATE TABLE nextos_native.staff_display_event (
 company_id text NOT NULL, profile_id text NOT NULL, revision integer NOT NULL,
 actor_ref text NOT NULL CHECK(actor_ref ~ '^[a-f0-9]{64}$'),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(company_id,profile_id,revision),
 FOREIGN KEY(company_id,profile_id,revision) REFERENCES nextos_native.staff_display_revision(company_id,profile_id,revision)
);
-- Mutual binding prevents a display row or an audit event from committing alone.
ALTER TABLE nextos_native.staff_display_revision ADD CONSTRAINT staff_display_revision_requires_event
 FOREIGN KEY(company_id,profile_id,revision) REFERENCES nextos_native.staff_display_event(company_id,profile_id,revision)
 DEFERRABLE INITIALLY DEFERRED;
REVOKE ALL ON nextos_native.staff_display_revision,nextos_native.staff_display_event FROM PUBLIC;
COMMIT;
