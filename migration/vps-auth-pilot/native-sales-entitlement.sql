-- STAGING ONLY. Apply after nextos_sales.checkout and the native staff/operational
-- schemas. Trusted Google claim ingress and all tenant access guards are preconditions
-- to enabling this gate. No role, entitlement, customer or workspace is seeded.
BEGIN;

CREATE TABLE nextos_sales.workspace_activation_gate (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  authorization_ready boolean NOT NULL DEFAULT false
);
INSERT INTO nextos_sales.workspace_activation_gate DEFAULT VALUES;
CREATE TABLE nextos_sales.workspace_entitlement (
  checkout_id text PRIMARY KEY REFERENCES nextos_sales.checkout(checkout_id),
  company_id text NOT NULL UNIQUE REFERENCES nextos_native.operational_company(company_id),
  identity_id text NOT NULL UNIQUE,
  seat_limit integer NOT NULL CHECK (seat_limit IN (3,10,20,40)),
  reserved_staff integer NOT NULL CHECK (reserved_staff BETWEEN 0 AND seat_limit),
  granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (identity_id,company_id) REFERENCES nextos_auth.membership(identity_id,company_id)
);
REVOKE ALL ON nextos_sales.workspace_activation_gate,nextos_sales.workspace_entitlement FROM PUBLIC;

-- Only checkout-managed workspaces have an entitlement row. An enabled staff
-- membership reserves a seat even before Google first access; a portal session
-- is a different table and must not count. UPDATE of the durable entitlement
-- row serializes concurrent admissions without counting a stale snapshot.
CREATE FUNCTION nextos_sales.enforce_staff_capacity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE previous_company text; next_company text;
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.enabled THEN previous_company:=OLD.company_id; END IF;
  IF TG_OP <> 'DELETE' AND NEW.enabled THEN next_company:=NEW.company_id; END IF;
  IF previous_company IS NOT DISTINCT FROM next_company THEN RETURN NULL; END IF;

  -- Releasing first is safe: if the other workspace is full, the exception
  -- aborts the entire membership change including this release.
  IF previous_company IS NOT NULL THEN
    UPDATE nextos_sales.workspace_entitlement SET reserved_staff=reserved_staff-1
     WHERE company_id=previous_company AND reserved_staff>0;
    IF NOT FOUND AND EXISTS (SELECT 1 FROM nextos_sales.workspace_entitlement WHERE company_id=previous_company)
    THEN RAISE EXCEPTION 'Managed staff seat count is inconsistent' USING ERRCODE='23514'; END IF;
  END IF;
  IF next_company IS NOT NULL THEN
    UPDATE nextos_sales.workspace_entitlement SET reserved_staff=reserved_staff+1
     WHERE company_id=next_company AND reserved_staff<seat_limit;
    IF NOT FOUND AND EXISTS (SELECT 1 FROM nextos_sales.workspace_entitlement WHERE company_id=next_company)
    THEN RAISE EXCEPTION 'Managed staff seat limit reached' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END
$f$;
REVOKE ALL ON FUNCTION nextos_sales.enforce_staff_capacity() FROM PUBLIC;
CREATE TRIGGER nextos_sales_staff_capacity
AFTER INSERT OR UPDATE OF enabled,company_id OR DELETE ON nextos_auth.membership
FOR EACH ROW EXECUTE FUNCTION nextos_sales.enforce_staff_capacity();


