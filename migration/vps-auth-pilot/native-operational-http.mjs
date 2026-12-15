const path='/api/v1/native/authorized-data';
const tokenShape=/^[A-Za-z0-9_-]{43}$/;
export function createNativeOperationalHttp({origin,execute}){
 const expected=new URL(origin);
 if(expected.origin!==origin||expected.protocol!=='https:'||typeof execute!=='function')throw TypeError('HTTPS and native service required');
 return async(req,res,next)=>{
  if(String(req.url??'').split('?')[0]!==path)return next(req,res);
  const headers={'Cache-Control':'private, no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
  const reject=(status,code)=>{res.writeHead(status,headers);res.end(JSON.stringify({error:code,code}));};
  try{
   if(!req.socket.encrypted||req.headers.host!==expected.host||req.headers.origin!==origin)return reject(403,'FORBIDDEN');
   if(req.url!==path||req.method!=='POST')return reject(405,'METHOD_NOT_ALLOWED');
   if(String(req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/json')return reject(415,'INVALID_REQUEST');
   const cookies=String(req.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-nextos_staff='));
   const token=cookies.length===1?cookies[0].slice('__Host-nextos_staff='.length):'';
   if(!tokenShape.test(token))return reject(401,'UNAUTHENTICATED');
   const max=65536;
   if(Number(req.headers['content-length'])>max)return reject(413,'BODY_TOO_LARGE');
   const parts=[];let size=0;
   for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>max)return reject(413,'BODY_TOO_LARGE');parts.push(chunk);}
   let body;try{body=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reject(400,'INVALID_REQUEST');}
   const result=await execute({token,body});
   const payload=await result.text();res.writeHead(result.status,headers);res.end(payload);
  }catch{if(!res.headersSent)reject(503,'NATIVE_SERVICE_UNAVAILABLE');else res.destroy();}
  finally{req.resume();}
 };
}
