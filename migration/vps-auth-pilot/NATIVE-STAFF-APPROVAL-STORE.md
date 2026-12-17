# Protected first-access approval record (private QA only)

The approval adapter reads exact identity, company and opaque reference;
the database atomically claims the exact recipient, expiry and receipt.
The primary key locks each approval and the receipt is globally unique.
A consumed, expired, revoked, wrong-scope or reused receipt is denied.
No row stores the code, Google subject, e-mail, URL, or credentials.

Apply native-staff-approval-store.sql only to an isolated
nextos_migration_* database. Use a separate LOGIN NOINHERIT role named
nextos_app_staff_approval with no ownership, membership, elevated role
attributes, CREATE or TEMP, or direct table access. Review the database's
PUBLIC defaults before granting CONNECT, schema USAGE, and EXECUTE on the
two functions only. Keep the issuer pool and credentials separate from
this role. The runtime adapter checks its session/database/privilege binding.

The trusted private operator, not a web route and not the issuance role,
is responsible for registering a verified approval with the exact company
and identity, an already authenticated private channel referenced only by
an opaque recipient ID, and an absolute expiry no more than five minutes
away. No approval rows are created by migration or adapter. Preserve a
claimed approval even if the response is lost; the existing issuer revokes
unconfirmed invitations instead of assuming they were delivered.

This is NOT a delivery service. Do not wire to a terminal with captured
output, chat, email, URL, unauthenticated page or clipboard; there is no
secret result, public endpoint, new Google setting or service activation.
A real authenticated owner-only transport still must deliver strictly to
the separately verified opaque recipient. Google signature, issuer,
audience, nonce, PKCE and exact subject verification remain in the existing
callback. Release is not permitted on the strength of these tests.
