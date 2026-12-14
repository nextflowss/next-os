BEGIN;
CREATE SCHEMA nextos_read_model;
REVOKE ALL ON SCHEMA nextos_read_model FROM PUBLIC;

-- Import only these allowed fields after matching the original empresa_id.
-- Never infer a company from record owner, name, or client.
CREATE TABLE nextos_read_model.project (
  company_id text NOT NULL CHECK (company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
  project_id text NOT NULL CHECK (project_id ~ '^[A-Za-z0-9_-]{1,120}$'),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  status text NOT NULL CHECK (status IN ('planejamento','agendado','em_andamento','aprovacao','concluido','cancelado')),
  archived boolean NOT NULL,
  PRIMARY KEY(company_id,project_id)
);
-- Enabled explicitly after reconciling legacy workspace/module permissions.
CREATE TABLE nextos_read_model.staff_project_grant (
  company_id text NOT NULL CHECK (company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
  identity_id text NOT NULL REFERENCES nextos_auth.identity(id),
  PRIMARY KEY(company_id,identity_id)
);
REVOKE ALL ON ALL TABLES IN SCHEMA nextos_read_model FROM PUBLIC;
COMMIT;