-- Only for internal consumers. Never use this function to infer ownership.
-- Unknown legacy workspaces must follow their existing authorization, not this gate.
CREATE FUNCTION nextos_sales.workspace_provisioned(p_checkout_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT EXISTS (
   SELECT 1 FROM nextos_sales.workspace_entitlement e
   JOIN nextos_sales.checkout b USING (checkout_id)
   JOIN nextos_auth.identity i ON i.id=e.identity_id AND i.enabled
   JOIN nextos_auth.membership m ON m.company_id=e.company_id AND m.identity_id=e.identity_id AND m.enabled AND m.role='admin'
   JOIN nextos_auth.federated_identity f ON f.identity_id=i.id AND f.provider='google' AND f.issuer='https://accounts.google.com' AND f.enabled
   JOIN nextos_native.operational_company c ON c.company_id=e.company_id AND c.read_ready
   JOIN nextos_native.operational_profile p ON p.company_id=e.company_id AND p.identity_id=i.id
   WHERE e.checkout_id=p_checkout_id AND i.email=b.admin_email
     AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb AND c.payload->'is_plataforma'='false'::jsonb
     AND c.payload->>'plano'=b.plan AND p.payload->>'papel'='admin' AND p.payload->>'status'='ativo'
     AND p.payload->'arquivado'='false'::jsonb AND p.payload->>'email_normalizado'=b.admin_email
     AND b.stripe_customer_id IS NOT NULL AND b.stripe_subscription_id IS NOT NULL
     AND b.stripe_session_id IS NOT NULL AND b.risk_hold IS FALSE
     AND ((b.status='trialing' AND b.trial_end>statement_timestamp()) OR
          (b.status='active' AND b.paid_through>statement_timestamp()))
     AND EXISTS (SELECT 1 FROM nextos_sales.cutover_gate WHERE singleton AND legacy_reconciled)
     AND EXISTS (SELECT 1 FROM nextos_sales.workspace_activation_gate WHERE singleton AND authorization_ready)
 );
$f$;
REVOKE ALL ON FUNCTION nextos_sales.workspace_provisioned(text) FROM PUBLIC;

-- Call only after the status endpoint has checked the possession token. Does
-- not claim a checkout, grant access, or confirm any customer's identity.
CREATE FUNCTION nextos_sales.workspace_activation_available(p_checkout_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT current_database() ~ '^nextos_migration_[a-z0-9_]{3,60}$' AND EXISTS (
   SELECT 1 FROM nextos_sales.checkout b WHERE b.checkout_id=p_checkout_id
   AND b.stripe_session_id IS NOT NULL AND b.stripe_subscription_id IS NOT NULL AND b.stripe_customer_id IS NOT NULL
   AND b.risk_hold IS FALSE
   AND ((b.status='trialing' AND b.trial_end>statement_timestamp()) OR
        (b.status='active' AND b.paid_through>statement_timestamp()))
   AND NOT EXISTS (SELECT 1 FROM nextos_sales.workspace_entitlement e WHERE e.checkout_id=b.checkout_id)
   AND NOT EXISTS (SELECT 1 FROM nextos_auth.identity i WHERE i.email=b.admin_email)
   AND EXISTS (SELECT 1 FROM nextos_sales.cutover_gate WHERE singleton AND legacy_reconciled)
   AND EXISTS (SELECT 1 FROM nextos_sales.workspace_activation_gate WHERE singleton AND authorization_ready)
 );
$f$;
REVOKE ALL ON FUNCTION nextos_sales.workspace_activation_available(text) FROM PUBLIC;


-- A backend adjunct to (never replacement for) membership and policy checks.
-- Returns NULL for a company not bound to a native checkout. Reads the clock
-- on every call, so losing a trial/paid period does not depend on a webhook.
-- The app must check this in every scoped staff, portal and worker path BEFORE
-- enabling workspace_activation_gate. Do not interpret nonmanaged as allow
-- without that path's ordinary authorization and legacy reconciliation.
CREATE FUNCTION nextos_sales.workspace_billing_allows_access(p_company_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT b.risk_hold IS FALSE
   AND coalesce((b.status='trialing' AND b.trial_end>statement_timestamp())
       OR (b.status='active' AND b.paid_through>statement_timestamp()),false)
   AND EXISTS (SELECT 1 FROM nextos_sales.cutover_gate WHERE singleton AND legacy_reconciled)
   AND EXISTS (SELECT 1 FROM nextos_sales.workspace_activation_gate WHERE singleton AND authorization_ready)
 FROM nextos_sales.workspace_entitlement e
 JOIN nextos_sales.checkout b USING(checkout_id)
 WHERE e.company_id=p_company_id;
$f$;
REVOKE ALL ON FUNCTION nextos_sales.workspace_billing_allows_access(text) FROM PUBLIC;

-- Security definer, like staff invitation redemption. Grant EXECUTE only to
-- dedicated trusted server-side Google enrollment role. It must verify issuer,
-- subject/signature, nonce, token time, audience, email_verified and browser-
-- bound one-use state containing the checkout proof before calling this.
CREATE FUNCTION nextos_sales.redeem_workspace_checkout(
  p_session_id text, p_activation_hash text, p_issuer text, p_subject text, p_verified_email text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE
  sold nextos_sales.checkout%ROWTYPE;
  link nextos_sales.workspace_entitlement%ROWTYPE;
  workspace_id text;
  identity_id_new text;
  profile_id_new text;
  user_limit integer;
  modules jsonb;
  phase_time timestamptz;
BEGIN
  IF current_database() !~ '^nextos_migration_[a-z0-9_]{3,60}$'
    OR p_session_id IS NULL OR length(p_session_id)>208 OR p_session_id !~ '^cs_(test|live)_[A-Za-z0-9]+$'
    OR p_activation_hash IS NULL OR p_activation_hash !~ '^[a-f0-9]{64}$'
    OR p_issuer IS DISTINCT FROM 'https://accounts.google.com'
    OR p_subject IS NULL OR p_subject !~ '^[A-Za-z0-9_-]{1,255}$'
    OR p_verified_email IS NULL OR length(p_verified_email)>254 OR p_verified_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  THEN RETURN false; END IF;

  -- Serialize two callbacks and Stripe reconciliation for the exact checkout.
  SELECT * INTO sold FROM nextos_sales.checkout WHERE stripe_session_id=p_session_id FOR UPDATE;
  IF NOT FOUND OR sold.activation_hash IS DISTINCT FROM p_activation_hash
    OR sold.admin_email IS DISTINCT FROM lower(p_verified_email)
    OR sold.risk_hold IS DISTINCT FROM false
    OR sold.stripe_subscription_id IS NULL OR sold.stripe_customer_id IS NULL
    OR NOT coalesce((sold.status='trialing' AND sold.trial_end>clock_timestamp()) OR
                    (sold.status='active' AND sold.paid_through>clock_timestamp()),false)
  THEN RETURN false; END IF;

  PERFORM 1 FROM nextos_sales.cutover_gate WHERE singleton AND legacy_reconciled FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM nextos_sales.workspace_activation_gate WHERE singleton AND authorization_ready FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;

  SELECT * INTO link FROM nextos_sales.workspace_entitlement WHERE checkout_id=sold.checkout_id;
  IF FOUND THEN
    RETURN nextos_sales.workspace_provisioned(sold.checkout_id) AND EXISTS (
      SELECT 1 FROM nextos_auth.federated_identity
      WHERE provider='google' AND issuer=p_issuer AND subject=p_subject AND identity_id=link.identity_id AND enabled
    );
  END IF;
  IF EXISTS(SELECT 1 FROM nextos_auth.identity WHERE email=sold.admin_email)
    OR EXISTS(SELECT 1 FROM nextos_auth.federated_identity WHERE provider='google' AND issuer=p_issuer AND subject=p_subject)
  THEN RETURN false; END IF;

  -- No platform flag or browser-supplied tiers. Legacy plan caps remain
  -- separate; these approved limits apply only to checkout-managed accounts.
  user_limit:=CASE sold.plan WHEN 'start' THEN 3 WHEN 'business' THEN 10 WHEN 'pro' THEN 20 WHEN 'pro_max' THEN 40 ELSE NULL END;
  IF user_limit IS NULL THEN RETURN false; END IF;
  modules:='["hoje","visao_geral","projetos","ciclos","tarefas","pecas","roteiros_ia","clientes","propostas_ia","contratos","financeiro","catalogo","documentacao","configuracoes","usuarios"]'::jsonb;
  IF sold.plan<>'start' THEN modules:=modules||'["financeiro_caixa","central_ia_producao","central_ia_comercial"]'::jsonb; END IF;
  phase_time:=clock_timestamp();
  workspace_id:='ws_'||replace(gen_random_uuid()::text,'-','');
  identity_id_new:='uid_'||replace(gen_random_uuid()::text,'-','');
  profile_id_new:='profile_'||replace(gen_random_uuid()::text,'-','');
  BEGIN
    INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
    VALUES(workspace_id,jsonb_build_object('id',workspace_id,'nome',sold.company_name,'nome_fantasia',sold.company_name,
      'slug','nextos-'||sold.checkout_id,'status','ativa','arquivado',false,'is_plataforma',false,
      'plano',sold.plan,'limite_usuarios',user_limit,'email',sold.admin_email,'criado_em',phase_time,
      'onboarding_status','pendente','onboarding_iniciado_em',phase_time),true);
    INSERT INTO nextos_auth.identity(id,email,enabled) VALUES(identity_id_new,sold.admin_email,true);
    INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled) VALUES(identity_id_new,workspace_id,'admin',true);
    INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload)
    VALUES(workspace_id,identity_id_new,profile_id_new,jsonb_build_object('id',profile_id_new,'empresa_id',workspace_id,
      'user_id',identity_id_new,'nome',sold.admin_name,'email_normalizado',sold.admin_email,'papel','admin','status','ativo',
      'arquivado',false,'modulos_habilitados',modules,'categorias_responsabilidade','[]'::jsonb,'criado_em',phase_time,'ativado_em',phase_time));
    INSERT INTO nextos_auth.federated_identity(provider,issuer,subject,identity_id,enabled)
    VALUES('google',p_issuer,p_subject,identity_id_new,true);
    -- This workspace and its one enabled owner were just created in the same
    -- transaction, before the entitlement existed for the membership trigger.
    INSERT INTO nextos_sales.workspace_entitlement(checkout_id,company_id,identity_id,seat_limit,reserved_staff)
    VALUES(sold.checkout_id,workspace_id,identity_id_new,user_limit,1);
  EXCEPTION WHEN unique_violation THEN
    -- Race with existing enrollment or another checkout. PL/pgSQL subtransaction
    -- rolls back company/profile/member/link, with no auto-link or grant.
    RETURN false;
  END;
  RETURN true;
END;
$f$;
REVOKE ALL ON FUNCTION nextos_sales.redeem_workspace_checkout(text,text,text,text,text) FROM PUBLIC;
COMMIT;
