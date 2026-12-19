# Staff device proof of possession (private candidate)

This capability fills one prerequisite for the sealed first-access envelope:
a reviewed recipient device proves it can use the exact X25519 key bound to
its enrollment. It does not authenticate a person, create an approval by
itself, issue an invite, supply a verified user-facing channel, log in to
Google, or change readiness.

1. Establish the human's identity independently in the protected operator
   workflow and bind the exact company, existing staff identity, reviewed
   enrollment reference, device key SHA-256 SPKI fingerprint, canonical HTTPS
   origin, and ephemeral channel reference. The reference is a fresh 32-byte
   base64url value bound to that independently authenticated channel, not a
   recipient proof or session credential. The verifier must derive the scope
   from its own protected record and session, never trust fields supplied
   by the caller. The actual channel must authenticate both ends and avoid
   logging keys, proofs or private invitation payloads.
2. The verifier calls
   `createStaffDevicePossessionChallenge({verifiedScope,publicKey})`, where
   `publicKey` is the independently bound X25519 public KeyObject. Only
   `challenge` goes to the already authenticated channel. The recipient device
   loads its own X25519 private KeyObject locally, independently gets the exact
   expected scope from the same trusted workflow, and returns
   `answerStaffDevicePossessionChallenge({challenge,expectedScope,privateKey})`.
   Never use challenge fields alone as expected scope; a challenge relayed
   through an untrusted channel cannot prove identity.
3. Use the original verifier instance with
   `verifyOnce(proof,activeScope)`, where `activeScope` is recomputed from the
   still authorized session and current reviewed binding. Any success or
   failure consumes that verifier. Expiry is two minutes and `cancel()` is
   called on operator or session revocation. The result is an in-process
   boolean, not a bearer credential or public sign-in. Retain the verifier in
   the same process; restart, timeout, or interruption require a fresh
   reviewed challenge, not reusing a response. Only after successful proof
   and operator approval may the existing trusted approval writer record a
   brief enrollment authorization.

The ephemeral X25519, HKDF-SHA256 and HMAC proof is keyed to version, purpose,
scope, challenge ID, exact validity window, ephemeral key and random nonce.
It is not a signature or proof against the verifier. Standard Node crypto,
no new packages, no endpoint, no DB write or live provisioning is included.
The recipient's separate first-access invite and Google OIDC validation remain
mandatory. Short expiry and one-shot verification protect the in-process
candidate, not an unverified delivery channel.

Rollback: leave the capability unused; no migration or configuration
has been applied. Tests exercise actual Node crypto with synthetic scopes.
Device applications, approved provider sessions, real user verification and
VPS acceptance are separate gates.
