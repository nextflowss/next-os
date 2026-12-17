const issuer = 'https://accounts.google.com';
const checkoutId = /^[a-f0-9]{32}$/;
const sessionId = /^cs_(?:test|live)_[A-Za-z0-9]{1,200}$/;
const activationHash = /^[a-f0-9]{64}$/;
const subject = /^[A-Za-z0-9_-]{1,255}$/;
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const valid = (value, pattern) => typeof value === 'string' && pattern.test(value);
const answer = (result, name) => result?.rows?.length === 1 && result.rows[0]?.[name] === true;

// Inject only into a separate, reviewed Google OIDC callback after signature,
// nonce, issuer, audience, time, email_verified and checkout state checks.
// The arguments are not an HTTP request body.
export function createNativeSalesEnrollment({pool}) {
  if (typeof pool?.query !== 'function') throw TypeError('Dedicated enrollment pool required');
  return async function redeem(verified) {
    if (!verified || !valid(verified.sessionId, sessionId) || !valid(verified.activationHash, activationHash)
        || verified.issuer !== issuer || !valid(verified.subject, subject) || !valid(verified.verifiedEmail, email)
        || verified.verifiedEmail.length > 254) return false;
    return answer(await pool.query(
      'SELECT nextos_sales.redeem_workspace_checkout($1,$2,$3,$4,$5) AS redeemed',
      [verified.sessionId, verified.activationHash, issuer, verified.subject, verified.verifiedEmail.toLowerCase()]
    ), 'redeemed');
  };
}

// Call only after the requesting buyer's receipt token was checked by the
// status API, or from another already-authorized backend service.
export function createNativeSalesProvisionedRead({pool}) {
  if (typeof pool?.query !== 'function') throw TypeError('Dedicated provisioned read pool required');
  return async function readProvisioned(id) {
    if (!valid(id, checkoutId)) return false;
    return answer(await pool.query('SELECT nextos_sales.workspace_provisioned($1) AS provisioned', [id]), 'provisioned');
  };
}

export function createNativeSalesActivationRead({pool}) {
  if (typeof pool?.query !== 'function') throw TypeError('Dedicated activation read pool required');
  return async function readActivationReady(id) {
    if (!valid(id, checkoutId)) return false;
    return answer(await pool.query('SELECT nextos_sales.workspace_activation_available($1) AS ready', [id]), 'ready');
  };
}
