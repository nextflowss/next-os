import {portalSessionSeconds} from './portal.mjs';
import { previewHTML,previewCSS,previewJS } from './portal-preview.mjs';
// Pilot boundary only: TLS terminates here. Do not trust forwarded headers.
// Not production-ready: durable login throttling and credential enrolment remain required.
const cookieName = '__Host-nextos_pilot';
const attrs = '; Path=/; Secure; HttpOnly; SameSite=Strict';
function reply(res, status, value) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});
  res.end(JSON.stringify(value));
}
function sessionCookie(req, name = cookieName) {
  const found = (req.headers.cookie ?? '').split(';').map(v => v.trim()).filter(v => v.startsWith(name+'='));
  return found.length === 1 ? found[0].slice(name.length+1) : null;
}
async function readPayload(req) {
  if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type'] ?? '')) return null;
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 2048) return null;
    chunks.push(chunk);
  }
  try {
    const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return value && !Array.isArray(value) && typeof value === 'object' ? value : null;
  } catch { return null; }
}
function requestPortalLink(req, query) {
  return query.has('link') ? query.get('link') : sessionCookie(req,'__Host-nextos_portal_ref');
}
function requestedPortalCycle(query) {
  const cycles=query.getAll('c');
  return cycles.length===0?undefined:cycles.length===1?cycles[0]:'';
}
export function createPilotHandler({ service, origin, portal, preview = false, reactAssets, identifierLogin }) {
  const u = new URL(origin);
  if (u.origin !== origin || u.protocol !== 'https:') throw new TypeError('Exact HTTPS origin required');
  return async (req, res) => {
    try {
      if (!req.socket.encrypted || req.headers.host !== u.host) return reply(res, 403, { error:'origin_required' });
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) return reply(res, 400, { error:'invalid_request' });
      const { pathname,searchParams } = new URL(req.url,origin);
      if (req.method === 'POST' && req.headers.origin !== origin) return reply(res, 403, { error:'origin_required' });
      if (preview && portal && req.method === 'GET') {
        const route=pathname==='/portal'||/^\/acompanhar\/[A-Za-z0-9_-]{1,120}$/.test(pathname);
        const reactPage=reactAssets?.get(route?'/index.html':pathname);
        const page=reactPage??(route?['text/html',previewHTML]:pathname==='/pilot/portal/preview.css'?['text/css',previewCSS]:
          pathname==='/pilot/portal/preview.js'?['text/javascript',previewJS]:null);
        if (page) {
          res.writeHead(200,{'Content-Type':page[0]+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
            'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
          return res.end(page[1]);
        }
      }
      if (portal && req.method === 'GET' && pathname === '/pilot/portal/access') {
        const state=await portal.readAccess(sessionCookie(req,'__Host-nextos_portal_pilot'),requestPortalLink(req,searchParams),requestedPortalCycle(searchParams));
        return reply(res,state.authenticated?200:403,state);
      }
      if (portal && req.method === 'POST' && pathname === '/pilot/portal/leave') {
        await portal.signOut(sessionCookie(req,'__Host-nextos_portal_pilot'));
        res.setHeader('Set-Cookie',['__Host-nextos_portal_pilot='+attrs+'; Max-Age=0','__Host-nextos_portal_ref='+attrs+'; Max-Age=0']);
        return reply(res,200,{authenticated:false});
      }
      if (portal && req.method === 'POST' && pathname === '/pilot/portal/pin') {
        const payload=await readPayload(req);
        if (!payload) return reply(res,400,{error:'invalid_request'});
        if(typeof payload.pin!=='string'||!/^\d{4}$/.test(payload.pin))return reply(res,403,{error:'access_denied'});
        const byIdentifier=Boolean(identifierLogin)&&typeof payload.identifier==='string'&&payload.link===undefined;
        const link=byIdentifier?await identifierLogin(payload.identifier):payload.link;
        const token=link?await portal.signIn(link,payload.pin,requestedPortalCycle(searchParams)):null;
        if (!token) return reply(res,403,{error:'access_denied'});
        res.setHeader('Set-Cookie',['__Host-nextos_portal_pilot='+token+attrs+'; Max-Age='+portalSessionSeconds,
          '__Host-nextos_portal_ref='+(byIdentifier?link+attrs+'; Max-Age='+portalSessionSeconds:attrs+'; Max-Age=0')]);
        return reply(res,200,{authenticated:true});
      }
      if (portal && req.method === 'GET' && pathname === '/pilot/portal/contract') {
        const document=await portal.currentContract(sessionCookie(req,'__Host-nextos_portal_pilot'),requestPortalLink(req,searchParams),requestedPortalCycle(searchParams));
        return reply(res,document?200:404,document??{error:'not_available'});
      }
      if (portal && req.method === 'GET' && ['/pilot/portal/contract.pdf','/pilot/portal/receipt.pdf'].includes(pathname)) {
        const documents=searchParams.getAll('document');
        const kind=pathname.endsWith('/receipt.pdf')?'receipt':'contract';
        const bytes=documents.length===1?await portal.contractPdf(sessionCookie(req,'__Host-nextos_portal_pilot'),requestPortalLink(req,searchParams),requestedPortalCycle(searchParams),documents[0],kind):null;
        if (!Buffer.isBuffer(bytes)) return reply(res,404,{error:'not_available'});
        res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
          'Content-Disposition':'attachment; filename="'+(kind==='receipt'?'comprovante-aceite.pdf':'contrato.pdf')+'"'});
        return res.end(bytes);
      }
      if (portal && req.method === 'GET' && pathname === '/pilot/portal/client.pdf') {
        const versions=searchParams.getAll('version');
        const bytes=versions.length<=1?await portal.clientPdf(sessionCookie(req,'__Host-nextos_portal_pilot'),requestPortalLink(req,searchParams),requestedPortalCycle(searchParams),versions[0]):null;
        if (!Buffer.isBuffer(bytes)) return reply(res,403,{error:'access_denied'});
        res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'private, no-store',
          'X-Content-Type-Options':'nosniff','Content-Disposition':'attachment; filename="roteiro-cliente.pdf"'});
        return res.end(bytes);
      }
      if (req.method === 'POST' && pathname === '/pilot/sign-in') {
        const payload=await readPayload(req);
        if (!payload) return reply(res,400,{error:'invalid_request'});
        const result=await service.signIn(payload.email,payload.password);
        if (result.outcome === 'busy') return reply(res,429,{error:'try_later'});
        if (result.outcome !== 'ok') return reply(res,401,{error:'invalid_credentials'});
        const former=sessionCookie(req);
        try { if (former) await service.signOut(former); }
        catch (err) { await service.signOut(result.token); throw err; }
        res.setHeader('Set-Cookie',cookieName+'='+result.token+attrs);
        return reply(res,200,{authenticated:true});
      }
      if (req.method === 'GET' && pathname === '/pilot/access') {
        const access=await service.getAccess(sessionCookie(req),searchParams.get('company'));
        if (!access) return reply(res,403,{error:'access_denied'});
        return reply(res,200,{ userId:access.userId, companyId:access.companyId, role:access.role });
      }
      if (req.method === 'POST' && pathname === '/pilot/sign-out') {
        await service.signOut(sessionCookie(req));
        res.setHeader('Set-Cookie',cookieName+'='+attrs+'; Max-Age=0');
        return reply(res,200,{authenticated:false});
      }
      return reply(res,404,{error:'not_found'});
    } catch {
      if (!res.headersSent) reply(res,500,{error:'pilot_unavailable'});
      else res.destroy();
    }
  };
}
