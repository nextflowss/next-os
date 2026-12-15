import {createHash} from 'node:crypto';

const ID = /^[A-Za-z0-9_-]{1,120}$/;
const validId = value => typeof value==='string' && ID.test(value);
const STATES = new Set(['briefing','roteiro','producao','revisao_interna','aguardando_aprovacao','aprovado','publicado','cancelado']);
const MODES = new Set(['pendentes','hoje','atrasados']);
const local = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'});
export function localDeliveryDay(clock = new Date()){
 const parts=Object.fromEntries(local.formatToParts(clock).map(({type,value})=>[type,value]));
 return parts.year+'-'+parts.month+'-'+parts.day;
}
function day(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return false;
 const parsed=new Date(value+'T00:00:00.000Z');
 return Number.isFinite(parsed.valueOf())&&parsed.toISOString().slice(0,10)===value;
}

// Adapts only project-linked PecaConteudo. Cycle-only rows are held for the
// cycle migration, never forced into a project nor silently treated as complete.
export function projectDeliverySource(row,{knownProjects}){
 if(!(knownProjects instanceof Set))throw TypeError('Known tenant/project bindings required');
 if(!validId(row?.id)||!validId(row?.empresa_id))return {reason:'identidade_invalida'};
 if(!validId(row?.projeto_id)||!knownProjects.has(row.empresa_id+'/'+row.projeto_id))return {reason:'projeto_nao_reconciliado'};
 if(!STATES.has(row.status_da_peca)||typeof row.arquivado!=='boolean'||typeof row.publicado!=='boolean')return {reason:'estado_incompleto'};
 if(row.publicado!==(row.status_da_peca==='publicado'))return {reason:'publicacao_divergente'};
 const title=typeof row.nome_peca==='string'?row.nome_peca.trim():'';
 if(!title||[...title].length>200||/[\x00-\x1f\x7f]/.test(title))return {reason:'titulo_invalido'};
 const dueOn=row.prazo??null;
 if(dueOn!==null&&!day(dueOn))return {reason:'prazo_invalido'};
 return {value:{id:row.id,companyId:row.empresa_id,projectId:row.projeto_id,title,dueOn,status:row.status_da_peca,archived:row.arquivado}};
}

export const deliverySelect=`WITH actor AS MATERIALIZED (
 SELECT i.id FROM nextos_auth.session s
 JOIN nextos_auth.identity i ON i.id=s.identity_id AND i.enabled AND s.credential_version=i.credential_version
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=$2 AND m.enabled
 JOIN nextos_read_model.staff_project_grant pg ON pg.identity_id=i.id AND pg.company_id=m.company_id
 JOIN nextos_read_model.staff_delivery_grant dg ON dg.identity_id=i.id AND dg.company_id=m.company_id AND dg.project_id=$3
 JOIN nextos_read_model.project p ON p.company_id=m.company_id AND p.project_id=dg.project_id AND NOT p.archived
 WHERE s.token_hash=$1 AND s.expires_at>now()
), page AS (
 SELECT d.delivery_id AS id,d.title,d.due_on::text AS "dueOn",d.status
 FROM nextos_read_model.staff_delivery_item d
 JOIN nextos_read_model.staff_delivery_item_grant g USING(company_id,project_id,delivery_id)
 JOIN actor a ON a.id=g.identity_id
 WHERE d.company_id=$2 AND d.project_id=$3 AND NOT d.archived
   AND d.status NOT IN ('publicado','cancelado') AND d.delivery_id>$4
   AND CASE $5 WHEN 'pendentes' THEN true WHEN 'hoje' THEN d.due_on=$6::date
       WHEN 'atrasados' THEN d.due_on<$6::date ELSE false END
 ORDER BY d.delivery_id LIMIT 31
)
SELECT EXISTS(SELECT 1 FROM actor) AS granted,
 COALESCE((SELECT json_agg(page ORDER BY page.id) FROM page),'[]'::json) AS records`;
const route='/api/v1/staff/deliveries';
export function createStaffDeliveries({origin,pool,now=()=>new Date()}){
 const expected=new URL(origin);
 if(expected.protocol!=='https:'||expected.origin!==origin||typeof pool?.query!=='function')throw TypeError('HTTPS and DB required');
 return async (req,res)=>{
  const send=(status,body,headers={})=>{
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...headers});
   res.end(JSON.stringify(body));
  };
  if(!req.socket.encrypted||req.headers.host!==expected.host)return send(403,{error:'access_denied'});
  if(req.method!=='GET')return send(405,{error:'method_not_allowed'},{Allow:'GET'});
  if(typeof req.url!=='string'||req.url.length>520||req.url.split('?')[0]!==route)return send(404,{error:'not_found'});
  const params=new URL(req.url,origin).searchParams, allowed=['company','project','after','view'];
  if([...params.keys()].some(k=>!allowed.includes(k))||allowed.some(k=>params.getAll(k).length>1))return send(400,{error:'invalid_request'});
  const company=params.get('company'),project=params.get('project'),after=params.get('after'),view=params.get('view')??'pendentes';
  if(!ID.test(company??'')||!ID.test(project??'')||(after!==null&&!ID.test(after))||!MODES.has(view))return send(400,{error:'invalid_request'});
  const token=String(req.headers.cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith('__Host-nextos_staff='));
  const raw=token.length===1?token[0].slice('__Host-nextos_staff='.length):'';
  if(!/^[A-Za-z0-9_-]{43}$/.test(raw))return send(403,{error:'access_denied'});
  try{
   const date=localDeliveryDay(now());
   const {rows}=await pool.query(deliverySelect,[createHash('sha256').update(raw).digest('hex'),company,project,after??'',view,date]);
   if(rows?.length!==1||typeof rows[0].granted!=='boolean')throw Error('Invalid grant');
   if(!rows[0].granted)return send(403,{error:'access_denied'});
   const items=rows[0].records;
   if(!Array.isArray(items)||items.length>31||items.some(x=>!validId(x?.id)||typeof x.title!=='string'||!x.title.trim()||
     !STATES.has(x.status)||x.status==='publicado'||x.status==='cancelado'||(x.dueOn!==null&&!day(x.dueOn))))throw Error('Invalid projection');
   const records=items.slice(0,30).map(({id,title,dueOn,status})=>({id,title,dueOn,status}));
   return send(200,{companyId:company,projectId:project,view,day:date,records,next:items.length>30?records.at(-1).id:null});
  }catch{return send(503,{error:'deliveries_unavailable'});}
 };
}
