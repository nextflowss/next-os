"""Disposable browser test using isolated loopback PostgreSQL 16."""
import ctypes as c
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
BASE = HERE.parent.parent
# Reuse the established temp-cluster fixture, without its separate lock test.
setup = (BASE / 'native-cycle-lock-capability-pg16.py').read_text()
setup = setup[:setup.index('        other=connect')]
setup = setup.replace('Path(__file__).resolve().parent', 'BASE')
release = __import__('os').environ.get('NEXTOS_QA_RELEASE') == '1'
multi_scope = __import__('os').environ.get('NEXTOS_QA_CYCLE_LIST') == '1'
assert release or not multi_scope
if release:
    setup = setup.replace(',"native-cycle-reconciliation-schema"', '')
    setup = setup.replace("INSERT INTO nextos_native.cycle_reconciliation_gate(company_id,cycle_id)\n VALUES ('A','cy'),('B','cy');", '')
    setup = setup.replace('"native-cycle-lock-capability.sql"', '"native-cycle-release-schema.sql"')
    setup = setup.replace('        admin.query(migration)', """        admin.query(migration)
        admin.query("INSERT INTO nextos_native.cycle_reconciliation_gate(company_id,cycle_id,actor_id,profile_id) VALUES ('A','cy','ida','pfa'),('B','cy','ida','pfa')")""")

