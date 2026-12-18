"""Test the exact QA lock migration on two real PG16 connections over isolated loopback."""
import ctypes as c
import hashlib
import os
import secrets
import socket
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

base = Path(__file__).resolve().parent
bin_dir = Path(sys.argv[1]).resolve(strict=True)
lib = c.CDLL("libpq.so.5")
for name, result, args in (
    ("PQconnectdb", c.c_void_p, [c.c_char_p]), ("PQstatus", c.c_int, [c.c_void_p]),
    ("PQfinish", None, [c.c_void_p]), ("PQexec", c.c_void_p, [c.c_void_p,c.c_char_p]),
    ("PQresultStatus", c.c_int, [c.c_void_p]), ("PQresultErrorField", c.c_char_p, [c.c_void_p,c.c_int]),
    ("PQntuples", c.c_int, [c.c_void_p]), ("PQnfields", c.c_int, [c.c_void_p]),
    ("PQgetvalue", c.c_char_p, [c.c_void_p,c.c_int,c.c_int]), ("PQclear", None, [c.c_void_p]),
):
    f=getattr(lib,name);f.restype=result;f.argtypes=args

dbname="nextos_migration_cycle_qa_disposable"
allowed_user={"fixture_owner", "nextos_app_operational", "fixture_unrelated"}
class DatabaseFailure(RuntimeError): pass
class DB:
    def __init__(self,port,db,user,secret):
        assert user in allowed_user and db in {"postgres",dbname} and 1024<port<65536
        # Loopback only, isolated fixture credential; no live address/URL input.
        self.conn=lib.PQconnectdb(f"hostaddr=127.0.0.1 port={port} dbname={db} user={user} password={secret} "
            "sslmode=disable connect_timeout=3 application_name=cycle_qa options='-c lock_timeout=250ms -c statement_timeout=6000'".encode())
        if not self.conn or lib.PQstatus(self.conn)!=0:
            self.close()
            raise RuntimeError("disposable PG16 connection failed")
    def close(self):
        if self.conn:
            lib.PQfinish(self.conn);self.conn=None
    def query(self,stmt):
        result=lib.PQexec(self.conn,stmt.encode())
        if not result: raise RuntimeError("disposable PG16 command returned no result")
        try:
            if lib.PQresultStatus(result) not in (1,2):
                code=lib.PQresultErrorField(result,ord("C")) or b"unknown"
                diag=lib.PQresultErrorField(result,ord("M")) or b""
                raise DatabaseFailure(code.decode(),diag.decode())
            return [[lib.PQgetvalue(result,r,x).decode() for x in range(lib.PQnfields(result))]
                     for r in range(lib.PQntuples(result))]
        finally: lib.PQclear(result)

def expect_error(db,stmt,code):
    try: db.query(stmt)
    except DatabaseFailure as exc:
        assert exc.args[0]==code, exc.args
    else: raise AssertionError(f"Expected PostgreSQL {code}")

token=hashlib.sha256(b"a"*43).hexdigest()
scope=lambda tenant,cycle="cy",digest=token: (
  f"SELECT actor_id,company->>'id',client->>'id' FROM nextos_cycle_lock_qa.lock_scope('{digest}','{tenant}','{cycle}')"
)
fixture="""
CREATE ROLE nextos_app_operational LOGIN NOINHERIT;
CREATE ROLE fixture_unrelated LOGIN NOINHERIT;
GRANT USAGE ON SCHEMA nextos_native TO nextos_app_operational;
GRANT SELECT,UPDATE(payload,revision),INSERT(company_id,resource,record_id,payload)
  ON nextos_native.operational_record TO nextos_app_operational;
INSERT INTO nextos_auth.identity(id,email,password_hash,enabled)
 VALUES ('ida','qa-a@example.invalid','scrypt.v1.'||repeat('0',32)||'.'||repeat('1',64),true);
INSERT INTO nextos_auth.membership VALUES('ida','A','admin',true);
INSERT INTO nextos_auth.session
 SELECT '%(digest)s',id,credential_version,clock_timestamp()+interval '20 minutes'
 FROM nextos_auth.identity WHERE id='ida';
INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
 VALUES ('A','{"id":"A","status":"ativa","arquivado":false,"plano":"start"}',true),
 ('B','{"id":"B","status":"ativa","arquivado":false,"plano":"start"}',true);
INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload)
 VALUES('A','ida','pfa','{"id":"pfa","empresa_id":"A","user_id":"ida","status":"ativo","arquivado":false,"papel":"admin","email_normalizado":"qa-a@example.invalid","modulos_habilitados":["ciclos","pecas","tarefas"],"categorias_responsabilidade":[]}');
INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES
 ('A','ca','{"id":"ca","empresa_id":"A","nome":"QA A","tipo_pessoa":"pj","status":"ativo","arquivado":false}'),
 ('B','cb','{"id":"cb","empresa_id":"B","nome":"QA B","tipo_pessoa":"pj","status":"ativo","arquivado":false}');
INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES
 ('A','CicloMensal','cy','{"id":"cy","empresa_id":"A","cliente_id":"ca"}'),
 ('B','CicloMensal','cy','{"id":"cy","empresa_id":"B","cliente_id":"cb"}'),
 ('A','Tarefa','ta','{"id":"ta","empresa_id":"A","ciclo_mensal_id":"cy"}');
INSERT INTO nextos_native.cycle_reconciliation_gate(company_id,cycle_id)
 VALUES ('A','cy'),('B','cy');
""" % {"digest":token}

