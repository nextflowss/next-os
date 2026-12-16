-- Optional checkout claim only. Apply after native-staff-enrollment-flow-upgrade.sql.
-- The state role is not authorized to provision a company or an identity.
BEGIN;
ALTER TABLE nextos_auth.social_flow
 ADD COLUMN checkout_session_id text,
 ADD COLUMN checkout_activation_hash text,
 ADD CONSTRAINT social_flow_checkout_pair CHECK (
   (checkout_session_id IS NULL AND checkout_activation_hash IS NULL)
   OR (checkout_session_id IS NOT NULL AND checkout_activation_hash IS NOT NULL
       AND enrollment_hash IS NULL AND enrollment_company IS NULL AND provider='google'
       AND checkout_session_id ~ '^cs_(test|live)_[A-Za-z0-9]{1,200}$'
       AND checkout_activation_hash ~ '^[0-9a-f]{64}$')
 );
COMMIT;
