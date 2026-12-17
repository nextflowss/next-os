# Native Agenda and Calendar queue
Baseline 7e3b54d: 600 legacy, 86 native and 128 targeted frontend tests, Chromium operational reads and worker role checks approved.
This candidate enables explicitly gated Agenda create/update/archive/restore via the original authorized command and original React agenda editing flow. The adapter validates required fields, dates and times, same-company links, active assigned staff, and the original access policy. Archive is soft, no physical local deletion. The calendar job and minimal command receipt commit with the canonical row; audit failure rolls everything back. A stable command ID prevents duplicate create and a changed intent conflicts. Revision-based coalescing queues the most recent desired state. No claim of live synchronization on local save. The original standalone agenda flow can still require an unsupported task create; no full task/contract/CRM mutation parity in this change.

Calendar consumer uses a separately approved non-primary tenant calendar, stored stable event binding, exact private tenant/agenda tags, provider GET confirmation, ETag preconditions, no invitation sending. Repeated create uses the reserved ID and recovers lost acknowledgement. Cancellation/archiving only removes a matching managed remote event; restore after confirmed cancellation creates a fresh event. Ambiguous duplicates, foreign tags, external attendees/recurrence/conferencing, changed destination, missing previously confirmed remote event or uncertain verification block or retry rather than silently overwrite. All provider writes recheck the local revision; an in-flight request may finish after a revision changes, then the latest pending job reconciles it. The worker never stores token data. Google docs: https://developers.google.com/workspace/calendar/api/v3/reference/events/insert and https://developers.google.com/workspace/calendar/api/guides/version-resources.

Synthetic provider fixtures only; no actual Calendar credentials or events. The Calendar worker still needs its explicit scoped role, credential resolver (Calendar scope), service/timer and destination reconciliation before live use. Gates default false; no production schema application or activation. No WhatsApp/Meta/OpenAI/push implementation in this patch. No full app lint/typecheck/browser mutation verification yet. Rollback by reverting candidate commit before production; preserve receipts/remote events, no automated destructive rollback. NO-GO for release until full parity and real data/provider checks.

Follow-up candidate: Calendar now has a dedicated role, separate OAuth
resolver, bounded tick runner, and inactive systemd service/timer templates.
See NATIVE-WORKER-SERVICES.md for schema order, credential separation and host
configuration prerequisites. No real credentials, provider traffic or
activation are introduced by these files.

## Destination checks at delivery time

The Calendar worker applies the same exact secondary-calendar ID policy as
the manual provider check before credential refresh. Literal primary and
personal-account e-mail targets are rejected, even if local review flags are
on. Each existing Events: list response must identify a Calendar collection
with [`accessRole`](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) `owner`; lost ownership blocks the job instead of
using writer access. The change adds no Google requests or scope. It does not
verify the human account's identity, and cannot revoke a request already sent.

The Drive worker likewise requires the exact configured company root to
still expose the app-private nextos_company_id marker, matching consent
preflight. An absent or different marker blocks before folder/permission
writes; it never retags objects, changes child folder compatibility or
publishes files. An unmarked legacy root requires separate, provider-verified
reconciliation. No gate, credential, existing queue or deployment is changed.
