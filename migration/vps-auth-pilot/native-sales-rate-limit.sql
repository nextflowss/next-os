-- Apply after native-sales-schema.sql, as a reviewed schema owner (not the runtime role).
BEGIN;
CREATE TABLE nextos_sales.checkout_rate_bucket (
 kind text NOT NULL CHECK (kind IN ('start','status')),
 bucket text NOT NULL CHECK (bucket ~ '^[a-f0-9]{64}$'),
 window_id bigint NOT NULL,
 used integer NOT NULL CHECK (used BETWEEN 1 AND 60),
 PRIMARY KEY (kind,bucket,window_id)
);
CREATE INDEX ON nextos_sales.checkout_rate_bucket (window_id);
REVOKE ALL ON nextos_sales.checkout_rate_bucket FROM PUBLIC, nextos_app_sales;
CREATE FUNCTION nextos_sales.take_checkout_bucket(p_kind text,p_bucket text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,nextos_sales AS $$
DECLARE
 now_window bigint := floor(extract(epoch FROM clock_timestamp())/60);
 cap integer;
BEGIN
 cap := CASE p_kind WHEN 'start' THEN 12 WHEN 'status' THEN 60 ELSE 0 END;
 IF cap=0 OR p_bucket IS NULL OR p_bucket !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
 INSERT INTO nextos_sales.checkout_rate_bucket AS b(kind,bucket,window_id,used)
 VALUES(p_kind,p_bucket,now_window,1)
 ON CONFLICT(kind,bucket,window_id) DO UPDATE SET used=b.used+1 WHERE b.used<cap;
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION nextos_sales.take_checkout_bucket(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nextos_sales.take_checkout_bucket(text,text) TO nextos_app_sales;
COMMIT;
