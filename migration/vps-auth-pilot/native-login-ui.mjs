export const nativeLoginRoutes = new Set(['/entrar','/entrar-ui/login.js','/entrar-ui/login.css']);
const loginMarker='data-staff-login-policy="native-v1"';
const files = [['/entrar','html','text/html'],['/entrar-ui/login.js','js','text/javascript'],['/entrar-ui/login.css','css','text/css']];
// Opt in only with a complete, locally generated build. Never fetch an asset on request.
export function createNativeLoginUi({ origin, assets, googleOnly=false }) {
  const expected = new URL(origin);
  if (expected.origin !== origin || expected.protocol !== 'https:' || typeof googleOnly!=='boolean') throw TypeError('HTTPS required');
  const bundle = new Map();
  for (const [path,key,type] of files) {
    const data = assets?.[key];
    if ((!Buffer.isBuffer(data) && typeof data !== 'string') || Buffer.byteLength(data) < 1 || Buffer.byteLength(data) > 2_000_000) throw TypeError('Incomplete local login build');
    if (googleOnly && key==='html') {
      const html=Buffer.from(data).toString('utf8');
      const opening=/<html\b[^>]*>/i.exec(html)?.[0];
      if(!opening||opening.split(loginMarker).length!==2||html.split(loginMarker).length!==2||
        opening.match(/data-staff-login-policy\s*=/gi)?.length!==1)
        throw TypeError('Google-only login requires a compatible native login build');
      bundle.set(path,[type,Buffer.from(html.replace(loginMarker,'data-staff-login-policy="google-only"'))]);
      continue;
    }
    if(googleOnly&&key==='js'&&!Buffer.from(data).includes('google-only'))
      throw TypeError('Google-only login requires a compatible native login build');
    bundle.set(path, [type,Buffer.from(data)]);
  }
  return (req,res) => {
    const headers = { 'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" };
    if (!req.socket.encrypted || req.headers.host !== expected.host) { res.writeHead(403,headers);return res.end(); }
    const asset=bundle.get(req.url);
    if (!asset) { res.writeHead(404,headers);return res.end(); }
    if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405,{...headers,Allow:'GET, HEAD'});return res.end(); }
    res.writeHead(200,{...headers,'Content-Type':asset[0]+'; charset=utf-8'});
    return res.end(req.method==='HEAD'?undefined:asset[1]);
  };
}
