# Native company branding and issuer identity — isolated candidate

The original layout and receipt, proposal and script PDF clients now have native,
same-origin reads for canonical company identity. They use AppConfig's existing
`next_legal_contracting_party` record contract. The legal projection for proposals
keeps the original PropostaIA permission. Branding divulges legal fields only
when the account may read Financeiro or RoteiroGeracao; other staff receive name
and logo. The handler authenticates and looks up the exact company, audits
access, and has no configuration edit path.

A PostgreSQL schema stores exactly one reviewed projection per company. The
offline projection rejects duplicate, cross-company, missing and unsafe rows,
retains only the original public-to-authorized fields and never handles app
secrets. Reconcile each exact current AppConfig row ID or explicit verified
absence independently against the source; absence is never inferred by a 404 or
an empty filtered export. The additive import accepts only the reviewed isolated
database, never overwrites an existing differing row, and emits counts only.
Schema application and actual import require a reviewed owner connection on the
isolated candidate; never give the runtime row-write grants.

Default is off. With the schema and reconciled source present, the private
candidate may opt in via its `companyIdentityRead: true` setting. Runtime role
preflight requires the existing narrow SELECT and prohibits configuration
writes. Until opt-in, a missing projection, or an unavailable database, the
native service fails closed. An explicitly verified absence returns an empty
projection, matching the original handler. Restore the previous setting to roll
back; preserve the reviewed rows. No real import, provider call, readiness
promotion, proxy change or publication is part of this patch.
