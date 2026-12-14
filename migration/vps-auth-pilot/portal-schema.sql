BEGIN;
CREATE SCHEMA nextos_portal_pilot;
REVOKE ALL ON SCHEMA nextos_portal_pilot FROM PUBLIC;
CREATE TABLE nextos_portal_pilot.access_link (
  link_hash text PRIMARY KEY CHECK (link_hash ~ '^[0-9a-f]{64}$'),
  company_id text NOT NULL, client_id text NOT NULL, cycle_id text NOT NULL,
  pin_hash text NOT NULL CHECK (pin_hash ~ '^[A-Za-z0-9_-]{43}$'),
  pin_version uuid NOT NULL DEFAULT gen_random_uuid(),
  expires_at timestamptz NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  UNIQUE(link_hash, company_id, client_id, cycle_id)
);
CREATE TABLE nextos_portal_pilot.file_binding (
  link_hash text NOT NULL, company_id text NOT NULL, client_id text NOT NULL, cycle_id text NOT NULL,
  audience text NOT NULL CHECK (audience IN ('client','production')),
  object_id text NOT NULL CHECK (object_id ~ '^[A-Za-z0-9_-]{1,120}$'),
  approved boolean NOT NULL DEFAULT false,
  PRIMARY KEY(link_hash,audience),
  FOREIGN KEY(link_hash,company_id,client_id,cycle_id)
    REFERENCES nextos_portal_pilot.access_link(link_hash,company_id,client_id,cycle_id)
);
CREATE TABLE nextos_portal_pilot.login_identifier (
  identifier_hmac text NOT NULL CHECK (identifier_hmac ~ '^[0-9a-f]{64} (
  link_hash text PRIMARY KEY REFERENCES nextos_portal_pilot.access_link(link_hash),
  window_start timestamptz NOT NULL DEFAULT now(),
  attempted smallint NOT NULL DEFAULT 1 CHECK (attempted BETWEEN 1 AND 5)
);
CREATE FUNCTION nextos_portal_pilot.advance_pin_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.pin_hash IS DISTINCT FROM OLD.pin_hash OR NEW.enabled IS DISTINCT FROM OLD.enabled THEN
    NEW.pin_version := gen_random_uuid();
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER portal_pin_version BEFORE UPDATE ON nextos_portal_pilot.access_link
FOR EACH ROW EXECUTE FUNCTION nextos_portal_pilot.advance_pin_version();
COMMIT;
),
  reference_nonce uuid NOT NULL,
  link_hash text NOT NULL, company_id text NOT NULL, client_id text NOT NULL, cycle_id text NOT NULL,
  PRIMARY KEY(identifier_hmac,link_hash),
  FOREIGN KEY(link_hash,company_id,client_id,cycle_id)
    REFERENCES nextos_portal_pilot.access_link(link_hash,company_id,client_id,cycle_id)
);
CREATE TABLE nextos_portal_pilot.pin_attempt (
  link_hash text PRIMARY KEY REFERENCES nextos_portal_pilot.access_link(link_hash),
  window_start timestamptz NOT NULL DEFAULT now(),
  attempted smallint NOT NULL DEFAULT 1 CHECK (attempted BETWEEN 1 AND 5)
);
CREATE FUNCTION nextos_portal_pilot.advance_pin_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.pin_hash IS DISTINCT FROM OLD.pin_hash OR NEW.enabled IS DISTINCT FROM OLD.enabled THEN
    NEW.pin_version := gen_random_uuid();
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER portal_pin_version BEFORE UPDATE ON nextos_portal_pilot.access_link
FOR EACH ROW EXECUTE FUNCTION nextos_portal_pilot.advance_pin_version();
COMMIT;
