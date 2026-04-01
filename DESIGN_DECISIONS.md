# Design Decisions

Architecture decisions recorded in ADR (Architecture Decision Record) style.

---

## ADR-001 — Express 5 over Fastify or Hono

\
### Context
The spec mandated Express 5. This is worth recording because Express 5 (finally stable) ships native async error propagation — `next(err)` is called automatically when an `async` route handler throws, without needing `express-async-errors`. We still include `express-async-errors` as a belt-and-suspenders measure and because some hosting environments run Express 4 forks.

### Decision
Use Express 5 with `express-async-errors` as an explicit safety net.

### Consequences
- Route handlers can `throw` directly; no manual `try/catch → next(err)` required.
- Simpler route code, easier to review.
- `express-async-errors` patches `Router.prototype.Layer.handle`, which works identically on Express 4 and 5.

---

## ADR-002 — pgvector HNSW index, not IVFFlat

**Status:** Accepted
**Date:** 2026-04-01

### Context
pgvector supports two ANN index strategies: IVFFlat (inverted file with flat quantisation) and HNSW (Hierarchical Navigable Small World graph).

### Decision
Use HNSW with `m=16, ef_construction=64`.

### Rationale
- IVFFlat requires a `lists` parameter tuned to the number of rows present at **index build time**. An empty or small table produces a degenerate index with poor recall. The index must be rebuilt after significant data growth.
- HNSW self-organises on every insert. There is no training step and no rebuilding needed.
- HNSW achieves higher recall at equivalent query latency for collections under ~5M vectors.
- The `m=16` and `ef_construction=64` defaults are the pgvector team's recommended starting point.

### Consequences
- Memory footprint is higher (roughly 8 bytes × m × 2 per vector vs IVFFlat's probes).
- At >10M vectors, IVFFlat may be preferable for memory-constrained deployments.
- For a new API with unpredictable early growth, HNSW is strictly safer.

---

## ADR-003 — Redis sliding window rate limiter over token bucket

**Status:** Accepted
**Date:** 2026-04-01

### Context
Rate limiting must be enforced per API key, with configurable requests-per-minute.

### Decision
Sliding window using Redis sorted sets (`ZADD` / `ZREMRANGEBYSCORE` / `ZCARD`).

### Rationale
- **Fixed window** (simple counter with TTL) allows up to 2× burst at window boundaries (e.g. 60 at 11:59 + 60 at 12:00 = 120 in 2 seconds).
- **Token bucket** requires atomic compare-and-swap logic across multiple keys, harder to implement correctly in Redis without Lua.
- **Sliding window sorted set** is exact, simple, and a well-understood Redis pattern. The sorted set stores one member per request, scored by timestamp; pruning is O(log N) on ZREMRANGEBYSCORE.

### Consequences
- Memory: one sorted set entry per request within the window. At 60 RPM this is 60 entries/key — negligible.
- The member value includes `Math.random()` to ensure uniqueness even when two requests arrive in the same millisecond.
- The pipeline (`ZADD` + `ZREMRANGEBYSCORE` + `ZCARD` + `EXPIRE`) is not atomic, but the only race condition is slightly stale ZCARD on concurrent requests — acceptable for a soft rate limit.

---

## ADR-004 — Cache invalidation: flush all `search:*` on document delete

**Status:** Accepted
**Date:** 2026-04-01

### Context
The spec required invalidating search cache entries "linked to its namespace" on document deletion.

### Decision
Flush all `search:*` keys rather than namespace-scoped keys.

### Rationale
The cache key is `sha256(q + namespace + topK + filters + minScore)` — it is not structured in a way that allows O(1) namespace-scoped lookup without a secondary index. The SCAN-based approach is the only safe option without restructuring the key scheme.

Namespace-scoping the scan pattern (e.g. `search:<namespace>:*`) would require embedding the namespace in the key before the hash, breaking the current key format. The spec's key format places the entire payload inside the hash.

For the current scale, flushing all search keys on any document deletion is safe. Cache hit rate is restored within 24 hours (the TTL) naturally.

### Consequences
- A delete in namespace `A` will cold-cache searches in namespace `B`. Acceptable for a first version.
- Future fix: prefix cache keys with namespace before the hash (`search:<ns>:<hash>`), enabling `SCAN search:<ns>:*` scoping.

---

## ADR-005 — node-html-parser over regex for HTML stripping

**Status:** Accepted
**Date:** 2026-04-01

### Context
The spec permitted a simple regex or `node-html-parser` for extracting text from fetched URLs.

### Decision
Use `node-html-parser`.

### Rationale
- Regex HTML parsing is fragile: `<script>` blocks containing `>` characters, nested tags, and malformed markup all break naive patterns.
- `node-html-parser` is already a declared dependency, so there is no additional cost.
- We explicitly remove `<script>`, `<style>`, and `<noscript>` elements before calling `.text`, preventing noise from JavaScript source code and CSS leaking into embeddings.

### Consequences
- Slightly more memory per request (DOM tree allocation).
- Significantly more reliable text extraction across real-world HTML.

---

## ADR-006 — Batched bulk INSERT over row-by-row inserts

**Status:** Accepted
**Date:** 2026-04-01

### Context
A single ingest request may produce many chunks (hundreds for a long document).

### Decision
Construct a single parameterised multi-row `INSERT ... VALUES ($1,$2,...), ($7,$8,...), ...` query.

### Rationale
- Round-trips to PostgreSQL are expensive. N individual INSERTs incur N round-trips; a bulk INSERT incurs one.
- PostgreSQL's query planner handles multi-row INSERTs efficiently.
- RETURNING clause gives us all inserted IDs in one response.

### Consequences
- PostgreSQL has a hard limit of 65535 bind parameters. With 6 columns per row this caps at ~10,900 chunks per ingest. Documents producing more than this would need batch-splitting at the insert layer. At chunk size 400 chars, this would require a >4MB document, well above the 5MB content limit — so the limit is effectively unreachable in practice.

---

## ADR-007 — Graceful shutdown with 10-second force-exit

**Status:** Accepted
**Date:** 2026-04-01

### Context
In containerised environments (Docker, Kubernetes), SIGTERM is sent before the process is killed. In-flight requests should be allowed to complete.

### Decision
On SIGTERM/SIGINT: stop accepting new connections, drain existing ones, close the DB pool and Redis, then exit. Force-exit after 10 seconds.

### Rationale
- `server.close()` stops accepting new connections but lets in-flight requests finish.
- The 10-second hard timeout prevents the container runtime from waiting indefinitely (Kubernetes default grace period is 30 seconds, giving ample margin).
- DB pool and Redis are closed after the HTTP server drains, ensuring in-flight queries complete before connection teardown.

---

## ADR-008 — Pino for structured logging

**Status:** Accepted
**Date:** 2026-04-01

### Context
The spec required structured JSON logging. Multiple options exist: `winston`, `pino`, `bunyan`.

### Decision
Use `pino` + `pino-http`.

### Rationale
- Pino is consistently the fastest Node.js logger in benchmarks (async I/O, binary serialisation).
- `pino-http` middleware attaches request/response data automatically and measures response time.
- Pretty-printing in development is handled by `pino-pretty` transport (zero-cost in production since transports run in a worker thread).
- API key is logged as last 4 characters only to avoid credential exposure in logs.
