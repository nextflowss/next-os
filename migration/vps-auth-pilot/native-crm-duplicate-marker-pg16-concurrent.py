"""Disposable real PG16 two-connection test of the exact marker SQL; never accepts a DB URL."""
from concurrent.futures import ThreadPoolExecutor
import ctypes as c
from pathlib import Path
import runpy
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time

base = Path(__file__).resolve().parent
binary = Path(sys.argv[1]).resolve(strict=True)
fixture = runpy.run_path(str(base/"native-crm-duplicate-marker-pg16-single.py"))
lib = c.CDLL("libpq.so.5")
for name, result, args in (
    ("PQconnectdb", c.c_void_p, [c.c_char_p]), ("PQstatus", c.c_int, [c.c_void_p]),
    ("PQfinish", None, [c.c_void_p]), ("PQexec", c.c_void_p, [c.c_void_p,c.c_char_p]),
    ("PQresultStatus", c.c_int, [c.c_void_p]), ("PQresultErrorField", c.c_char_p, [c.c_void_p,c.c_int]),
    ("PQntuples", c.c_int, [c.c_void_p]), ("PQnfields", c.c_int, [c.c_void_p]),
    ("PQgetvalue", c.c_char_p, [c.c_void_p,c.c_int,c.c_int]), ("PQclear", None, [c.c_void_p]),
):
    f=getattr(lib,name);f.restype=result;f.argtypes=args

class DatabaseFailure(RuntimeError):
    pass

class DB:
    def __init__(self,port,database,user,tag):
        # Local immutable fixture roles/addresses only. No environment service/credentials.
        assert database in ("postgres",fixture["database"]) and user in ("fixture_owner","nextos_app_operational")
        assert tag in ("initializer","operator-check","marker-writer","marker-racer")
        self.conn=lib.PQconnectdb(f"hostaddr=127.0.0.1 port={port} dbname={database} user={user} "
          f"application_name={tag} connect_timeout=3 sslmode=disable options='-c statement_timeout=8000'".encode())
        if not self.conn or lib.PQstatus(self.conn)!=0:
            self.close()
            raise RuntimeError("disposable PG16 connection failed")
    def exec(self,sql):
        result=lib.PQexec(self.conn,sql.encode())
        if not result:
            raise RuntimeError("disposable PG16 command returned no result")
        try:
            if lib.PQresultStatus(result) not in (1,2):
                code=lib.PQresultErrorField(result,ord("C")) or b"unknown"
                raise DatabaseFailure(code.decode())
            return [[lib.PQgetvalue(result,r,x).decode() for x in range(lib.PQnfields(result))]
                    for r in range(lib.PQntuples(result))]
        finally:
            lib.PQclear(result)
    def close(self):
        if self.conn:
            lib.PQfinish(self.conn);self.conn=None

with TemporaryDirectory(prefix="nextos-marker-concurrent.",dir="/tmp") as directory:
    data=Path(directory)/"pg"
    with socket.socket() as port_socket:
        port_socket.bind(("127.0.0.1",0))
        port=port_socket.getsockname()[1]
    subprocess.run([binary/"initdb","-D",data,"--no-locale","--encoding=UTF8","-U","fixture_owner",
       "--auth-local=reject","--auth-host=trust"],check=True,stdout=subprocess.DEVNULL,timeout=30)
    service=[binary/"pg_ctl","-D",data]
    opened=[]
    try:
        subprocess.run(service+["-l",str(Path(directory)/"postgres.log"),"-o",f"-h 127.0.0.1 -k '' -p {port}","-w","start"],
            check=True,stdout=subprocess.DEVNULL,timeout=20)
        def open_db(database,user,tag):
            db=DB(port,database,user,tag);opened.append(db);return db
        appdb=fixture["database"]
        superdb=open_db("postgres","fixture_owner","initializer")
        superdb.exec(f"CREATE DATABASE {appdb}")
        admin=open_db(appdb,"fixture_owner","operator-check")
        for name in fixture["schema_names"]:
            admin.exec((base/name).read_text())
        admin.exec("\n".join(fixture["role_grants"])+fixture["fixture"])
        admin.exec("ALTER ROLE nextos_app_operational LOGIN")
        writer=open_db(appdb,"nextos_app_operational","marker-writer")
        racer=open_db(appdb,"nextos_app_operational","marker-racer")
        for client in (writer,racer):
            assert client.exec("SELECT current_user=session_user AND current_user='nextos_app_operational'")==[["t"]]
            client.exec("BEGIN ISOLATION LEVEL SERIALIZABLE")
            gate=client.exec(fixture["gate"])
            assert gate[0][0]=="f" and len(gate[0][1])==64
        assert writer.exec(fixture["canonical"])[0][1]=="1"
        assert writer.exec(fixture["listing"])==[["Original","pf","ativo","f"]]
        assert writer.exec(fixture["edit"])==[["2"]]
        writer.exec(fixture["receipt"])
        with ThreadPoolExecutor(max_workers=1) as pool:
            competing=pool.submit(racer.exec,fixture["canonical"])
            waiting=False
            for _ in range(40):
                # Force a fresh pg_stat_activity snapshot; no filesystem/network target.
                waiting=admin.exec("SELECT (count(*)=1) FROM pg_stat_activity WHERE application_name='marker-racer' "
                                   "AND usename='nextos_app_operational' AND wait_event_type='Lock'")==[["t"]]
                if waiting:
                    break
                time.sleep(0.075)
            if not waiting:
                writer.exec("ROLLBACK")
                raise RuntimeError("second real connection did not reach lock")
            writer.exec("COMMIT")
            try:
                competing.result(timeout=5)
                raise RuntimeError("competing stale snapshot was not rejected")
            except DatabaseFailure as error:
                assert str(error)=="40001", str(error)
            racer.exec("ROLLBACK")
        admin.exec(fixture["verify"])   # One revision, one event, zero legacy grants.
        assert writer.exec("SELECT count(*) FROM nextos_native.crm_lifecycle_command WHERE command_id LIKE 'native_crm_marker:%'")==[["1"]]
    finally:
        for connection in reversed(opened):
            connection.close()
        if (data/"postmaster.pid").exists():
            subprocess.run(service+["-m","fast","-w","stop"],check=True,stdout=subprocess.DEVNULL,timeout=20)
print("PG16_NOMINAL_CRM_TWO_CONNECTIONS_SQLSTATE_40001_ONE_RECEIPT_ZERO_LEGACY_GRANTS_OK")
