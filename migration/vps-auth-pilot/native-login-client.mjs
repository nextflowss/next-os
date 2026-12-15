const requestOptions = { credentials: 'same-origin', cache: 'no-store', redirect: 'error' };

export async function checkNativeLoginSession({ transport = fetch, signal } = {}) {
  try {
    const r = await transport('/api/v1/staff/workspaces', { ...requestOptions, method: 'GET', signal });
    if (r.status !== 200) return false;
    return Array.isArray((await r.json())?.workspaces);
  } catch { return false; }
}

export async function nativePasswordLogin(email, password, { transport = fetch, signal } = {}) {
  if (typeof email !== 'string' || typeof password !== 'string') return 'invalid_input';
  const normalized = email.trim();
  if (!normalized || normalized.length > 254 || !password || new TextEncoder().encode(password).length > 256) return 'invalid_input';
  try {
    const r = await transport('/pilot/staff/login', {
      ...requestOptions, method: 'POST', signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalized, password }),
    });
    if (r.status === 401) return 'invalid_credentials';
    if (r.status === 429) return 'rate_limited';
    if (r.status === 200 && (await r.json())?.authenticated === true) return 'authenticated';
    return 'unavailable';
  } catch { return 'unavailable'; }
}
