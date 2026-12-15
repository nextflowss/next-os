-- Independent internal Web Push registration. No live delivery or gate activation.
BEGIN;
CREATE TABLE nextos_native.push_gate (
 company_id text PRIMARY KEY REFERENCES nextos_native.operational_company(company_id),
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_native.push_subscription (
 subscription_id uuid PRIMARY KEY,
 company_id text NOT NULL, identity_id text NOT NULL,
 endpoint_hash text UNIQUE NOT NULL CHECK(endpoint_hash ~ '^[a-f0-9]{64}$'),
 encrypted_subscription bytea NOT NULL CHECK(octet_length(encrypted_subscription) BETWEEN 32 AND 8192),
 nonce bytea NOT NULL CHECK(octet_length(nonce)=12),
 auth_tag bytea NOT NULL CHECK(octet_length(auth_tag)=16),
 active boolean NOT NULL DEFAULT true,
 subscribed_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz NOT NULL DEFAULT now(),
 disabled_at timestamptz,
 FOREIGN KEY(company_id,identity_id) REFERENCES nextos_native.operational_profile(company_id,identity_id)
);
CREATE INDEX push_subscription_scope ON nextos_native.push_subscription(company_id,identity_id,active);
REVOKE ALL ON nextos_native.push_gate,nextos_native.push_subscription FROM PUBLIC;
COMMIT;
