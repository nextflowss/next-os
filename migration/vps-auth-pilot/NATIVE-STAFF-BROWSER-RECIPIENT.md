# Private first-access browser (unmounted candidate)

The adapter holds a fresh non-exportable X25519 private CryptoKey in a
top-level HTTPS browser session. Only the public SPKI and fingerprint are
exported. It validates the reviewed scope, answers the two-minute device
challenge and opens one ciphertext envelope. The clear invitation goes only
to the existing same-origin Google first-access POST as bytes, never to a UI
field, return value, URL, storage, clipboard, or adapter log. Mutable
cleartext buffers are overwritten; the browser/network stack may make
temporary in-memory copies. No route or device/recipient is provisioned by
this change.

## Trusted operator UI contract

1. The reviewed process must supply independently authenticated
   `reviewedScope={origin,company,identity,reviewRef,channelRef}`, bound to
   this recipient's protected HTTPS session, from its own trusted records.
   Never interpolate arbitrary user input into HTML or use an incoming
   challenge, receipt URL/query, shared group, or self-assertion as scope.
   The page must exclude third-party scripts, recording/analytics and
   persistent caches; the server must not log POST bodies or credentials.
2. In the actual top-level page call
   `createBrowserStaffRecipientSession({reviewedScope})`. Hand only
   `device` to the protected operator channel. Give `answerOnce(challenge)`
   the reviewed challenge; it validates the ephemeral key, fingerprint,
   origin, company, identity, review and channel scope. The operator's
   separately trusted verifier must verify the returned proof and approve
   issuance. The caller should only treat the device's result as a proof,
   not as confirmation of a person's identity or successful login.
3. Receive the confirmed expected receipt from that same trusted workflow
   and call `takeAndStart(expectedReceipt)`. This sends an empty
   credentialed HTTPS POST to `/auth/first-access/envelope` on the pinned
   origin. The unmounted server handler must derive scope and receipt from
   the authenticated session, return only the bound original ciphertext,
   and consume it atomically. The browser never puts a receipt in this
   request's parameters or reads ciphertext from arbitrary files/text.
   It checks the exact trusted receipt, recipient, AES-GCM authentication,
   scope and expiry before POSTing the invitation to the existing first
   access endpoint.
4. On a successful result, call `continueToGoogle()` on a deliberate user
   action. It allows only the Google HTTPS OAuth authorize endpoint, once,
   while the short validity window is open. Success reports initiation,
   not Google identity proof. Use `cancel()` on unmount or revocation.
   Closing/reloading/canceling drops the local key. Lost or interrupted
   delivery requires operator reconciliation; do not interpret it as an
   unspent invitation or attempt capture in another browser.

Do not wire an unauthenticated bootstrap, same-domain arbitrary app scripts,
or a shared recipient credential. Real user identification/operator review,
protected same-origin session, verified TLS and Google callbacks, and
privileges/runtime acceptance remain deployment gates. No existing login
route was altered; rollback is leaving these optional files unmounted.

Validation commands:
- `node --test migration/vps-auth-pilot/native-staff-browser-recipient.test.mjs`
  uses real WebCrypto with synthetic scopes and controlled transport.
- `NEXTOS_QA_CHROME=<local-chromium> node migration/vps-auth-pilot/native-staff-browser-recipient-https-qa.mjs`
  uses real Chromium, top-level document, HTTPS loopback with a pinned
  fixture certificate, test-only protected cookie, device proof and
  ciphertext and byte-only POST. The Google URL is not navigated or
  contacted; this is not provider, production user, or VPS evidence.
