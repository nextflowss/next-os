-- Optional first-access candidate. Apply after native-social-schema.sql.
BEGIN;
ALTER TABLE nextos_auth.social_flow ADD COLUMN enrollment_hash text,
 ADD COLUMN enrollment_company text,
 ADD CONSTRAINT social_flow_enrollment_pair CHECK (
   (enrollment_hash IS NULL AND enrollment_company IS NULL) OR
   (enrollment_hash IS NOT NULL AND enrollment_company IS NOT NULL AND provider='google'
    AND enrollment_hash ~ '^[0-9a-f]{64}$' AND enrollment_company ~ '^[A-Za-z0-9_-]{1,120}$')
 );
COMMIT;
