"""Reconcile the 6 client scripts privately. No grants, approvals, links or user changes."""
import sys, json, hashlib, pathlib, subprocess, re

def require(ok, code):
    if not ok:
        raise ValueError(code)

def load_inventory(root):
    require(root.is_absolute() and not root.is_symlink(), 'root')
    def read(name):
        path=root/name
        require(not path.is_symlink() and path.is_file(), 'manifest')
        return json.loads(path.read_bytes())
    source=read('provenance.private.json')
    verified=read('intake.verified.json')
    def sig(a):
        return (a['fileId'],a['role'],a['contentLength'],a['sha256'])
    require(len(source)==11 and sorted(map(sig,source))==sorted(map(sig,verified)), 'inventory')
    require(len({a['fileId'] for a in source})==len({a['sha256'] for a in source})==11, 'duplicate')
    seen=set()
    for role,n in [('cliente',6),('producao',5)]:
        folder=root/role
        files=list(folder.glob('*.pdf'))
        require(not folder.is_symlink() and len(files)==n,'folder')
        for path in files:
            require(not path.is_symlink() and path.is_file() and 5<=path.stat().st_size<=12582912,'file')
            pdf=path.read_bytes()
            require(pdf.startswith(b'%PDF-'),'signature')
            seen.add((role,len(pdf),hashlib.sha256(pdf).hexdigest()))
    require(seen=={sig(a)[1:] for a in source},'digest')
    data=[]
    for a in source:
        require(len(a['refs'])==1,'ambiguous')
        r=a['refs'][0]
        require(r['role']==a['role'],'audience')
        fields=[r['company'],r['record'],r['client'],r['cycle'],*sig(a)]
        require(all(re.fullmatch('[A-Za-z0-9_-]{1,180}',str(x)) for x in fields),'field')
        data.append('\t'.join(map(str,fields)))
    return '\n'.join(data)

SQL=r"""
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='8s';
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TEMP TABLE source_pdf(co text, gen text, cl text, cycle text, file_id text UNIQUE, audience text, n integer, digest text UNIQUE,PRIMARY KEY(co,gen,audience)) ON COMMIT DROP;
COPY source_pdf FROM STDIN;
@DATA@
\.
CREATE TEMP TABLE checked ON COMMIT DROP AS
SELECT s.*,g.revision AS rev,g.payload->>'aprovacao_cliente_status' AS source_status
FROM source_pdf s
JOIN nextos_native.operational_record g ON (g.company_id,g.resource,g.record_id)=(s.co,'RoteiroGeracao',s.gen)
JOIN nextos_native.operational_record c ON (c.company_id,c.resource,c.record_id)=(s.co,'CicloMensal',s.cycle)
WHERE c.payload->>'cliente_id'=s.cl AND g.payload->>'empresa_id'=s.co AND g.payload->>'cliente_id'=s.cl
AND g.payload->>'ciclo_mensal_id'=s.cycle AND g.payload->>'id'=s.gen
AND g.payload->('drive_'||s.audience||'_pdf_file_id')=to_jsonb(s.file_id)
AND NOT EXISTS(SELECT FROM nextos_native.operational_record other WHERE other.resource='RoteiroGeracao'
 AND other.payload->> ('drive_'||CASE s.audience WHEN 'cliente' THEN 'producao' ELSE 'cliente' END||'_pdf_file_id')=s.file_id)
FOR SHARE OF g,c;
DO $guard$
BEGIN
 IF (SELECT count(*) FROM checked)<>11 OR (SELECT count(*) FROM checked WHERE audience='cliente')<>6
 THEN RAISE EXCEPTION 'scope_mismatch'; END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS nextos_portal_pilot.private_script_intake(
 company_id text NOT NULL,generation_id text NOT NULL,client_id text NOT NULL,cycle_id text NOT NULL,
 record_revision bigint NOT NULL, pdf_sha256 text NOT NULL UNIQUE CHECK(pdf_sha256 ~ '^[a-f0-9]{64}$'),
 byte_length integer NOT NULL CHECK(byte_length BETWEEN 5 AND 12582912),
 PRIMARY KEY(company_id,generation_id));
REVOKE ALL ON nextos_portal_pilot.private_script_intake FROM PUBLIC;
DO $guard$
BEGIN
 IF EXISTS (SELECT FROM pg_class t CROSS JOIN LATERAL aclexplode(t.relacl) a
 WHERE t.oid='nextos_portal_pilot.private_script_intake'::regclass AND a.grantee<>t.relowner)
 THEN RAISE EXCEPTION 'unexpected_grants'; END IF;
END $guard$;
INSERT INTO nextos_portal_pilot.private_script_intake
SELECT co,gen,cl,cycle,rev,digest,n FROM checked WHERE audience='cliente'
ON CONFLICT DO NOTHING;
DO $guard$
BEGIN
 IF (SELECT count(*) FROM nextos_portal_pilot.private_script_intake)<>6 OR EXISTS(
 SELECT co,gen,cl,cycle,rev,digest,n FROM checked WHERE audience='cliente'
 EXCEPT SELECT * FROM nextos_portal_pilot.private_script_intake)
 THEN RAISE EXCEPTION 'intake_conflict'; END IF;
END $guard$;
SELECT 'checked',count(*),count(*) FILTER(WHERE audience='cliente'),count(*) FILTER(WHERE audience='producao') FROM checked;
SELECT 'private_only',count(*) FROM nextos_portal_pilot.private_script_intake;
"""
if __name__=='__main__':
    require(len(sys.argv)==3 and sys.argv[2] in ('check','apply'),'args')
    data=load_inventory(pathlib.Path(sys.argv[1]))
    sql=SQL.replace('@DATA@',data)+('COMMIT;' if sys.argv[2]=='apply' else 'ROLLBACK;')
    result=subprocess.run(['docker','exec','-i','-u','postgres','nextos-private-db','psql','-X','-Atq','-h','/run/nextos/postgres','-d','nextos_migration_p0_20261216','-v','ON_ERROR_STOP=1'],input=sql,text=True,capture_output=True)
    if result.returncode:
        print(next((x for x in ['scope_mismatch','unexpected_grants','intake_conflict','permission denied','syntax error','does not exist','not allowed','lock timeout','invalid input syntax'] if x in result.stderr),'stage_failed'))
        sys.exit(1)
    print(result.stdout.strip(),sys.argv[2])