with TemporaryDirectory(prefix="nextos-cycle-lock-pg16.",dir="/dev/shm") as directory:
    folder=Path(directory)
    os.chmod(folder,0o700)
    data=folder/"pg"
    secret=secrets.token_hex(32)
    pwfile=folder/"temporary-password"
    pwfile.write_text(secret+"\n")
    os.chmod(pwfile,0o600)
    with socket.socket() as port_socket:
        port_socket.bind(("127.0.0.1",0))
        port=port_socket.getsockname()[1]
    subprocess.run([bin_dir/"initdb","-D",data,"--no-locale","--encoding=UTF8","-U","fixture_owner",
                    "--auth-local=reject","--auth-host=scram-sha-256",f"--pwfile={pwfile}"],check=True,stdout=subprocess.DEVNULL,timeout=30)
    pwfile.unlink()
    service=[bin_dir/"pg_ctl","-D",data]; connections=[]
    def connect(db,user):
        handle=DB(port,db,user,secret);connections.append(handle);return handle
    try:
        log=folder/"postgres.log"
        try:
            subprocess.run(service+["-l",str(log),"-o",f"-h 127.0.0.1 -k '' -p {port} -c max_connections=8",
                                    "-w","start"],check=True,stdout=subprocess.DEVNULL,timeout=20)
        except subprocess.SubprocessError:
            if log.exists(): print(log.read_text()[-3000:],file=sys.stderr)
            raise
        initializer=connect("postgres","fixture_owner")
        initializer.query(f"CREATE DATABASE {dbname}")
        admin=connect(dbname,"fixture_owner")
        assert admin.query("SELECT current_setting('server_version_num')::int/10000")==[["16"]]
        for name in ("schema","staff-projects-schema","staff-clients-schema","native-crm-schema",
                     "native-operational-schema","native-cycle-reconciliation-schema"):
            admin.query((base/(name+".sql")).read_text())
        admin.query(fixture)
        admin.query("ALTER ROLE nextos_app_operational PASSWORD '"+secret+"'; ALTER ROLE fixture_unrelated PASSWORD '"+secret+"'")
        migration=(base/"native-cycle-lock-capability.sql").read_text()
        expect_error(initializer,migration,"P0001")
        initializer.query("ROLLBACK")
        admin.query(migration)
        runtime=connect(dbname,"nextos_app_operational")
        other=connect(dbname,"fixture_unrelated")
        expect_error(other,scope("A"),"42501")
        for relation in ("nextos_auth.session","nextos_auth.identity","nextos_auth.membership",
                         "nextos_native.operational_company","nextos_native.operational_profile","nextos_native.client"):
            assert admin.query(f"SELECT has_any_column_privilege('nextos_app_operational','{relation}','UPDATE')")==[["f"]]
        assert admin.query("SELECT rolcanlogin,rolsuper,rolbypassrls FROM pg_roles WHERE rolname='nextos_cycle_lock_qa_owner'")==[["f","f","f"]]
        assert runtime.query(scope("A"))==[]
        admin.query("UPDATE nextos_native.cycle_reconciliation_gate SET enabled=true")
        assert runtime.query(scope("B"))==[]
        assert runtime.query(scope("A","absent"))==[]
        assert runtime.query(scope("A",digest="b"*64))==[]
        runtime.query("BEGIN")
        assert runtime.query(scope("A"))==[["ida","A","ca"]]
        runtime.query("SELECT record_id FROM nextos_native.operational_record WHERE company_id='A' ORDER BY resource,record_id LIMIT 2001 FOR SHARE NOWAIT")
        expect_error(admin,"UPDATE nextos_auth.membership SET enabled=false WHERE identity_id='ida' AND company_id='A'","55P03")
        expect_error(admin,"UPDATE nextos_native.client SET payload=payload WHERE company_id='A' AND client_id='ca'","55P03")
        expect_error(admin,"UPDATE nextos_native.cycle_reconciliation_gate SET enabled=false WHERE company_id='A'","55P03")
        expect_error(admin,"UPDATE nextos_native.operational_record SET payload=payload||'{\"ciclo_mensal_id\":\"otro\"}' WHERE company_id='A' AND record_id='ta'","55P03")
        expect_error(admin,"INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES ('A','Tarefa','newa','{\"id\":\"newa\",\"empresa_id\":\"A\"}')","55P03")
        admin.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES ('B','Tarefa','newb','{\"id\":\"newb\",\"empresa_id\":\"B\"}')")
        runtime.query("ROLLBACK")
        admin.query("UPDATE nextos_auth.membership SET enabled=false WHERE identity_id='ida' AND company_id='A'")
        assert runtime.query(scope("A"))==[]
        admin.query("UPDATE nextos_auth.membership SET enabled=true WHERE identity_id='ida' AND company_id='A'")
        admin.query("UPDATE nextos_auth.session SET expires_at=clock_timestamp()-interval '1 second'")
        assert runtime.query(scope("A"))==[]
        admin.query("SET ROLE nextos_cycle_lock_qa_owner")
        expect_error(admin,"UPDATE nextos_auth.session SET expires_at=clock_timestamp()","42501")
        expect_error(admin,"UPDATE nextos_auth.session SET cycle_qa_fence=true","23514")
        admin.query("RESET ROLE")
    finally:
        for connection in reversed(connections): connection.close()
        if (data/"postmaster.pid").exists():
            subprocess.run(service+["-m","fast","-w","stop"],check=True,stdout=subprocess.DEVNULL,timeout=20)
print("PG16_CYCLE_SCOPE_REAL_CONNECTIONS_NO_AUTH_UPDATE_FK_FENCE_TENANT_INDEPENDENCE_OK")
