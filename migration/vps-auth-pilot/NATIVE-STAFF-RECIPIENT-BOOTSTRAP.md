# Recipient first-access bootstrap (unmounted, read-only)

An independently authenticated staff recipient can initialize the approved
browser-side possession ceremony without putting the trusted scope in a URL,
inline template, storage, clipboard, or user input. Only non-credential
scope metadata reaches the browser. The first-access approval, invite
issuance and activation flows are unchanged.

## Required owner-supplied boundary

The optional, unmounted candidate wrapper
`withPrivateStaffRecipientBootstrap(fallback, {authorizeBootstrap, origin})`
handles only the exact bootstrap path; its query variants are rejected.
Without an injected resolver it denies the bootstrap rather than passing
it to ordinary routes. All other paths retain the existing handler.
The prospective capability for
`createPrivateStaffRecipientBootstrapHttp({authorizeBootstrap, origin})` must
independently resolve the currently verified Google recipient session and
the active operator-reviewed existing Produção target. The server chooses
both records from its private, authenticated session context, never from
user-supplied parameters, email matching, the bootstrap response, or the
device proof. The request must already carry the separately approved
recipient session cookie. Use the production cookie policy appropriate to
that private channel; do not base this capability on an ordinary staff
login, an OAuth token or browser-provided Authorization bearer.

Return only the exact read-only trusted projection:
```
{verified: true, purpose: 'private_recipient_enrollment', role: 'producao',
 scope: {origin, company, identity, reviewRef, channelRef},
 authenticatedAtMs, expiresAtMs}
```
No token, handle, Google subject, recipient DB role, key, invite code,
approval receipt, entitlement, or cookie is serialized. The endpoint caps
the projection at five minutes from independently verified authentication;
earlier revocation must come from the owner-supplied resolver. It accepts
only the canonical host's HTTPS same-origin POST with zero body and gives
one generic denial otherwise. A successful response grants no privilege.

The origin is deployment configuration, not request input: default
`https://nextflowss.com`, or explicit `https://www.nextflowss.com`.
Configure the server and the restricted page with the same fixed origin;
the request host and origin and server-selected scope must match it
exactly. Neither forwarded headers nor a cookie's mere presence proves
identity. The wrapper can also accept a separate `authorizeEnvelopeRecipient`
capability to mount the ciphertext retrieval on the same configured origin.
Without that capability the exact envelope route stays closed. Both remain
unmounted in the runtime, and neither authorizer may infer approval from
bootstrap metadata alone.

The restricted same-origin page calls
`bootstrapBrowserStaffRecipientSession({origin, signal})` before generating device
public metadata. It creates the existing non-exportable X25519 session only
from that exact protected response. Page/identity review must still visibly
confirm the precise device public key and scope with the authenticated
operator before issuing the separate possession challenge. The in-memory
browser session cannot outlive the bootstrap lease; downstream endpoints
must still recheck live session/review/access independently. If no approved
recipient session exists, nothing is initialized. Platform superadmin uses
a separate review/bootstrap decision.

No browser page, routes in the active runtime, credential configuration,
operator write, SQL privilege, approved recipient session, Google login,
VPS task or publication is provided here. Do not mount without a reviewed
resolver, an isolated auth page, approved session cookies, and real
recipient and deployment evidence. Rollback is leaving the optional files
unused; there are no migrations.

Focused smoke: `node --test migration/vps-auth-pilot/native-staff-recipient-bootstrap.test.mjs`.
The synthetic authorized fixture exercises the HTTPS contract and real
WebCrypto only; it is not provider authentication or a production release.
