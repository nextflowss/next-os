"""Disposable synthetic PG16; no listener, networking, credentials, or external data."""
import base64,json,os,re,subprocess,sys
d=os.path.dirname(__file__)
assert re.fullmatch(r'/dev/shm/nextos-portal-parity\.[A-Za-z0-9]+',d)
assert os.path.isfile(d+'/db/PG_VERSION')
exe=os.environ['NEXTOS_QA_PG_BIN']+'/postgres'
def literal(v):
 if v is None: return 'NULL'
 if isinstance(v,bool): return 'TRUE' if v else 'FALSE'
 if isinstance(v,int): return str(v)
 assert isinstance(v,str)
 return "'" + v.replace("'","''") + "'"
def run(obj):
 text=obj['text'].strip()
 params=obj['params']
 if params: text=re.sub(r'\$(\d+)',lambda m:literal(params[int(m.group(1))-1]),text)
 row_query=bool(re.match(r'^SELECT\b',text,re.I))
 mutation_query=not row_query and 'RETURNING' in text.upper()
 if row_query or mutation_query:
  base=text.rstrip(';')
  if mutation_query:
   text='WITH qa_rows AS ('+base+") SELECT replace(encode(convert_to(coalesce(json_agg(qa_rows),'[]')::text,'UTF8'),'base64'),chr(10),'') AS qa_result FROM qa_rows;"
  else:
   text="SELECT replace(encode(convert_to(coalesce(json_agg(qa_rows),'[]')::text,'UTF8'),'base64'),chr(10),'') AS qa_result FROM ("+base+") qa_rows;"
 text='\n'.join(l for l in text.splitlines() if l.strip())
 if obj['role']:text='SET ROLE nextos_app_portal;\n\n'+text
 result=subprocess.run([exe,'--single','-j','-D',d+'/db','postgres'],input=text+'\n\n',capture_output=True,text=True)
 if result.returncode or re.search(r'(?:ERROR|FATAL|PANIC):',result.stderr):raise RuntimeError(result.stderr)
 found=re.findall(r'qa_result = "(.*?)"\s+\(typeid',result.stdout)
 if (row_query or mutation_query) and len(found)!=1:raise RuntimeError('No SQL result in synthetic fixture')
 rows=json.loads(base64.b64decode(found[0])) if found else []
 return {'rows':rows,'rowCount':len(rows)}
for line in sys.stdin:
 try: result=run(json.loads(line))
 except Exception as e:result={'error':str(e)}
 print(json.dumps(result),flush=True)
