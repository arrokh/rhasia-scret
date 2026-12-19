# Keep API queries compatible with transaction pooling

- **Status:** Accepted
- **Date:** 2026-12-19
- **Related:** [CI and operational checks](../continuous-integration.md#database-provider-upgrades)

## Context

A PostgreSQL backend can serve successive transactions from different clients. A client-side cache can therefore remember a named statement absent on its next backend, or try to create one that already exists (26000 or 42P05). Direct PostgreSQL integration tests did not expose the production collision.

## Decision

Use the shared runtime pool configuration with pgx QueryExecModeExec and both statement and description caches disabled. Bind parameters; never interpolate SQL. Do not depend on named prepared statements, session-level locks, temporary state across transactions, or a specific backend. Use explicit transactions for operations that need affinity. Keep Sqitch on the direct administration connection.

Test concurrent clients against one PgBouncer transaction-mode backend without prepared-statement tracking. Retain direct PostgreSQL tests for repository behavior. Do not change the driver mode just because a particular provider can track prepared statements.

## Consequences

The driver infers parameter encoding from Go values. Pass JSON as text, binary columns as bytes and day counts as integers, not durations. Review new types and casts on upgrades. This trades statement reuse for predictable behavior without session affinity. PgBouncer is a compatibility fixture, not a replica of every provider's pooler, TLS or failover policy. Do not retry mutations to mask connection errors.
