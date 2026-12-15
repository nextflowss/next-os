import {createHash} from 'node:crypto';

const route='/api/v1/staff/workspaces';
const roles=new Set(['admin','commercial','finance','operations']);
const shape=/^[A-Za-z0-9_-]{1,120}$/;

export const listStaffWorkspacesSql=`WITH identity AS MATERIALIZED (
 SELECT i.id FROM nextos_auth.session s
 JOIN nextos_auth.identity i ON i.id=s.identity_id AND i.enabled AND s.credential_version=i.credential_version
 WHERE s.token_hash=$1 AND s.expires_at>now()
), workspaces AS (
 SELECT m.company_id AS "companyId", m.role, (g.identity_id IS NOT NULL) AS "projectsRead"
 FROM identity i
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.enabled
 LEFT JOIN nextos_read_model.staff_project_grant g ON g.company_id=m.company_id AND g.identity_id=m.identity_id
 ORDER BY m.company_id LIMIT 501
)
SELECT EXISTS(SELECT 1 FROM identity) AS authenticated,
 COALESCE((SELECT json_agg(workspaces ORDER BY workspaces."companyId") FROM workspaces),'[]'::json) AS workspaces`;

export function createStaffWorkspaceReader(pool){
 if(typeof pool?.query!=='function')throw TypeError('DB required');
 return async cookie=>{
  const cookies=String(cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith('__Host-nextos_staff='));
  const token=cookies.length===1?cookies[0].slice('__Host-nextos_staff='.length):'';
  if(!/^[A-Za-z0-9_-]{43}$/.test(token))return null;
   const {rows}=await pool.query(listStaffWorkspacesSql,[createHash('sha256').update(token).digest('hex')]);
   if(rows?.length!==1||typeof rows[0].authenticated!=='boolean')throw Error('invalid query result');
   if(!rows[0].authenticated)return null;
   const items=rows[0].workspaces;
   if(!Array.isArray(items)||items.length>500||items.some(x=>typeof x?.companyId!=='string'||!shape.test(x.companyId)||!roles.has(x.role)||typeof x.projectsRead!=='boolean'))throw Error('invalid workspace projection');
   return items.map(({companyId,role,projectsRead})=>({companyId,role,projectsRead}));

 };
}

export function createStaffWorkspaces({origin,pool,readWorkspaces=createStaffWorkspaceReader(pool)}){
 const expected=new URL(origin);
 if(expected.protocol!=='https:'||expected.origin!==origin||typeof readWorkspaces!=='function')throw TypeError('HTTPS and DB required');
 return async (req,res,next)=>{
  const url=String(req.url??'');
  if(url.split('?')[0]!==route)return next(req,res);
  const reply=(status,body,headers={})=>{
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...headers});
   res.end(JSON.stringify(body));
  };
  if(!req.socket.encrypted||req.headers.host!==expected.host)return reply(403,{error:'access_denied'});
  if(req.method!=='GET')return reply(405,{error:'method_not_allowed'},{Allow:'GET'});
  if(url!==route)return reply(400,{error:'invalid_request'});
  try{
   const workspaces=await readWorkspaces(req.headers.cookie);
   if(workspaces===null)return reply(403,{error:'access_denied'});
   return reply(200,{workspaces});
  }catch{return reply(503,{error:'workspaces_unavailable'});}
 };
}
