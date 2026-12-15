-- Isolated candidate only; apply after the staff project schema. No live import.
BEGIN;
CREATE TABLE nextos_read_model.client_summary (
 company_id text NOT NULL CHECK(company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 client_id text NOT NULL CHECK(client_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 display_name text NOT NULL CHECK(char_length(btrim(display_name)) BETWEEN 1 AND 200),
 person_type text NOT NULL CHECK(person_type IN ('pf','pj')),
 status text NOT NULL CHECK(status IN ('lead','ativo','pausado','encerrado')),
 archived boolean NOT NULL,
 PRIMARY KEY(company_id,client_id)
);
-- Provision only after reconciling the original active profile, plan and
-- effective Clientes module. Never infer a grant from the native admin flag.
CREATE TABLE nextos_read_model.staff_client_grant (
 company_id text NOT NULL,
 identity_id text NOT NULL,
 PRIMARY KEY(company_id,identity_id),
 FOREIGN KEY(identity_id,company_id) REFERENCES nextos_auth.membership(identity_id,company_id)
);
REVOKE ALL ON nextos_read_model.client_summary,nextos_read_model.staff_client_grant FROM PUBLIC;
-- The separate clients runtime role receives SELECT only on these tables
-- and the minimal session/identity/membership columns required by the query.
COMMIT;
