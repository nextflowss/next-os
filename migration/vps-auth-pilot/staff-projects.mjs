import {createHash} from 'node:crypto';

const idShape=/^[A-Za-z0-9_-]{1,120}$/;
const safeCookie=/^[A-Za-z0-9_-]{43}$/;
const fields=new Set(['company','after']);
const relativePath='/api/v1/staff/projects';
const statuses=new Set(['planejamento','agendado','em_andamento','aprovacao','concluido','cancelado']);
const pageSize=30;

// Authorize in the same statement as the data read. An empty authorized page
// differs from a forbidden company; no fallback to another company's records.
export const listProjectsSql=`WITH access AS MATERIALIZED (
 SELECT true AS granted
 FROM nextos_auth.session s
 JOIN nextos_auth.identity i ON i.id=s.identity_id AND i.enabled AND s.credential_version=i.credential_version
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=$2 AND m.enabled
 JOIN nextos_read_model.staff_project_grant g ON g.identity_id=i.id AND g.company_id=m.company_id
 WHERE s.token_hash=$1 AND s.expires_at>now()
), page AS (
 SELECT project_id AS id,title,status FROM nextos_read_model.project p
 WHERE p.company_id=$2 AND NOT p.archived AND p.project_id>$3 AND EXISTS(SELECT 1 FROM access)
 ORDER BY p.project_id LIMIT 31
)
SELECT EXISTS(SELECT 1 FROM access) AS granted,
       COALESCE((SELECT json_agg(page ORDER BY page.id) FROM page),'[]'::json) AS records`;

export function createStaffProjects({origin,pool}) {
  const trusted=new URL(origin);
  if(trusted.protocol!=='https:'||trusted.origin!==origin||typeof pool?.query!=='function')throw TypeError('HTTPS and DB required');
  return async (req,res,next)=>{
    const path=String(req.url??'');
    if(path.split('?')[0]!==relativePath)return next(req,res);
    const reply=(status,body,headers={})=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...headers});
      res.end(JSON.stringify(body));
    };
    if(!req.socket.encrypted||req.headers.host!==trusted.host)return reply(403,{error:'access_denied'});
    if(req.method!=='GET')return reply(405,{error:'method_not_allowed'},{Allow:'GET'});
    if(path.length>384)return reply(400,{error:'invalid_request'});
    const url=new URL(path,origin);
    const company=url.searchParams.getAll('company'), after=url.searchParams.getAll('after');
    if(company.length!==1||!idShape.test(company[0])||after.length>1||
       (after.length===1&&!idShape.test(after[0]))||[...url.searchParams.keys()].some(k=>!fields.has(k)))return reply(400,{error:'invalid_request'});
    const tokens=(req.headers.cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith('__Host-nextos_staff='));
    const token=tokens.length===1?tokens[0].slice('__Host-nextos_staff='.length):'';
    if(!safeCookie.test(token))return reply(403,{error:'access_denied'});
    try {
      const {rows}=await pool.query(listProjectsSql,[createHash('sha256').update(token).digest('hex'),company[0],after[0]??'']);
      if(rows?.length!==1||typeof rows[0].granted!=='boolean')throw Error('Invalid authorization result');
      if(!rows[0].granted)return reply(403,{error:'access_denied'});
      const items=rows[0].records;
      if(!Array.isArray(items)||items.length>31||items.some(p=>!idShape.test(p?.id??'')||
        typeof p.title!=='string'||!p.title.trim()||[...p.title].length>200||!statuses.has(p.status)))throw Error('Invalid projection');
      const records=items.slice(0,pageSize).map(({id,title,status})=>({id,title,status}));
      return reply(200,{companyId:company[0],records,next:items.length>pageSize?records.at(-1).id:null});
    }catch{
      return reply(503,{error:'projects_unavailable'});
    }
  };
}
