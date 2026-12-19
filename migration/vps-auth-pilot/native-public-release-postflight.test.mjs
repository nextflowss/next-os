import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { validatePublicReleaseManifest, verifyPublicRelease } from './native-public-release-postflight.mjs';

const assets = [
  ['/nextos-ui/assets/site-abc.js', 'console.log("release");', 'text/javascript; charset=utf-8'],
  ['/nextos-ui/assets/site-abc.css', ':root { color-scheme: dark; }', 'text/css'],
];
const manifest = { commit: 'a'.repeat(40), readiness: 'closed',
  assets: assets.map(([path, body]) => ({ path, sha256: createHash('sha256').update(body).digest('hex') })) };
const response = (status, type, body = 'example', other = {}) =>
  new Response(body, { status, headers: { 'content-type': type, ...other } });
const fixture = (override = {}) => async (url, options) => {
  const u = new URL(url);
  assert.equal(u.origin, 'https://www.nextflowss.com');
  assert.equal(options.redirect, 'manual');
  assert.equal(options.credentials, 'omit');
  if (override[u.pathname]) return override[u.pathname]();
  if (u.pathname === '/entrar') return response(200, 'text/html; charset=utf-8');
  if (u.pathname === '/os') return response(303, 'text/html', '', { location: '/entrar' });
  if (u.pathname === '/health/ready') return response(404, 'text/plain');
  const asset = assets.find(([path]) => path === u.pathname);
  assert.ok(asset);
  return response(200, asset[2], asset[1]);
};

test('compares exact JS/CSS bytes, no auth or redirects followed; closed ingress is explicit', async () => {
  const report = await verifyPublicRelease(manifest, fixture());
  assert.equal(report.passed, true);
  assert.deepEqual(report.checks.map(x => x.status), [200, 303, 404, 200, 200]);
});

test('rejects untrusted input and duplicate, ambiguous, or missing asset names', () => {
  for (const path of ['//foo.test/path.js', '/nextos-ui/assets/foo.js?b=1',
    '/nextos-ui/assets/../foo.js', '/nextos-ui/assets/foo.js\n']) {
    assert.throws(() => validatePublicReleaseManifest({
      ...manifest, assets: [{ ...manifest.assets[0], path }, manifest.assets[1]]
    }), /MANIFEST/);
  }
  assert.throws(() => validatePublicReleaseManifest({ ...manifest, readiness: 'constructor' }), /MANIFEST/);
  assert.throws(() => validatePublicReleaseManifest({ ...manifest, assets: [manifest.assets[0], manifest.assets[0]] }), /MANIFEST/);
  assert.throws(() => validatePublicReleaseManifest({ ...manifest, origin: 'https://example.org' }), /MANIFEST/);
});

test('a stale or mislabeled asset and login fallback HTML cannot pass the artifact check', async () => {
  const old = await verifyPublicRelease(manifest, fixture({
    [assets[0][0]]: () => response(200, assets[0][2], 'old asset'),
    [assets[1][0]]: () => response(200, 'text/html', assets[1][1])
  }));
  assert.equal(old.passed, false);
  assert.deepEqual(old.checks.slice(-2).map(x => x.passed), [false, false]);
});

test('staff redirect must target the canonical login, not a login loop or an external URL', async () => {
  for (const location of ['/os', 'https://nextflowss.com/entrar', 'https://example.net/entrar', '/entrar?next=/os']) {
    const report = await verifyPublicRelease(manifest, fixture({
      '/os': () => response(303, 'text/html', '', { location })
    }));
    assert.equal(report.checks[1].passed, false);
  }
});

test('closed and ready are distinct and cannot pass each other’s expected result', async () => {
  assert.equal((await verifyPublicRelease({ ...manifest, readiness: 'ready' }, fixture())).passed, false);
  const readyEndpoint = fixture({ '/health/ready': () => response(200, 'application/json', '{"status":"ready"}', { 'cache-control': 'no-store' }) });
  assert.equal((await verifyPublicRelease(manifest, readyEndpoint)).passed, false);
  assert.equal((await verifyPublicRelease({ ...manifest, readiness: 'ready' }, fixture({
    '/health/ready': () => response(200, 'text/html')
  }))).passed, false);
  assert.equal((await verifyPublicRelease({ ...manifest, readiness: 'ready' }, fixture({
    '/health/ready': () => response(200, 'application/json', '{"status":"ready"}')
  }))).passed, false);
  assert.equal((await verifyPublicRelease({ ...manifest, readiness: 'ready' }, readyEndpoint)).passed, true);
  assert.equal((await verifyPublicRelease(manifest, fixture({
    '/health/ready': () => response(503, 'application/json', '{"status":"unavailable"}', { 'cache-control': 'no-store' })
  }))).passed, true);
});

test('large or session-bearing asset responses fail, and transport details stay out of the report', async () => {
  const failed = await verifyPublicRelease(manifest, fixture({
    '/entrar': () => { throw Error('sensitive transport detail'); },
    [assets[0][0]]: () => response(200, assets[0][2], assets[0][1], { 'content-length': '10000000' }),
    [assets[1][0]]: () => response(200, assets[1][2], assets[1][1], { 'set-cookie': 'secret=do-not-log' }),
  }));
  assert.equal(failed.passed, false);
  assert.deepEqual(failed.checks.map(x => x.passed), [false, true, true, false, false]);
  assert.doesNotMatch(JSON.stringify(failed), /sensitive transport detail|do-not-log/);
});

test('streamed assets are limited even without Content-Length', async () => {
  const tooLong = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(4 * 1024 * 1024));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    }
  });
  const report = await verifyPublicRelease(manifest, fixture({
    [assets[0][0]]: () => new Response(tooLong, { headers: { 'content-type': assets[0][2] } })
  }));
  assert.equal(report.checks[3].passed, false);
});
