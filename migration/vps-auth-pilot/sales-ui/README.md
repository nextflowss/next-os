# Native commercial frontend (candidate only)

Run `node --test migration/vps-auth-pilot/sales-ui/*.test.mjs` and build with
`node_modules/.bin/vite build --config migration/vps-auth-pilot/sales-ui/vite.config.mjs`.
No Stripe/provider operations, API keys or simulated entitlement at build.

Original sales components are shared with the legacy App through a separately
injected legacy adapter. The native standalone bundle refuses any Base44 module.
Serve the built index only for exact `GET/HEAD /next-os`, `/next-os/ativar`;
only the reviewed build's named assets under `/nextos-sales/assets/` and
byte-identical legal artifacts as `/next-os/privacidade.html` and
`/next-os/termos.html` (and existing extension-less equivalents if needed).
Do not claim `/`, use a SPA catch-all, serve source files, or copy a worker manifest.
HTML/activation uses no-store and no-referrer. Preserve the established font policy
for the existing Inter CSS reference; do not allow arbitrary script origins.
No private API, directory enumeration, or reverse proxy to Base44.

Start is POST `/api/v1/public/checkout/start` with the four reviewed form fields
and an in-memory UUIDv4 in `Idempotency-Key`. Edits/reset start a new intent.
Only an HTTPS URL on the exact Stripe Checkout host and path is navigated to.
Status is POST `/api/v1/public/checkout/status` with session and native fragment
token held only in memory. The return page immediately removes both parameters
from the URL; a reload requires reopening the original return link. Activation
becomes ready only on HTTP 200 and an explicit boolean `provisionado:true`,
which must mean durable identity/workspace provisioning on the backend.
Show the buyer Google CTA only when native status explicitly sets
`ativacaoDisponivel:true` and the buyer is not provisioned. The CTA POSTs the
same session/token to `/auth/checkout/google` with same-origin cookies; only
the Google authorization route, PKCE and the exact existing Next OS callback
are accepted. Authentication is separate from checkout. Network failures do
not activate the workspace or redirect.
Do not expose publicly until end-to-end sandbox verification and production
checkout, webhook, idempotency, provisioning and legal route gates pass.
