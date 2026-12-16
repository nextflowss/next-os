-- Grant only to a reviewed, independent LOGIN NOINHERIT with no stronger role memberships.
BEGIN;
DO $$
DECLARE r record;
BEGIN
 SELECT * INTO r FROM pg_roles WHERE rolname='nextos_app_sales';
 IF NOT FOUND OR NOT r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolcreaterole
  OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls
  OR EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid) THEN
  RAISE EXCEPTION 'Independent least-privilege sales login required';
 END IF;
END $$;
GRANT USAGE ON SCHEMA nextos_sales TO nextos_app_sales;
GRANT EXECUTE ON FUNCTION nextos_sales.native_email_occupied(text) TO nextos_app_sales;
GRANT SELECT ON nextos_sales.cutover_gate, nextos_sales.legacy_email_hold TO nextos_app_sales;
GRANT SELECT ON nextos_sales.checkout,nextos_sales.stripe_event TO nextos_app_sales;
GRANT INSERT(checkout_id,plan,admin_email,email_key,admin_name,company_name,price_id,activation_hash),
 UPDATE(stripe_session_id,stripe_customer_id,stripe_subscription_id,status,trial_end,paid_through,cancel_at_period_end,risk_hold,revision,updated_at)
 ON nextos_sales.checkout TO nextos_app_sales;
GRANT INSERT(event_id,checkout_id,event_type) ON nextos_sales.stripe_event TO nextos_app_sales;
COMMIT;
