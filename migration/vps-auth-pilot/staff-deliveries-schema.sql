BEGIN;
CREATE TABLE nextos_read_model.staff_delivery_item (
 company_id text NOT NULL,
 project_id text NOT NULL,
 delivery_id text NOT NULL CHECK (delivery_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200 AND title !~ '[[:cntrl:]]'),
 due_on date,
 status text NOT NULL CHECK (status IN ('briefing','roteiro','producao','revisao_interna','aguardando_aprovacao','aprovado','publicado','cancelado')),
 archived boolean NOT NULL,
 PRIMARY KEY (company_id,project_id,delivery_id),
 UNIQUE (company_id,delivery_id),
 FOREIGN KEY (company_id,project_id) REFERENCES nextos_read_model.project(company_id,project_id)
);
CREATE TABLE nextos_read_model.staff_delivery_grant (
 company_id text NOT NULL,
 project_id text NOT NULL,
 identity_id text NOT NULL,
 PRIMARY KEY (company_id,project_id,identity_id),
 FOREIGN KEY (company_id,project_id) REFERENCES nextos_read_model.project(company_id,project_id),
 FOREIGN KEY (company_id,identity_id) REFERENCES nextos_read_model.staff_project_grant(company_id,identity_id)
);
CREATE TABLE nextos_read_model.staff_delivery_item_grant (
 company_id text NOT NULL,
 project_id text NOT NULL,
 delivery_id text NOT NULL,
 identity_id text NOT NULL,
 PRIMARY KEY (company_id,project_id,delivery_id,identity_id),
 FOREIGN KEY (company_id,project_id,delivery_id) REFERENCES nextos_read_model.staff_delivery_item(company_id,project_id,delivery_id),
 FOREIGN KEY (company_id,project_id,identity_id) REFERENCES nextos_read_model.staff_delivery_grant(company_id,project_id,identity_id)
);
REVOKE ALL ON nextos_read_model.staff_delivery_item, nextos_read_model.staff_delivery_grant, nextos_read_model.staff_delivery_item_grant FROM PUBLIC;
COMMIT;
