# Workspace OAuth route migration (candidate, off by default)

Keep the registered HTTPS callback `https://nextflowss.com/oauth/google/callback`
and the original Google OAuth client (“Next OS”). This is not Google sign-in at
`/auth/callback/google`. The branch implements a separate route with a dedicated
encrypted transient state store, PKCE, five-minute browser binding, single-use
callback, and a final same-origin confirmation by the original staff admin in
the same session and company (server-side SHA-256 session reference only, never the raw cookie). The cross-site return holds the exchange code
without sending it to the confirmation page. That generic page can render
without the Strict staff cookie; only its subsequent same-origin POST may use
the staff session and complete authorization. Consent asks only for `drive.file` and returns
through the fixed Google endpoint. Provider verification checks the expected
Google identity, quota and already reconciled folder/ACL before staging.

The optional runtime is **not enabled or configured** by this patch. Provide
a dedicated PostgreSQL role/connection to the isolated flow table, a separate
32-byte key from a server vault, and trusted server adapters for the staff
admin/gate, tenant target and encrypted pending credential deposit. The deposit
must recheck the admin/gate atomically and **not** replace or activate a live
credential. Do not wire it to the social session store; do not put any code,
secret, token, PDF or Google response in Git, logs or browser storage. Purge
expired transient state through controlled maintenance after authorizing its
role. The callback carries a code in the provider's registered redirect; exclude
query strings from access logs, analytics and error reporting on these routes.

First prove start/callback/confirmation under controlled resolution of the
original hostname, then real Google consent for the same account and a scoped
test folder. No change to Google app settings, DNS, shared proxy or production
is included. Route handoff requires separate checked deployment and rollback;
never forward arbitrary paths or co-route Google sign-in and Drive consent.
A callback test proves neither original UI media upload nor production readiness.

References: [Google web OAuth](https://developers.google.com/identity/protocols/oauth2/web-server),
[Drive about.get](https://developers.google.com/workspace/drive/api/reference/rest/v3/about/get).
