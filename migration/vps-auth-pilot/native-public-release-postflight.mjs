import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const origin = 'https://www.nextflowss.com';
const assetPath = /^\/nextos-ui\/assets\/[a-zA-Z0-9_-]{1,100}\.(?:js|css)$/;
const hex = /^[a-f0-9]{64}$/;
const maxBytes = 4 * 1024 * 1024;
const readinessModes = new Set(['closed', 'ready']);
const abort = () => { throw Error('NEXTOS_POSTFLIGHT_MANIFEST_INVALID'); };
const own = (x, k) => Object.prototype.hasOwnProperty.call(x, k);
const exact = (x, keys) => x && typeof x === 'object' && !Array.isArray(x) &&
  Object.keys(x).length === keys.length && keys.every(k => own(x, k));

export function validatePublicReleaseManifest(x) {
  if (!exact(x, ['commit', 'readiness', 'assets']) ||
    typeof x.commit !== 'string' || !/^[a-f0-9]{40}$/.test(x.commit) ||
    !readinessModes.has(x.readiness) || !Array.isArray(x.assets) ||
    x.assets.length < 2 || x.assets.length > 12) abort();
  const seen = new Set();
  for (const item of x.assets) {
    if (!exact(item, ['path', 'sha256']) || typeof item.path !== 'string' ||
      typeof item.sha256 !== 'string' || seen.has(item.path) ||
      !assetPath.test(item.path) || item.path.trim() !== item.path || !hex.test(item.sha256)) abort();
    seen.add(item.path);
  }
  if (![...seen].some(p => p.endsWith('.js')) || ![...seen].some(p => p.endsWith('.css'))) abort();
  return { commit: x.commit, readiness: x.readiness, assets: x.assets.map(item => ({ ...item })) };
}

async function readReadiness(response) {
  if (!/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '') ||
    !/\bno-store\b/i.test(response.headers.get('cache-control') ?? '') ||
    response.headers.has('set-cookie') || !response.body) return null;
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

async function digest(response) {
  const declared = response.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) {
    await response.body?.cancel();
    return null;
  }
  if (!response.body) return null;
  const reader = response.body.getReader();
  const hash = createHash('sha256');
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) { await reader.cancel(); return null; }
      hash.update(value);
    }
  } finally { reader.releaseLock(); }
  return length ? hash.digest('hex') : null;
}

export async function verifyPublicRelease(manifest, request = fetch) {
  const expected = validatePublicReleaseManifest(manifest);
  const checks = [];
  const get = (path, method) => request(origin + path, {
    method, redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(7500),
    headers: { 'Cache-Control': 'no-cache' }
  });
  const inspect = async (name, path, method, verify) => {
    try {
      const response = await get(path, method);
      const passed = await verify(response);
      await response.body?.cancel();
      checks.push({ name, status: response.status, passed });
    } catch {
      // Do not record provider bodies, cookies, or exception details.
      checks.push({ name, status: null, passed: false });
    }
  };
  await inspect('login', '/entrar', 'GET', r => r.status === 200 &&
    /^text\/html(?:;|$)/i.test(r.headers.get('content-type') ?? ''));
  await inspect('staff_redirect', '/os', 'GET', r => {
    if (![302, 303, 307, 308].includes(r.status)) return false;
    const location = r.headers.get('location');
    if (!location) return false;
    const target = new URL(location, origin);
    return target.origin === origin && !target.username && !target.password &&
      target.pathname === '/entrar' && !target.search && !target.hash;
  });
  await inspect('readiness', '/health/ready', 'GET', async r => {
    if (expected.readiness === 'closed' && r.status === 404) return true;
    const ready = expected.readiness === 'ready';
    if (r.status !== (ready ? 200 : 503)) return false;
    const payload = await readReadiness(r);
    return exact(payload, ['status']) && payload.status === (ready ? 'ready' : 'unavailable');
  });
  for (const item of expected.assets) {
    await inspect(item.path, item.path, 'GET', async r => {
      const type = r.headers.get('content-type') ?? '';
      const validType = item.path.endsWith('.css') ? /^text\/css(?:;|$)/i :
        /^(?:text|application)\/(?:javascript|ecmascript)(?:;|$)/i;
      if (r.status !== 200 || !validType.test(type) || r.headers.has('set-cookie')) return false;
      return await digest(r) === item.sha256;
    });
  }
  return { commitExpected: expected.commit, readinessExpected: expected.readiness,
    checks, passed: checks.every(x => x.passed) };
}

async function main() {
  if (process.argv.length !== 3) throw Error('usage: node native-public-release-postflight.mjs APPROVED_MANIFEST.json');
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw Error('NEXTOS_TLS_VERIFICATION_REQUIRED');
  const report = await verifyPublicRelease(JSON.parse(await readFile(process.argv[2], 'utf8')));
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!report.passed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { process.stderr.write('Postflight input or TLS configuration invalid.\n'); process.exitCode = 2; });
}
