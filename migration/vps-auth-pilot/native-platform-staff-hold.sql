-- Private operation-review evidence only. Do not put this on the live runtime's schema path.
BEGIN;
CREATE SCHEMA nextos_migration_review;
REVOKE ALL ON SCHEMA nextos_migration_review FROM PUBLIC;
CREATE TABLE nextos_migration_review.platform_staff_hold (
 company_id text NOT NULL CHECK (company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 identity_id text NOT NULL CHECK (identity_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 profile_id text NOT NULL CHECK (profile_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 source_profile_role text NOT NULL CHECK (source_profile_role='admin'),
 source_native_role text NOT NULL CHECK (source_native_role IN ('user','admin')),
 platform_authority text NOT NULL CHECK (platform_authority IN ('platform_company_admin','platform_principal')),
 modules jsonb NOT NULL CHECK (jsonb_typeof(modules)='array'),
 categories jsonb NOT NULL CHECK (jsonb_typeof(categories)='array'),
 review_ref text NOT NULL CHECK (review_ref ~ '^[A-Za-z0-9_-]{1,120}$'),
 held_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,identity_id),
 UNIQUE(company_id,profile_id),
 CHECK ((source_native_role='admin') = (platform_authority='platform_principal'))
);
CREATE UNIQUE INDEX only_one_platform_principal_per_company
 ON nextos_migration_review.platform_staff_hold(company_id)
 WHERE platform_authority='platform_principal';
REVOKE ALL ON TABLE nextos_migration_review.platform_staff_hold FROM PUBLIC;
COMMIT;
