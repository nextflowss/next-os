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
