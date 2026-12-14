// Isolated pilot only. No listener, production routes or database are started here.
import { createServer } from 'node:http';
const COOKIE = '__Host-nextos_session';
const ATTRS = 'Path=/; HttpOnly; Secure; SameSite=Strict';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const COMPANY = /^[A-Za-z0-9_-]{1,120}$/;
const MAX_BODY = 4096;
const clearCookie = `${COOKIE}=; ${ATTRS}; Max-Age=0`;
function readToken(header = '') {
  const values = header.split(';').map(s => s.trim()).filter(s => s.startsWith(`${COOKIE}=`));
  if (values.length !== 1) return null;
  const token = values[0].slice(COOKIE.length + 1);
  return TOKEN.test(token) ? token : null;
}
function reply(res, status, body, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(JSON.stringify(body));
}
async function json(req) {
  if ((req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') throw 415;
  if (Number(req.headers['content-length']) > MAX_BODY) throw 413;
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY) throw 413;
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw 400; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw 400;
  return data;
}
export function createAuthHttpServer({ sessions, origin, now = Date.now, maxAttempts = 10 }) {
  const parsed = new URL(origin);
  if (parsed.protocol !== 'https:' || parsed.origin !== origin) throw new TypeError('Exact HTTPS origin required');
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) throw new TypeError('Invalid attempt limit');
  if (!['signIn', 'getAccess', 'signOut'].every(k => typeof sessions?.[k] === 'function')) throw new TypeError('Session service required');
  // One bounded global window, deliberately conservative in a single-process lab.
  // Must be replaced by a distributed, identity/IP-aware limiter before production.
  let windowStart = now(), attempts = 0;
  const allowAttempt = () => {
    const t = now();
    if (t - windowStart >= 60_000 || t < windowStart) { windowStart = t; attempts = 0; }
    return ++attempts <= maxAttempts;
  };
  return createServer({ requestTimeout: 10_000, headersTimeout: 5_000, maxHeaderSize: 8192 }, async (req, res) => {
    try {
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) return reply(res, 400, { error: 'invalid_request' });
      const url = new URL(req.url, origin);
      if (url.origin !== origin) return reply(res, 400, { error: 'invalid_request' });
      const path = url.pathname;
      const method = req.method;
      if (method === 'POST' && req.headers.origin !== origin) return reply(res, 403, { error: 'origin_denied' });
      const token = readToken(req.headers.cookie);
      if (method === 'POST' && path === '/auth/login' && !url.search) {
        if (!allowAttempt()) return reply(res, 429, { error: 'try_later' }, { 'Retry-After': '60' });
        const data = await json(req);
        if (typeof data.email !== 'string' || typeof data.password !== 'string') return reply(res, 400, { error: 'invalid_request' });
        const result = await sessions.signIn(data.email, data.password);
        if (result.outcome === 'busy') return reply(res, 429, { error: 'try_later' }, { 'Retry-After': '1' });
        if (result.outcome !== 'ok') return reply(res, 401, { error: 'invalid_credentials' });
        if (!TOKEN.test(result.token) || !Number.isFinite(result.expires) || result.expires <= now()) throw new Error('Invalid session result');
        if (token) await sessions.signOut(token);
        const maxAge = Math.min(28800, Math.max(0, Math.floor((result.expires - now()) / 1000)));
        return reply(res, 200, { authenticated: true, expires: result.expires },
          { 'Set-Cookie': `${COOKIE}=${result.token}; ${ATTRS}; Max-Age=${maxAge}` });
      }
      if (method === 'GET' && path === '/auth/session') {
        const ids = url.searchParams.getAll('companyId');
        if (ids.length !== 1 || !COMPANY.test(ids[0]) || [...url.searchParams.keys()].some(k => k !== 'companyId')) return reply(res, 400, { error: 'invalid_company' });
        if (!token) return reply(res, 401, { error: 'access_denied' });
        const access = await sessions.getAccess(token, ids[0]);
        if (!access || access.companyId !== ids[0]) return reply(res, 401, { error: 'access_denied' });
        return reply(res, 200, { userId: access.userId, companyId: access.companyId, role: access.role });
      }
      if (method === 'POST' && path === '/auth/logout' && !url.search) {
        if (token) await sessions.signOut(token);
        return reply(res, 200, { authenticated: false }, { 'Set-Cookie': clearCookie });
      }
      return reply(res, 404, { error: 'not_found' });
    } catch (error) {
      if (!res.headersSent) {
        const status = [400, 413, 415].includes(error) ? error : 500;
        reply(res, status, { error: status === 500 ? 'internal_error' : 'invalid_request' }, { Connection: 'close' });
      } else res.end();
    } finally { req.resume(); }
  });
}
