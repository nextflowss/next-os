BEGIN;
CREATE SCHEMA nextos_portal_pilot;
REVOKE ALL ON SCHEMA nextos_portal_pilot FROM PUBLIC;
CREATE TABLE nextos_portal_pilot.access_link (
  link_hash text PRIMARY KEY CHECK (link_hash ~ '^[0-9a-f]{64}$'),
  company_id text NOT NULL, client_id text NOT NULL, scope_type text NOT NULL CHECK (scope_type IN ('cycle','project')), scope_id text NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 120),
  pin_hash text NOT NULL CHECK (pin_hash ~ '^[A-Za-z0-9_-]{43}$'),
  pin_version uuid NOT NULL DEFAULT gen_random_uuid(),
  expires_at timestamptz NOT NULL,
  access_starts_on date NOT NULL,
  access_ends_on date,
  contract_state text NOT NULL CHECK (contract_state IN ('ativo','encerrado','inativo')),
  CHECK (scope_type <> 'project' OR access_ends_on IS NOT NULL),
  CHECK (access_ends_on IS NULL OR access_ends_on >= access_starts_on),
  enabled boolean NOT NULL DEFAULT false,
  UNIQUE(link_hash, company_id, client_id, scope_type,scope_id)
);
-- One eligibility boundary for identifier, PIN, session and PDF.
CREATE VIEW nextos_portal_pilot.eligible_link AS
SELECT * FROM nextos_portal_pilot.access_link
WHERE enabled AND expires_at > now()
  AND access_starts_on <= (now() AT TIME ZONE 'America/Fortaleza')::date
  AND (access_ends_on IS NULL OR access_ends_on >= (now() AT TIME ZONE 'America/Fortaleza')::date)
  AND (contract_state = 'ativo' OR (scope_type = 'project' AND contract_state = 'encerrado'));
CREATE TABLE nextos_portal_pilot.file_binding (
  link_hash text NOT NULL, company_id text NOT NULL, client_id text NOT NULL, scope_type text NOT NULL CHECK (scope_type IN ('cycle','project')), scope_id text NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 120),
  audience text NOT NULL CHECK (audience IN ('client','production')),
  object_id text NOT NULL CHECK (object_id ~ '^[A-Za-z0-9_-]{1,120}$'),
  approved boolean NOT NULL DEFAULT false,
  PRIMARY KEY(link_hash,audience),
  FOREIGN KEY(link_hash,company_id,client_id,scope_type,scope_id)
    REFERENCES nextos_portal_pilot.access_link(link_hash,company_id,client_id,scope_type,scope_id)
);
-- Read-only projection from verified immutable originals, not a signing store.
CREATE TABLE nextos_portal_pilot.contract_snapshot (
  document_id text PRIMARY KEY CHECK (document_id ~ '^[A-Za-z0-9_-]{1,120}$'),
  link_hash text NOT NULL, company_id text NOT NULL, client_id text NOT NULL, scope_type text NOT NULL, scope_id text NOT NULL,
  version text NOT NULL CHECK (length(version) BETWEEN 1 AND 120),
  document_hash text NOT NULL CHECK (document_hash ~ '^[0-9a-f]{64}$'),
  state text NOT NULL CHECK (state IN ('issued','superseded')),
  object_id text NOT NULL CHECK (object_id ~ '^[A-Za-z0-9_-]{1,120}$'),
  UNIQUE (document_id,version,document_hash),
  FOREIGN KEY (link_hash,company_id,client_id,scope_type,scope_id)
    REFERENCES nextos_portal_pilot.access_link(link_hash,company_id,client_id,scope_type,scope_id)
);
CREATE UNIQUE INDEX one_issued_contract_per_pilot_link
  ON nextos_portal_pilot.contract_snapshot(link_hash) WHERE state='issued';
CREATE TABLE nextos_portal_pilot.contract_receipt (
  document_id text PRIMARY KEY, version text NOT NULL, document_hash text NOT NULL,
  source_acceptance_id text NOT NULL UNIQUE,
  accepted_at timestamptz NOT NULL,
  object_id text CHECK (object_id ~ '^[A-Za-z0-9_-]{1,120}$'),
  FOREIGN KEY (document_id,version,document_hash)
    REFERENCES nextos_portal_pilot.contract_snapshot(document_id,version,document_hash)
);
CREATE TABLE nextos_portal_pilot.login_identifier (
  identifier_hmac text NOT NULL CHECK (identifier_hmac ~ '^[0-9a-f]{64}$'),
  reference_nonce uuid NOT NULL,
  link_hash text NOT NULL, company_id text NOT NULL, client_id text NOT NULL, scope_type text NOT NULL CHECK (scope_type IN ('cycle','project')), scope_id text NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 120),
  PRIMARY KEY(identifier_hmac,link_hash),
  FOREIGN KEY(link_hash,company_id,client_id,scope_type,scope_id)
    REFERENCES nextos_portal_pilot.access_link(link_hash,company_id,client_id,scope_type,scope_id)
);
CREATE TABLE nextos_portal_pilot.pin_attempt (
  link_hash text PRIMARY KEY REFERENCES nextos_portal_pilot.access_link(link_hash),
  window_start timestamptz NOT NULL DEFAULT now(),
  attempted smallint NOT NULL DEFAULT 1 CHECK (attempted BETWEEN 1 AND 5)
);
-- Only SHA-256 digests of random browser session handles are stored.
CREATE TABLE nextos_portal_pilot.portal_session (
  session_hash text PRIMARY KEY CHECK (session_hash ~ '^[0-9a-f]{64}$'),
  link_hash text NOT NULL REFERENCES nextos_portal_pilot.access_link(link_hash) ON DELETE CASCADE,
  pin_version uuid NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX portal_session_expiry ON nextos_portal_pilot.portal_session(expires_at,session_hash);
CREATE FUNCTION nextos_portal_pilot.advance_pin_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.pin_hash IS DISTINCT FROM OLD.pin_hash OR NEW.enabled IS DISTINCT FROM OLD.enabled
    OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
    OR (NEW.contract_state,NEW.access_starts_on,NEW.access_ends_on) IS DISTINCT FROM
       (OLD.contract_state,OLD.access_starts_on,OLD.access_ends_on)
    OR (NEW.company_id,NEW.client_id,NEW.scope_type,NEW.scope_id) IS DISTINCT FROM
       (OLD.company_id,OLD.client_id,OLD.scope_type,OLD.scope_id) THEN
    NEW.pin_version := gen_random_uuid();
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER portal_pin_version BEFORE UPDATE ON nextos_portal_pilot.access_link
FOR EACH ROW EXECUTE FUNCTION nextos_portal_pilot.advance_pin_version();
COMMIT;
