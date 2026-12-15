// Operator-only preflight. Deliberately separate from the event-writing worker.
const base = 'https://www.googleapis.com/calendar/v3/users/me/calendarList/';
const fields = '?fields=id,primary,accessRole,deleted';
const validId = v => typeof v === 'string' && v !== 'primary' &&
  /^[A-Za-z0-9@._#%+~-]{1,300}$/.test(v);
const blocked = reason => ({ ok: false, reason });

export async function checkCalendarDestination({
  approvedId, expectedPrimaryId, accessToken, fetchImpl = globalThis.fetch
} = {}) {
  if (!validId(approvedId) || !validId(expectedPrimaryId) || approvedId === expectedPrimaryId ||
      typeof accessToken !== 'string' || !/^[!-~]{1,10000}$/.test(accessToken) ||
      typeof fetchImpl !== 'function') return blocked('INVALID_PREFLIGHT_INPUT');

  async function entry(id) {
    const response = await fetchImpl(base + encodeURIComponent(id) + fields, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + accessToken }
    });
    if (response.status === 401 || response.status === 403) {
      return { failure: 'METADATA_ACCESS_DENIED' };
    }
    if (response.status === 404) return { failure: 'CALENDAR_NOT_IN_LIST' };
    if (!response.ok) return { failure: 'METADATA_UNAVAILABLE' };
    const value = await response.json();
    return value && typeof value === 'object' && !Array.isArray(value) ?
      { value } : { failure: 'METADATA_UNAVAILABLE' };
  }

  try {
    const primary = await entry('primary');
    if (primary.failure) return blocked(primary.failure);
    if (primary.value.id !== expectedPrimaryId || primary.value.primary !== true ||
        (primary.value.deleted !== undefined && primary.value.deleted !== false)) {
      return blocked('WORKER_ACCOUNT_NOT_CONFIRMED');
    }

    const target = await entry(approvedId);
    if (target.failure) return blocked(target.failure);
    const { id, accessRole, primary: isPrimary, deleted } = target.value;
    if (id === primary.value.id || isPrimary === true) return blocked('PRIMARY_NOT_ALLOWED');
    if (id !== approvedId || (deleted !== undefined && deleted !== false) ||
        (isPrimary !== undefined && isPrimary !== false) ||
        !['owner', 'writer'].includes(accessRole)) {
      return blocked('SECONDARY_NOT_APPROVED_OR_WRITABLE');
    }
    return { ok: true, status: 'APPROVED_SECONDARY_WRITABLE' };
  } catch {
    // Provider response bodies, IDs and credentials are never included in output.
    return blocked('METADATA_UNAVAILABLE');
  }
}
