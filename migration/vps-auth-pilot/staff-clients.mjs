import {createHash} from 'node:crypto';

const idShape=/^[A-Za-z0-9_-]{1,120}$/;
const tokenShape=/^[A-Za-z0-9_-]{43}$/;
const route='/api/v1/staff/clients';
const statuses=new Set(['lead','ativo','pausado','encerrado']);
const types=new Set(['pf','pj']);
const limit=30;

// Authorization and data selection share one snapshot. Require the explicit
// Clientes module grant, not merely an administrative role or access to Projetos.
export const listClientsSql=`WITH access AS MATERIALIZED (
 SELECT i.id AS actor_id
 FROM nextos_auth.session s
 JOIN nextos_auth.identity i ON i.id=s.identity_id AND i.enabled AND s.credential_version=i.credential_version
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=$2 AND m.enabled
 JOIN nextos_read_model.staff_client_grant g ON g.identity_id=i.id AND g.company_id=m.company_id
 WHERE s.token_hash=$1 AND s.expires_at>now()
), page AS (
 SELECT client_id AS id,display_name AS name,person_type AS type,status
 FROM nextos_read_model.client_summary
 WHERE company_id=$2 AND NOT archived AND client_id>$3 AND EXISTS(SELECT 1 FROM access)
 ORDER BY client_id LIMIT 31
)
SELECT (SELECT actor_id FROM access) AS "actorId",
 COALESCE((SELECT json_agg(page ORDER BY page.id) FROM page),'[]'::json) AS records`;

export function createStaffClients({origin,pool,record}){
 const expected=new URL(origin);
 if(expected.origin!==origin||expected.protocol!=='https:'||typeof pool?.query!=='function'||typeof record!=='function')
  throw TypeError('HTTPS, read capability and durable audit required');
 return async(req,res,next)=>{
  const path=String(req.url??'');
  if(path.split('?')[0]!==route)return next(req,res);
  const reply=(status,body,headers={})=>{
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",...headers});
   res.end(JSON.stringify(body));
  };
  if(!req.socket.encrypted||req.headers.host!==expected.host)return reply(403,{error:'access_denied'});
  if(req.method!=='GET')return reply(405,{error:'method_not_allowed'},{Allow:'GET'});
  if(path.length>384)return reply(400,{error:'invalid_request'});
  const url=new URL(path,origin),companies=url.searchParams.getAll('company'),after=url.searchParams.getAll('after');
  if(companies.length!==1||!idShape.test(companies[0])||after.length>1||
     (after.length===1&&!idShape.test(after[0]))||[...url.searchParams.keys()].some(k=>!['company','after'].includes(k)))
   return reply(400,{error:'invalid_request'});
  const cookies=String(req.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-nextos_staff='));
  const token=cookies.length===1?cookies[0].slice('__Host-nextos_staff='.length):'';
  if(!tokenShape.test(token))return reply(403,{error:'access_denied'});
  try{
   const company=companies[0],{rows}=await pool.query(listClientsSql,[createHash('sha256').update(token).digest('hex'),company,after[0]??'']);
   if(rows?.length!==1)throw Error('Invalid read result');
   const {actorId,records}=rows[0];
   if(actorId===null){
    await record({action:'access',outcome:'denied'});
    return reply(403,{error:'access_denied'});
   }
   if(typeof actorId!=='string'||!idShape.test(actorId)||!Array.isArray(records)||records.length>31||
      records.some(r=>typeof r?.id!=='string'||!idShape.test(r.id)||typeof r.name!=='string'||!r.name.trim()||
        [...r.name].length>200||!types.has(r.type)||!statuses.has(r.status)))throw Error('Invalid projection');
   const page=records.slice(0,limit).map(({id,name,type,status})=>({id,name,type,status}));
   // No client names, documents, contacts or request payloads in the audit.
   await record({action:'access',outcome:'allowed',actorId,companyId:company});
   return reply(200,{companyId:company,records:page,next:records.length>limit?page.at(-1).id:null});
  }catch{return reply(503,{error:'clients_unavailable'});}
 };
}
