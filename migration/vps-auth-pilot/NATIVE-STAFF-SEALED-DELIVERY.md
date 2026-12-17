# Private QA: sealed delivery of first-access invites

This optional operator composition plugs the existing dedicated issuer and
take-once approval store into a recipient-key delivery adapter. An invite
is sealed with a fresh X25519 ephemeral key, HKDF-SHA256, and AES-256-GCM.
The receipt, approved recipient fingerprint, expiry, version and
ephemeral key are authenticated. Only ciphertext passes to the sink;
no invite, private key, e-mail or secret is returned or written to logs.

The approval reference is not an invitation. The recipient reference
must be the base64url SHA-256 of the independently preverified recipient
X25519 public key in DER SPKI form. Check custody/possession by a protected
operator step before registering that reference; holding a public key or
an e-mail address does not verify an owner. The resolver must return only
that independently approved key from a restricted source. The separate
recipient device retains the private key and uses approved non-recorded
software to open the envelope, without sharing the key or code.

Supply a private authenticated sink that enforces durable one-time writes
by the exact recipient fingerprint and receipt; it must return true only
for confirmed persistence and must not fall back to a public location,
chat, email, or captured terminal. This patch intentionally does not
supply a real recipient key, sink, database grant, route or sender.
The trusted issuer role must be independently reviewed (dedicated
nextos_app_staff_invitation_issuer, function-only and explicitly CONNECTed
to the same isolated nextos_migration_* DB, with PUBLIC defaults closed).
Do not install or enable this from a live request path or production
database. The operator must keep issuer, approval and recipient
capabilities separate.

## Recipient-side parser and opener (no delivery endpoint)

On the separately approved recipient device, the recipient application can
call `openPrivateStaffDelivery({packetJson, privateKey, expectedReceipt, consume})`
after reading from the authenticated sink and confirming the receipt. The key is
a local X25519 private KeyObject. The opener rejects the wrong key, wrong
receipt, malformed or changed packets, and expired invites. It passes the
authenticated bytes only to the supplied private consumer, clears its
temporary buffers, and returns only success or failure. The consumer must not
log, copy, persist or display those bytes on a recorded surface. Do not treat
sealed encryption as sender authentication or as replay protection. The
authenticated sink and the server's single-use redemption still enforce
those properties. No device application or operational sink is configured.

The Google OAuth callback remains unchanged. The holder must still sign
in through the genuine Google consent page and pass verified issuer,
signature, audience, PKCE, state/nonce and subject checks. This candidate
does not authorize principal access, provision any holder, prove a real
login, or change the publication decision.