run_code = r"""
        admin.query((base / 'native-cycle-progress-preview-schema.sql').read_text())
        admin.query("INSERT INTO nextos_native.cycle_progress_preview_gate VALUES ('A',true)")
        admin.query("GRANT SELECT ON nextos_native.cycle_progress_preview_gate,nextos_native.operational_company TO nextos_app_operational")
        admin.query("UPDATE nextos_native.cycle_reconciliation_gate SET enabled=true WHERE company_id='A'")
        admin.query("UPDATE nextos_native.client SET payload=payload-'arquivado' WHERE company_id='A'")
        admin.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES ('A','Contrato','cot','{\"id\":\"cot\",\"empresa_id\":\"A\",\"cliente_id\":\"ca\",\"arquivado\":false,\"status_contrato\":\"ativo\",\"data_inicio\":\"2026-12-01\",\"data_fim\":\"2027-01-02\"}')")
        admin.query("UPDATE nextos_native.operational_record SET payload=payload||'{\"contrato_id\":\"cot\",\"periodo_inicio\":\"2026-12-05\",\"periodo_fim\":\"2027-01-02\"}' WHERE company_id='A' AND resource='CicloMensal'")

        admin.query("UPDATE nextos_native.operational_record SET payload=payload||'{\"arquivado\":false,\"percentual_do_ciclo\":21,\"status_do_ciclo\":\"planejamento\",\"status_override_ativo\":true}' WHERE resource='CicloMensal'")
        admin.query("UPDATE nextos_native.operational_record SET payload=payload||'{\"arquivado\":false,\"status\":\"concluida\",\"tipo\":\"planejamento\"}' WHERE record_id='ta'")
        admin.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES('A','Tarefa','tb','{\"id\":\"tb\",\"empresa_id\":\"A\",\"ciclo_mensal_id\":\"cy\",\"arquivado\":false,\"status\":\"pendente\",\"tipo\":\"planejamento\"}')")
        admin.query("INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES('idp','qa-p@example.invalid','scrypt.v1.'||repeat('0',32)||'.'||repeat('1',64),true)")
        admin.query("INSERT INTO nextos_auth.membership VALUES('idp','A','operations',true)")
        production=hashlib.sha256(b'p'*43).hexdigest()
        admin.query("INSERT INTO nextos_auth.session SELECT '"+production+"',id,credential_version,clock_timestamp()+interval '20 minutes' FROM nextos_auth.identity WHERE id='idp'")
        admin.query("INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload) VALUES('A','idp','pfp','{\"id\":\"pfp\",\"empresa_id\":\"A\",\"user_id\":\"idp\",\"status\":\"ativo\",\"arquivado\":false,\"papel\":\"producao\",\"email_normalizado\":\"qa-p@example.invalid\"}')")
        if multi_scope:
            for cycle in ('cy2','cy3'):
                admin.query(f'''INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload)
                    SELECT company_id,resource,'{cycle}',payload||jsonb_build_object('id','{cycle}')
                    FROM nextos_native.operational_record WHERE company_id='A' AND resource='CicloMensal' AND record_id='cy' ''')
                admin.query(f'''INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload)
                    SELECT company_id,resource,record_id||'-{cycle}',
                    payload||jsonb_build_object('id',record_id||'-{cycle}','ciclo_mensal_id','{cycle}')
                    FROM nextos_native.operational_record WHERE company_id='A' AND resource='Tarefa' AND record_id IN ('ta','tb')''')
            admin.query('''INSERT INTO nextos_native.cycle_reconciliation_gate(company_id,cycle_id,actor_id,profile_id,enabled)
               VALUES ('A','cy2','ida','pfa',false),('A','cy3','ida','pfa',true)''')
        def q(db, sql, args):
            arrays = (c.c_char_p * len(args))(*[str(v).encode() if v is not None else None for v in args])
            ptr = lib.PQexecParams(db.conn, sql.encode(),len(args),None,arrays,None,None,0)
            if not ptr: raise RuntimeError('No fixture result')
            try:
                if lib.PQresultStatus(ptr) not in (1,2):
                    raise DatabaseFailure((lib.PQresultErrorField(ptr,ord('C')) or b'').decode(),
                        (lib.PQresultErrorField(ptr,ord('M')) or b'').decode())
                rows=[]
                for r in range(lib.PQntuples(ptr)):
                    out={}
                    for j in range(lib.PQnfields(ptr)):
                        col=lib.PQfname(ptr,j).decode()
                        raw=lib.PQgetvalue(ptr,r,j).decode()
                        kind=lib.PQftype(ptr,j)
                        out[col]=None if lib.PQgetisnull(ptr,r,j) else (
                            json.loads(raw) if kind in (114,3802,20,21,23) else raw=='t' if kind==16 else raw)
                    rows.append(out)
                return dict(rows=rows,rowCount=len(rows))
            finally:
                lib.PQclear(ptr)
        for name,result,args in (
            ('PQexecParams',c.c_void_p,[c.c_void_p,c.c_char_p,c.c_int,c.c_void_p,c.POINTER(c.c_char_p),c.c_void_p,c.c_void_p,c.c_int]),
            ('PQfname',c.c_char_p,[c.c_void_p,c.c_int]),
            ('PQftype',c.c_uint,[c.c_void_p,c.c_int]),
            ('PQgetisnull',c.c_int,[c.c_void_p,c.c_int,c.c_int]),
        ):
            f=getattr(lib,name);f.restype=result;f.argtypes=args
        # Real TLS only on the harness's loopback. The browser trusts this ephemeral key only.
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
          '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1',
          '-keyout',str(folder/'key.pem'),'-out',str(folder/'cert.pem')],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        with subprocess.Popen(['node',str(HERE/'browser.mjs'),str(folder),*sys.argv[2:]],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as browser:
            try:
                for line in browser.stdout:
                    msg=json.loads(line)
                    if 'pass' in msg:
                        print(msg['pass'],flush=True)
                        continue
                    sql,args=msg['sql'],msg['args']
                    try:
                        if msg.get('inspect') == 'disable-nominal-gate':
                            assert sql == 'QA OPERATOR DISABLE' and args == []
                            sql = "UPDATE nextos_native.cycle_reconciliation_gate SET enabled=false WHERE company_id='A' AND cycle_id='cy' AND enabled RETURNING enabled"
                        elif msg.get('inspect') == 'enable-second-nominal-fixture-gate':
                            assert multi_scope and sql == 'QA OPERATOR ENABLE SECOND' and args == []
                            sql = "UPDATE nextos_native.cycle_reconciliation_gate SET enabled=true WHERE company_id='A' AND cycle_id='cy2' AND NOT enabled RETURNING enabled"
                        elif msg.get('inspect'):
                            assert sql.startswith('SELECT ') and ';' not in sql
                        response=q(admin if msg.get('inspect') else runtime,sql,args)
                    except DatabaseFailure as error:
                        response={'error':error.args[0],'message':error.args[1]}
                    browser.stdin.write(json.dumps(response)+'\n'); browser.stdin.flush()
                if browser.wait(timeout=10): raise RuntimeError('Chromium QA did not pass')
            finally:
                if browser.poll() is None: browser.terminate()
    finally:
        for connection in reversed(connections): connection.close()
        if (data/'postmaster.pid').exists():
            subprocess.run(service+['-m','fast','-w','stop'],check=True,stdout=subprocess.DEVNULL,timeout=20)
"""
exec(compile(setup + run_code, str(__file__), 'exec'))
