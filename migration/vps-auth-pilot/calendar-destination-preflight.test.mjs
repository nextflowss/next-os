import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCalendarDestination } from './calendar-destination-preflight.mjs';

const primary = { id: 'qa-owner@example.invalid', primary: true };
const secondary = { id: 'qa#calendar@group.calendar.google.com', accessRole: 'writer' };
const config = {
  approvedId: secondary.id, expectedPrimaryId: primary.id, accessToken: 'fixture-token'
};
async function check(responses, fields = {}) {
  const calls = [];
  const result = await checkCalendarDestination({ ...config, ...fields, fetchImpl: async (url, opts) => {
    calls.push([url, opts]);
    const item = responses.shift();
    if (item instanceof Error) throw item;
    return typeof item === 'number' ? new Response(null, { status: item }) : Response.json(item);
  } });
  return { result, calls };
}

test('confirms writable secondary using two fixed, read-only same-token requests', async () => {
  const { result, calls } = await check([primary, secondary]);
  assert.deepEqual(result, { ok: true, status: 'APPROVED_SECONDARY_WRITABLE' });
  assert.equal(calls.length, 2);
  for (const [index, [url, options]] of calls.entries()) {
    const id = index ? secondary.id : 'primary';
    assert.equal(url, 'https://www.googleapis.com/calendar/v3/users/me/calendarList/' +
      encodeURIComponent(id) + '?fields=id,primary,accessRole,deleted');
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer fixture-token');
  }
});

test('rejects primary explicitly or by returned canonical ID and rejects unapproved account', async () => {
  for (const approvedId of ['primary', primary.id, '../primary']) {
    const a = await check([], { approvedId });
    assert.equal(a.result.reason, 'INVALID_PREFLIGHT_INPUT');
    assert.equal(a.calls.length, 0);
  }
  assert.equal((await check([primary, { ...secondary, ...primary }])).result.reason, 'PRIMARY_NOT_ALLOWED');
  assert.equal((await check([primary, { ...secondary, primary: true }])).result.reason, 'PRIMARY_NOT_ALLOWED');
  const wrongAccount = await check([{ id: 'different@example.invalid', primary: true }]);
  assert.equal(wrongAccount.result.reason, 'WORKER_ACCOUNT_NOT_CONFIRMED');
  assert.equal(wrongAccount.calls.length, 1);
});

test('blocks reader, free-busy, removed, aliases and malformed metadata', async () => {
  for (const delta of [
    { accessRole: 'reader' }, { accessRole: 'freeBusyReader' }, { deleted: true },
    { id: 'other@example.invalid' }, { primary: 'false' }, { deleted: 'false' }
  ]) assert.deepEqual((await check([primary, { ...secondary, ...delta }])).result,
    { ok: false, reason: 'SECONDARY_NOT_APPROVED_OR_WRITABLE' });
});

test('fails closed on provider problems and never returns sensitive provider details', async () => {
  for (const [res, reason] of [
    [403, 'METADATA_ACCESS_DENIED'], [404, 'CALENDAR_NOT_IN_LIST'],
    [429, 'METADATA_UNAVAILABLE'], [new Error('fixture-sensitive-provider-detail'), 'METADATA_UNAVAILABLE']
  ]) assert.deepEqual((await check([primary, res])).result, { ok: false, reason });
});
