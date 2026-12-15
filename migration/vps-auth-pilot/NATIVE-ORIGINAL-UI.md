# Original React interface — native compile bridge

This candidate compiles src/App.jsx and its existing page tree without the Base44 SDK/plugin.
The original AuthContext accepts the native cookie-session build flag; the old build retains
its original token path. The native facade sends only known operations to same-origin
authenticated routes. There is no generic entity API, fake success, remote SDK fallback,
legacy token persistence or new dependency. The original access policy is evaluated on the
server, against active ready companies and explicitly linked active profiles. Native
invitation/removal administration is not enabled. The separate login layout remains intact.

This is **not** a production-ready interface. The build does not register a PWA worker, copy
the public directory, mount SPA routes, or enable unsupported integrations and entity writes.
Original screens may still rely on unavailable operations. The original batch dialog and
contract/recurrence buttons still need explicit wiring to the new endpoints, plus browser
flow tests. Do not replace production routes with this preview. Readiness remains blocked
until functional parity and real-environment verification. No DNS, real data or VPS changes.

CI verifies original React compilation with a module-graph rejection of Base44 SDK/plugin,
facade errors and same-origin requests, legacy auth/gateway regressions and native SQL
session/workspace/profile isolation. Rollback is a candidate-branch revert only.
