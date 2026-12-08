# SECURITY REVIEW (T10.2)

Date: 2026-11-11. Scope: repo state at this commit, against PRD §15 and CLAUDE.md rules.
This review makes NO claim of legal compliance (OPEN-12 requires legal counsel).

## Findings (ranked)

| ID | Severity | Finding | Status |
|----|----------|---------|--------|
| SEC-01 | HIGH | Android `usesCleartextTraffic="true"` would have shipped to release builds | **FIXED**: manifest now uses `networkSecurityConfig`; cleartext only for `10.0.2.2` in the debug overlay; release = TLS only |
| SEC-02 | HIGH | Admin bearer token compared with `==` (timing side channel) | **FIXED**: `hmac.compare_digest` |
| SEC-03 | HIGH | No dedicated secrets strategy yet | MITIGATED: all secrets from env (`AI_LANG_AUTH_SECRET`, `DATABASE_URL`, `ADMIN_API_TOKEN`, `AI_PROVIDER_API_KEY`); `.gitignore` blocks `.env*` and key files; production MUST use a secret manager (runbook §4) |
| SEC-04 | MEDIUM | No rate limiting / throttling on auth or sync endpoints | OPEN: add at reverse proxy (recommended) or app layer before pilot; SLOs pending OPEN-13 |
| SEC-05 | MEDIUM | Job `error` stores exception type only (good), but handler exceptions could embed payload text via chained messages in future code | MONITORED: golden-style test asserts token leakage into `job.error` is absent |
| SEC-06 | MEDIUM | MFA for admins absent (phase-1 API token only) | OPEN (PRD §12.1): required before real admin usage; token rotation manual |
| SEC-07 | LOW | `learner_item_state.successes_by_day` stored as JSON dates (string) | OK for MVP; typed migration when FSRS arrives |
| SEC-08 | LOW | Audit log is append-only but not tamper-evident | OPEN: hash-chain or DB-level WORM if required by legal review |
| SEC-09 | LOW | Session token TTL fixed at 14 days; no revocation list | OPEN: add server-side revocation if OPEN-03 (account recovery) demands it |

## Verified invariants (with tests)
- Google-only login enforced at schema (`CHECK provider='google'`), API (403 for
  every other provider), and verifier level.
- Identity = provider `sub`; email informational only; scrubbed on deletion.
- No AI keys anywhere in the Android app or repo; provider calls backend-only.
- Logs/tokens: no logging interceptors on the Android client; backend errors
  store exception TYPE only.
- Shared content library holds no learner identifiers (static + runtime tests).
- Replay of sync batches / lesson completions is idempotent (client UUID keys).

## Data protection (PRD §15)
- Account deletion: in-app capable endpoint (`DELETE /v1/account`) — soft delete +
  PII scrub; Android wiring included on the roadmap screen.
- Data export: `GET /v1/account/export` (JSON of all learner data).
- Audio/transcript retention: **OPEN-12** — no audio recording is implemented yet;
  when it lands, retention policy must be decided FIRST.

## Before pilot (must-do, human)
1. TLS + real domain for backend; no cleartext in production (SEC-01 verified by release build).
2. Rate limiting (SEC-04) and admin MFA (SEC-06).
3. Legal review of privacy text (OPEN-12) — agent cannot clear this.
