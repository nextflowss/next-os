import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { verifyRecoveryArtifacts } from './native-recovery-artifact-check.mjs';

const commit = 'a'.repeat(40);
const first = 'backup.cipher';
const second = 'backup-audit.cipher';
const hash = x => createHash('sha256').update(x).digest('hex');
async function fixture(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'nextos-recovery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'copies');
  await mkdir(directory);
  const reference = join(root, 'reviewed.json');
  const payload = Buffer.alloc(204_811, 33);
  const model = {
    version: 1, releaseCommit: commit, files: [
      { name: first, bytes: payload.length, sha256: hash(payload) },
      { name: second, bytes: 3, sha256: hash('xyz') },
    ],
  };
  const args = { directory, reference, referenceDigest: '', releaseCommit: commit };
  async function writeRef(obj = model) {
    const bytes = JSON.stringify(obj);
    await writeFile(reference, bytes);
    args.referenceDigest = hash(bytes);
  }
  await writeRef();
  await writeFile(join(directory, first), payload);
  await writeFile(join(directory, second), 'xyz');
  return { root, args, model, writeRef };
}

test('reads actual artifacts and labels the attestation as byte comparison, not restore', async t => {
  const { args } = await fixture(t);
  const r = await verifyRecoveryArtifacts(args);
  assert.deepEqual(r.checks, ['MATCH', 'MATCH']);
  assert.equal(r.bytesMatch, true);
  assert.equal(r.restorationVerified, false);
  assert.equal(r.offsiteIndependenceVerified, false);
  assert.doesNotMatch(JSON.stringify(r), /backup.cipher|copies|reviewed/);
});

test('mistampered, truncated and absent files cannot pass', async t => {
  const { args } = await fixture(t);
  await writeFile(join(args.directory, second), 'xy!');
  assert.deepEqual((await verifyRecoveryArtifacts(args)).checks, ['MATCH', 'HASH_MISMATCH']);
  await writeFile(join(args.directory, second), 'xy');
  assert.deepEqual((await verifyRecoveryArtifacts(args)).checks, ['MATCH', 'SIZE_MISMATCH']);
  await rm(join(args.directory, second));
  const missing = await verifyRecoveryArtifacts(args);
  assert.deepEqual(missing.checks, ['MATCH', 'MISSING']);
  assert.equal(missing.bytesMatch, false);
});

test('a replacement reference cannot self-approve, and release must match exactly', async t => {
  const { args, model, writeRef } = await fixture(t);
  const pinned = { ...args };
  await writeRef({ ...model, files: [model.files[0]] });
  await assert.rejects(verifyRecoveryArtifacts(pinned), /REFERENCE_HASH_MISMATCH/);
  await assert.rejects(verifyRecoveryArtifacts({ ...args, releaseCommit: 'b'.repeat(40) }), /REFERENCE_INVALID/);
  await assert.rejects(verifyRecoveryArtifacts({ ...args, referenceDigest: args.referenceDigest + '\n' }), /REFERENCE_INVALID/);
});

test('only exact, bounded, flat, unambiguous manifests are accepted', async t => {
  const { args, model, writeRef } = await fixture(t);
  const item = model.files[0];
  for (const candidate of [
    { ...model, files: [] },
    { ...model, comment: 'not allowed' },
    { ...model, version: 2 },
    { ...model, files: [{ ...item, name: '../backup.cipher' }] },
    { ...model, files: [{ ...item, name: 'x\\backup.cipher' }] },
    { ...model, files: [{ ...item, name: 'backup.cipher\n' }] },
    { ...model, files: [item, { ...item, name: 'BACKUP.CIPHER' }] },
    { ...model, files: [{ ...item, bytes: 17 * 1024 ** 3 }] }
  ]) {
    await writeRef(candidate);
    await assert.rejects(verifyRecoveryArtifacts(args), /REFERENCE_INVALID/);
  }
});

test('even exact bytes through link indirection cannot pass', async t => {
  const { root, args } = await fixture(t);
  const exterior = join(root, 'another-cipher');
  const target = join(args.directory, second);
  await writeFile(exterior, 'xyz');
  await rm(target);
  await symlink(exterior, target);
  assert.deepEqual((await verifyRecoveryArtifacts(args)).checks, ['MATCH', 'UNSAFE_PATH']);
  await rm(target);
  await link(exterior, target);
  assert.deepEqual((await verifyRecoveryArtifacts(args)).checks, ['MATCH', 'UNSAFE_PATH']);
  await symlink(args.directory, join(root, 'indirect'));
  await assert.rejects(verifyRecoveryArtifacts({ ...args, directory: join(root, 'indirect') }), /UNSAFE_PATH/);
  await symlink(args.reference, join(root, 'new-ref.json'));
  await assert.rejects(verifyRecoveryArtifacts({ ...args, reference: join(root, 'new-ref.json') }), /UNSAFE_PATH/);
});

test('oversized reference is rejected before reading the listed files', async t => {
  const { args, model, writeRef } = await fixture(t);
  await writeRef({ ...model, padding: 'x'.repeat(32_768) });
  await assert.rejects(verifyRecoveryArtifacts(args), /REFERENCE_INVALID/);
});
