-- Candidate-only, no actual company data. Existing owners import reviewed projections.
BEGIN;
CREATE TABLE nextos_native.operational_company_identity (
 company_id text PRIMARY KEY REFERENCES nextos_native.operational_company(company_id),
 source_id text UNIQUE CHECK(source_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 payload jsonb NOT NULL
  CHECK(jsonb_typeof(payload)='object' AND octet_length(payload::text)<=16384)
  CHECK((payload - ARRAY['razao_social','nome_fantasia','cpf_cnpj','logo_url','email',
   'telefone','endereco','numero','complemento','bairro','cidade','uf','cep'])='{}'::jsonb)
  CHECK(source_id IS NOT NULL OR payload='{}'::jsonb)
);
REVOKE ALL ON nextos_native.operational_company_identity FROM PUBLIC;
GRANT SELECT(company_id,source_id,payload) ON nextos_native.operational_company_identity TO nextos_app_operational;
COMMIT;
