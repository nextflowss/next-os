# Workspace OAuth route migration (candidate, off by default)

Keep the registered HTTPS callback `https://nextflowss.com/oauth/google/callback`
and the original Google OAuth client (“Next OS”). This is not Google sign-in at
`/auth/callback/google`. The branch implements a separate route with a dedicated
encrypted transient state store, PKCE, five-minute browser binding, single-use
callback, and a final same-origin confirmation by the original signed-in company administrator in
the same session and company (server-side SHA-256 session reference only, never the raw cookie). The cross-site return holds the exchange code
without sending it to the confirmation page. That generic page can render
without the Strict staff cookie; only its subsequent same-origin POST may use
the staff session and complete authorization. Consent asks only for `drive.file` and returns
through the fixed Google endpoint. Provider verification checks the expected
Google identity, quota and already reconciled folder/ACL before staging.

The optional runtime is **not enabled or configured** by this patch. Apply the
flow schema and then `native-drive-consent-vault.sql` in the isolated database.
Use distinct connections/roles and 32-byte keys for transient flow and pending
credential vault. Give the vault role only schema usage and execute on the two
named functions, not table reads or writes. Only a protected operator may set
the per-company gate and exact expected Google account, credential reference and
folder. The Google storage identity and root cannot be reused by another company.
Authorized team members use company storage within app permissions; ordinary
team members cannot connect or replace it. Workers must never fall back to an
operator’s personal account or credentials from another tenant. The native staff session, credential generation, current admin membership
and gate are checked again transactionally at deposit. Pending credential stays
encrypted and immutable, cannot overwrite a previous deposit, and is not read
by any worker or returned to the browser. Do not enable before verified recovery,
approved identity/target and an explicitly scoped protected workflow for activation.
Purge expired transient state through controlled maintenance. The callback query
string can contain the provider code: exclude query strings from access logs,
analytics and error reporting on these routes.

The candidate panel at `/os/config/google-drive` lets the signed-in company administrator
choose their workspace and start consent for that company when enabled. It does not
require the Drive account to be the Google sign-in identity. Staff entry
currently exposes Google or e-mail/password only, not Microsoft or Apple.
Each staff member uses their own identity; its invitation/provisioning is a
separate operation from Drive consent and never grants access by matching e-mail
alone.

First prove start/callback/confirmation under controlled resolution of the
original hostname, then real Google consent for the same account and a scoped
test folder. No change to Google app settings, DNS, shared proxy or production
is included. Route handoff requires separate checked deployment and rollback;
never forward arbitrary paths or co-route Google sign-in and Drive consent.
A callback test proves neither original UI media upload nor production readiness.

References: [Google web OAuth](https://developers.google.com/identity/protocols/oauth2/web-server),
[Drive about.get](https://developers.google.com/workspace/drive/api/reference/rest/v3/about/get).

## Platform administration boundary

The platform superadmin is a separate role from company administrator. Migration
must preserve the verified original global role without granting company Drive
consent merely by platform role or inheriting the owner's Google credentials.
Use explicit, current company administrator membership for Drive consent.
Company membership and an accepted, scoped invitation govern staff access, not
the company storage identity. Do not send real invitations from this candidate.
