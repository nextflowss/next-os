-- Additive checkout state. Review/staging only; never apply to the live DB implicitly.
BEGIN;
CREATE SCHEMA nextos_sales;
REVOKE ALL ON SCHEMA nextos_sales FROM PUBLIC;

-- Only the migration owner may change this while both checkout writers are stopped.
CREATE TABLE nextos_sales.cutover_gate (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 legacy_reconciled boolean NOT NULL DEFAULT false
);
INSERT INTO nextos_sales.cutover_gate DEFAULT VALUES;

-- Legacy occupants are keyed by HMAC, never plain email or a reversible token.
CREATE TABLE nextos_sales.legacy_email_hold (
 email_key text PRIMARY KEY CHECK (email_key ~ '^[a-f0-9]{64}$')
);

CREATE TABLE nextos_sales.checkout (
 checkout_id text PRIMARY KEY CHECK (checkout_id ~ '^[a-f0-9]{32}$'),
 plan text NOT NULL CHECK (plan IN ('start','business','pro','pro_max')),
 admin_email text NOT NULL CHECK (length(admin_email) BETWEEN 3 AND 254 AND admin_email=lower(admin_email)),
 email_key text NOT NULL CHECK (email_key ~ '^[a-f0-9]{64}$'),
 admin_name text NOT NULL CHECK (length(admin_name) BETWEEN 2 AND 160),
 company_name text NOT NULL CHECK (length(company_name) BETWEEN 2 AND 180),
 price_id text NOT NULL CHECK (price_id ~ '^price_[A-Za-z0-9]{1,100}$'),
 activation_hash text NOT NULL CHECK (activation_hash ~ '^[a-f0-9]{64}$'),
 stripe_session_id text UNIQUE CHECK (stripe_session_id ~ '^cs_(test|live)_[A-Za-z0-9]{1,150}$'),
 stripe_customer_id text CHECK (stripe_customer_id ~ '^cus_[A-Za-z0-9]{1,100}$'),
 stripe_subscription_id text UNIQUE CHECK (stripe_subscription_id ~ '^sub_[A-Za-z0-9]{1,100}$'),
 status text NOT NULL DEFAULT 'checkout_criado' CHECK (
  status IN ('checkout_criado','trialing','active','past_due','unpaid','paused','canceled','incomplete','incomplete_expired','expired')
 ),
 trial_end timestamptz,
 paid_through timestamptz,
 cancel_at_period_end boolean NOT NULL DEFAULT false,
 risk_hold boolean NOT NULL DEFAULT false,
 revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((stripe_customer_id IS NULL) = (stripe_subscription_id IS NULL)),
 CHECK (status IN ('checkout_criado','expired') OR (stripe_session_id IS NOT NULL AND stripe_subscription_id IS NOT NULL)),
 CHECK (status <> 'trialing' OR trial_end IS NOT NULL)
);
CREATE UNIQUE INDEX checkout_one_collectible_per_email ON nextos_sales.checkout(email_key)
 WHERE status NOT IN ('canceled','incomplete_expired','expired') OR risk_hold;
CREATE TABLE nextos_sales.stripe_event (
 event_id text PRIMARY KEY CHECK (event_id ~ '^evt_[A-Za-z0-9]{1,150}$'),
 checkout_id text NOT NULL REFERENCES nextos_sales.checkout(checkout_id),
 event_type text NOT NULL CHECK (event_type ~ '^[a-z][a-z0-9_.]{1,100}$'),
 received_at timestamptz NOT NULL DEFAULT now()
);
-- Private activation-review projection only. Payment evidence is not an account grant.
CREATE VIEW nextos_sales.activation_review AS
 SELECT checkout_id, plan, admin_email, admin_name, company_name, stripe_subscription_id, stripe_customer_id,
        status, trial_end, paid_through, revision
 FROM nextos_sales.checkout
 WHERE NOT risk_hold AND ((status='active' AND paid_through>now()) OR (status='trialing' AND trial_end>now()));
-- Boolean duplicate guard. No raw native identities are granted to the checkout role.
CREATE FUNCTION nextos_sales.native_email_occupied(p_email text) RETURNS boolean
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = pg_catalog AS $native_checkout_email$
 SELECT EXISTS(SELECT FROM nextos_auth.identity i WHERE i.email=p_email)
$native_checkout_email$;
REVOKE ALL ON FUNCTION nextos_sales.native_email_occupied(text) FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA nextos_sales FROM PUBLIC;
COMMIT;
