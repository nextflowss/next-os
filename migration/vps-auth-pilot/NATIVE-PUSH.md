# Native Push registration candidate
Authenticated staff config, subscribe and unsubscribe have a native route.
Device credentials and endpoint are encrypted with a separate 32-byte key;
an HMAC lookup binds one endpoint to one company/identity, with a 20 active-device limit.
Only reviewed FCM, Mozilla and Apple HTTPS endpoints are accepted. Cross-user
or cross-company endpoint reassignment fails closed; explicit device recovery
and key rotation remain to be implemented. Device metadata is not persisted.
Configure operational.push with independent key and valid VAPID public key.
Apply native-push-schema.sql after operational schema. Grant SELECT on
push_gate/push_subscription, INSERT on subscription credential columns and
UPDATE only encrypted_subscription,nonce,auth_tag,active,disabled_at,last_seen_at.
Never grant gate changes or deletion. Gate defaults off. No live credentials
or provider traffic. The service worker handles generic privacy-safe push/click
events; production must serve it at the root and validate browser opt-in.
A sender with reviewed egress, VAPID private key, durable delivery receipts,
subscription recovery and real-device QA remains required. Portal subscriptions
and notification delivery are not implemented. The legacy handler initialization
and false unsubscribe success were fixed, without becoming a native dependency.

Click routing opens or focuses the authenticated staff app under `/os`, not
the public product page `/next-os`; client notifications remain under
`/portal`. Cache activation only retires versioned Next OS shell caches.
This does not register the worker in the independent build or enable delivery.
Review what the native build can cache before registering any root worker and
validate click, authentication redirect and idle/closed-app behavior on devices.

## Independent staff PWA
When nativeStaffAssets is supplied, the unified candidate serves a dedicated `/os/push-worker.js`
with `/os/` scope, no fetch or cache handler, and a staff manifest. The native sidebar
only offers opt-in/out after authenticated configuration reports enabled. Subscription
requires a user gesture, same-origin endpoint registration and confirmed server response.
Disabling updates the tenant binding; it does not remove a potentially shared browser
subscription. No automatic registration, no legacy root worker replacement, no real
VAPID secret, sender, portal Push or device proof. Keep gates off until delivery is ready.

The scoped staff worker and reviewed icons are bundled in `dist/native-static/` by
the native Vite build. Do not deploy the legacy root worker in place of this artifact.

The scoped control keeps device opt-out visible when the tenant enrollment gate
is closed, provided the native subscription registry is configured. Opening
the gate and delivering notifications remain separate concerns.


### Private recovery-only runtime

The optional `pushOptOut: true` setting in the isolated `nextos_migration_*`
private runtime restores authenticated opt-out for existing device records. It
is incompatible with Stripe sandbox. The launcher reads a protected
`key-push` credential (64 lowercase hex characters), checks that the existing
operational role can update the fields needed by this path and cannot
activate the gate, reassign subscriptions or delete them, and never enables enrollment even
if a reviewed database already has a true gate. No VAPID key, network request,
new database role or ACL grant is added. Use only the same separately managed
registry key that created the existing endpoint hashes; generating a replacement
key will not recover them. No record may be copied or exported to recover a lost key.

In a reviewed installation, add the credential using the existing systemd
credential convention via an opt-in private service override; do not change the
base service or the Docker credential mounts by default. Confirm same-origin
opt-out, wrong-identity no-op, repeated opt-out no-op, no enrollment and no
publication before approval. Disable the setting to revert the optional wiring;
preserve existing rows and audit records. This does not implement a delivery
worker or mark the full application ready.
