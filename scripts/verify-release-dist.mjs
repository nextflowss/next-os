import assert from 'node:assert/strict';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// Public class group identifiers in tailwind-merge v3.5.0's default-config.ts.
// The previous scanner matched their last two prefix letters as a key prefix.
// Only exact quoted literals in the utils chunk are eligible; nothing else is exempt.
const maskNames = new Set([
  'linear-from-pos', 'linear-from-color', 'linear-to-color',
  'radial-from-pos', 'radial-from-color', 'radial-to-color',
  'conic-from-pos', 'conic-from-color', 'conic-to-color',
].map((suffix) => 'mask-image-' + suffix));
const secretPattern = /sk-[A-Za-z0-9_-]{20,}|-----BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY-----/g;

function inspect(text, file, verifiedDependency) {
  const findings = [];
  let allowed = 0;
  for (const match of text.matchAll(secretPattern)) {
    const offset = match.index;
    const end = offset + match[0].length;
    const start = offset - 2;
    const quote = text[start - 1];
    if (verifiedDependency && /^assets\/utils-[A-Za-z0-9_-]+\.js$/.test(file) &&
        (quote === '"' || quote === "'") && text[end] === quote &&
        maskNames.has(text.slice(start, end))) {
      allowed++;
      continue;
    }
    findings.push({ offset, length: match[0].length,
      kind: match[0].startsWith('sk-') ? 'api-key-pattern' : 'private-key-header' });
  }
  return { findings, allowed };
}

function selfTest() {
  const file = 'assets/utils-abc123.js';
  for (const name of maskNames) {
    for (const quote of ['"', "'"]) {
      const literal = quote + name + quote;
      assert.deepEqual(inspect(literal, file, true), { findings: [], allowed: 1 });
      assert.equal(inspect(literal, file, false).findings.length, 1);
      assert.equal(inspect(literal, 'assets/other.js', true).findings.length, 1);
      assert.equal(inspect(quote + name + '-extra' + quote, file, true).findings.length, 1);
      assert.equal(inspect(quote + 'prefix-' + name + quote, file, true).findings.length, 1);
      assert.equal(inspect(name, file, true).findings.length, 1);
    }
  }
  const fakeKey = 'sk-' + 'A'.repeat(32);
  const fakeProjectKey = 'sk-' + 'proj-' + 'B'.repeat(32);
  const fakePem = '-----BEGIN ' + 'PRIVATE KEY-----';
  const benign = JSON.stringify([...maskNames][0]);
  assert.equal(inspect(benign + ';' + fakeKey + ';' + fakeProjectKey + ';' + fakePem, file, true).findings.length, 3);
  assert.equal(inspect('ordinary JavaScript', file, true).findings.length, 0);
  console.log('Release secret scanner self-tests passed.');
}

function scan(root, directory, verifiedDependency) {
  let findings = 0;
  let allowed = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      const result = scan(root, path, verifiedDependency);
      findings += result.findings;
      allowed += result.allowed;
    } else if (entry.isFile()) {
      const file = relative(root, path).split('\\').join('/');
      const result = inspect(readFileSync(path, 'utf8'), file, verifiedDependency);
      allowed += result.allowed;
      findings += result.findings.length;
      for (const finding of result.findings) {
        // Never print matching text or surrounding content.
        console.error(JSON.stringify({ file, ...finding }));
      }
    } else {
      throw new Error('Unexpected non-regular entry in release directory');
    }
  }
  return { findings, allowed };
}

selfTest();
if (process.argv[2] !== '--self-test') {
  const root = resolve(process.argv[2] || 'dist');
  if (!lstatSync(root).isDirectory()) throw new Error('Invalid release directory');
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const installed = JSON.parse(readFileSync(new URL('../node_modules/tailwind-merge/package.json', import.meta.url), 'utf8'));
  const verifiedDependency = lock.packages?.['node_modules/tailwind-merge']?.version === '3.5.0' && installed.version === '3.5.0';
  const result = scan(root, root, verifiedDependency);
  console.log('Release scan: ' + result.findings + ' suspicious matches; ' + result.allowed + ' exact public class identifiers.');
  if (result.findings) process.exitCode = 1;
}
