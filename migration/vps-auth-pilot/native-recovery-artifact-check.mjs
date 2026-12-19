import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const referenceLimit = 32_768;
const artifactLimit = 16 * 1024 ** 3;
const sha256 = /^[a-f0-9]{64}$/;
const commitId = /^[a-f0-9]{40}$/;
const flatName = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const exact = (value, keys) => value && typeof value === 'object' &&
  !Array.isArray(value) && Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const invalid = (code = 'REFERENCE_INVALID') => { throw new Error(code); };

function pinnedManifest(bytes, referenceDigest, releaseCommit) {
  if (typeof referenceDigest !== 'string' || !sha256.test(referenceDigest) ||
      referenceDigest.trim() !== referenceDigest || typeof releaseCommit !== 'string' ||
      !commitId.test(releaseCommit) || releaseCommit.trim() !== releaseCommit) invalid();
  if (hash(bytes) !== referenceDigest) invalid('REFERENCE_HASH_MISMATCH');
  let parsed;
  try { parsed = JSON.parse(bytes.toString('utf8')); } catch { invalid(); }
  if (!exact(parsed, ['version', 'releaseCommit', 'files']) || parsed.version !== 1 ||
      parsed.releaseCommit !== releaseCommit || !Array.isArray(parsed.files) ||
      parsed.files.length < 1 || parsed.files.length > 32) invalid();
  const names = new Set();
  for (const item of parsed.files) {
    if (!exact(item, ['name', 'bytes', 'sha256']) || typeof item.name !== 'string' ||
        item.name.trim() !== item.name || !flatName.test(item.name) || names.has(item.name.toLowerCase()) ||
        !Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > artifactLimit ||
        typeof item.sha256 !== 'string' || item.sha256.trim() !== item.sha256 || !sha256.test(item.sha256)) invalid();
    names.add(item.name.toLowerCase());
  }
  return parsed;
}

const cleanPath = value => typeof value === 'string' && isAbsolute(value) && resolve(value) === value;
async function checkedFile(path, task) {
  if (process.platform === 'win32' || !Number.isInteger(constants.O_NOFOLLOW) ||
      !Number.isInteger(constants.O_NONBLOCK)) invalid('UNSUPPORTED_PLATFORM');
  if (!cleanPath(path) || await realpath(path) !== path) invalid('UNSAFE_PATH');
  // O_NONBLOCK prevents a replaced FIFO from hanging the verifier before fstat.
  const f = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await f.stat({ bigint: true });
    if (!before.isFile() || before.nlink !== 1n) invalid('UNSAFE_PATH');
    const result = await task(f, before.size);
    const after = await f.stat({ bigint: true });
    const named = await lstat(path, { bigint: true });
    const stable = ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs', 'nlink'].every(
      key => before[key] === after[key] && before[key] === named[key]
    );
    if (!stable || !named.isFile()) invalid('FILE_CHANGED');
    return result;
  } finally { await f.close(); }
}

async function referenceBytes(path) {
  return checkedFile(path, async (f, bytes) => {
    if (bytes < 1n || bytes > BigInt(referenceLimit)) invalid();
    const data = Buffer.alloc(Number(bytes));
    // Do not read beyond the accepted reference bound, even if it grows.
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await f.read(data, offset, data.length - offset, offset);
      if (!bytesRead) invalid('FILE_CHANGED');
      offset += bytesRead;
    }
    return data;
  });
}

async function compareFile(dir, item) {
  try {
    return await checkedFile(join(dir, item.name), async (f, bytes) => {
      if (bytes !== BigInt(item.bytes)) return 'SIZE_MISMATCH';
      const buffer = Buffer.alloc(128 * 1024);
      const state = createHash('sha256');
      let offset = 0;
      while (offset < item.bytes) {
        const { bytesRead } = await f.read(buffer, 0, Math.min(buffer.length, item.bytes - offset), offset);
        if (!bytesRead) return 'SIZE_MISMATCH';
        state.update(buffer.subarray(0, bytesRead));
        offset += bytesRead;
      }
      return state.digest('hex') === item.sha256 ? 'MATCH' : 'HASH_MISMATCH';
    });
  } catch (error) {
    if (error?.code === 'ENOENT') return 'MISSING';
    if (error?.code === 'ELOOP' || error?.message === 'UNSAFE_PATH') return 'UNSAFE_PATH';
    if (error?.message === 'FILE_CHANGED') return 'FILE_CHANGED';
    return 'UNREADABLE';
  }
}

export async function verifyRecoveryArtifacts({ directory, reference, referenceDigest, releaseCommit }) {
  if (!cleanPath(directory) || await realpath(directory) !== directory ||
      !(await lstat(directory)).isDirectory()) invalid('UNSAFE_PATH');
  const pinned = pinnedManifest(await referenceBytes(reference), referenceDigest, releaseCommit);
  const checks = [];
  for (const item of pinned.files) checks.push(await compareFile(directory, item));
  return {
    version: 1, releaseCommit, referenceDigest, checks,
    bytesMatch: checks.every(value => value === 'MATCH'),
    restorationVerified: false, offsiteIndependenceVerified: false,
  };
}

async function main() {
  if (process.argv.length !== 6) invalid();
  const [, , directory, reference, referenceDigest, releaseCommit] = process.argv;
  const report = await verifyRecoveryArtifacts({ directory, reference, referenceDigest, releaseCommit });
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!report.bytesMatch) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    const safe = new Set(['REFERENCE_INVALID', 'REFERENCE_HASH_MISMATCH', 'UNSAFE_PATH',
      'FILE_CHANGED', 'UNSUPPORTED_PLATFORM']);
    process.stderr.write((safe.has(error?.message) ? error.message : 'RECOVERY_REFERENCE_UNREADABLE') + '\n');
    process.exitCode = 2;
  });
}
