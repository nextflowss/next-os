const route='/api/v1/staff/client',editRoute=route+'/edit';
const shape=/^[A-Za-z0-9_-]{1,120}$/;
const tokenShape=/^[A-Za-z0-9_-]{43}$/;
const maxBytes=32768;
const bad=(status,code)=>Object.assign(Error(code),{status,code});
async function body(req){
 if(String(req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/json')throw bad(415,'invalid_request');
 if(Number(req.headers['content-length'])>maxBytes)throw bad(413,'invalid_request');
 const chunks=[];let size=0;
 for await(const chunk of req.iterator({destroyOnReturn:false})){
  size+=chunk.length;if(size>maxBytes)throw bad(413,'invalid_request');chunks.push(chunk);
 }
 let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw bad(400,'invalid_request');}
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['companyId','clientId','revision','commandId','patch'].includes(k)))throw bad(400,'invalid_request');
 return value;
}
export function createNativeCrmHttp({origin,editor}){
 const u=new URL(origin);
 if(u.origin!==origin||u.protocol!=='https:'||typeof editor?.read!=='function'||typeof editor?.save!=='function')throw TypeError('HTTPS and canonical editor required');
 return async(req,res,next)=>{
  const url=String(req.url??''),path=url.split('?')[0];
  if(path!==route&&path!==editRoute)return next(req,res);
  const reply=(status,data,extra={})=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",...extra});res.end(JSON.stringify(data));};
  try{
   if(!req.socket.encrypted||req.headers.host!==u.host)return reply(403,{error:'access_denied'});
   const method=path===route?'GET':'POST';
   if(req.method!==method)return reply(405,{error:'method_not_allowed'},{Allow:method});
   if(url.length>384)return reply(400,{error:'invalid_request'});
   const cookies=String(req.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-nextos_staff='));
   const token=cookies.length===1?cookies[0].slice('__Host-nextos_staff='.length):'';
   if(!tokenShape.test(token))return reply(403,{error:'access_denied'});
   if(method==='GET'){
    const params=new URL(url,origin).searchParams,c=params.getAll('company'),i=params.getAll('id');
    if(c.length!==1||i.length!==1||!shape.test(c[0])||!shape.test(i[0])||[...params.keys()].some(k=>!['company','id'].includes(k)))return reply(400,{error:'invalid_request'});
    return reply(200,await editor.read({token,companyId:c[0],clientId:i[0]}));
   }
   if(url!==editRoute||req.headers.origin!==origin)return reply(403,{error:'access_denied'});
   const data=await body(req);
   return reply(200,await editor.save({...data,token}));
  }catch(error){
   const codes=new Map([['invalid_request',[400,413,415]],['invalid_command',[400]],['invalid_patch',[400]],['access_denied',[403]],['client_not_editable',[409]],['command_conflict',[409]],['revision_conflict',[409]],['client_data_incomplete',[422]],['crm_unavailable',[503]]]);
   if(!res.headersSent){if(codes.get(error?.code)?.includes(error?.status))reply(error.status,{error:error.code});else reply(503,{error:'crm_unavailable'});}
   else res.destroy();
  }finally{req.resume();}
 };
}
