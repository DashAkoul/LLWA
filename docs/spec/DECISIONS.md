# DECISIONS (ADR log)

Status: ACCEPTED (decided by product owner) | PROPOSED (agent proposal awaiting approval) | OPEN (needs human)
Rule for agents: never turn an OPEN/PROPOSED item into code that is hard to change. Build behind an interface.

## ACCEPTED
- D-01 Target users: adults needing fast functional English. Tracks A (travel/conversation) and B (technical video + docs). (Updated by D-12: the learner defines their own endpoint; tracks A/B are quick-start presets.)
- D-02 Market: Iran. Platform: Android only. Distribution: Cafe Bazaar and Myket.
- D-03 Login: Google only. Identity key = provider `sub`.
- D-04 Payments: in-app billing via Iranian markets (capabilities per market must be verified against current docs: OPEN-05).
- D-05 v1 languages: target English; UI + source Persian. Architecture multi-language from day one.
- D-06 Planning hierarchy: Endpoint → Stations (fixed at signup, immutable after lock) → Steps (on station entry) → Cycles (on step entry) → Lessons (rolling buffer).
- D-07 Roadmap is a DRAFT until the end of cycle 1, then LOCKED (v1.0, one re-baseline).
- D-08 Repeated failure default: extend time via remediation cycles.
- D-09 Completion of day 6 and day 7 is mandatory; day 7 is ungraded and short.
- D-10 "Learning day" = lesson completion; two clocks (curriculum vs real time for SRS).
- D-11 Teaching method chosen from research evidence; weak-evidence items go to A/B tests (PRD §9).
- D-12 Learner-defined goal replaces fixed tracks (resolves OPEN-01 part 1; decided by product owner).
  - Context: Tracks A/B were examples, not product structure.
  - Decision: The learner defines their own endpoint (goal) during onboarding.
            Tracks A/B remain as quick-start presets, not separate products.
  - Consequences: onboarding (T4.2), roadmap creation (T7.1), and placement (T4.3)
            must start from a free-form learner goal mapped onto goal-archetype
            templates; path templates still need an English-teaching expert (OPEN-01 part 2 stays OPEN).
  - Decided by / date: product owner, this conversation.

- D-13 (ADR-001) Tech stack (accepted; originally proposed as P-01):
  - Android: Kotlin, Jetpack Compose, Room (offline), WorkManager, Hilt, Retrofit/OkHttp.
  - Backend: Python 3.12, FastAPI, SQLAlchemy 2 + Alembic, PostgreSQL, Pydantic (also for LLM JSON-schema validation), Redis + a job queue.
  - Admin panel: minimal in phase 1 (config + read-only dashboards); React+TypeScript later.
  - Dev environment: Docker Compose.
  - Notes: Android Gradle scaffolding is created at T8.1 (`android/` placeholder until
    then); job-queue library (Celery vs arq) decided at T5.2 behind the worker interface;
    config loader is pydantic over `config/parameters.yaml` (T1.2), DB-backed versioned
    parameters arrive with the admin panel (T9.1).
  - Accepted by / date: product owner (delegated autonomous execution, this conversation).

- D-14 Infra pivot: Cloudflare (Workers) + Supabase Postgres:
  - Context: product owner wants the backend on Cloudflare and the database on
    Supabase (managed Postgres), with the admin panel on Cloudflare Pages.
  - Decision: phased migration. Phase 1: schema DDL exported for Supabase
    (`backend/supabase/schema.sql`, auto-generated from the same SQLAlchemy
    models — single source of truth), edge API Worker (`worker/`) mirroring
    edge-critical endpoints first (health, user lookup, subscription grant),
    Python FastAPI remains the reference implementation. Phase 2 (later):
    admin panel on Cloudflare Pages calling the Worker's `/admin/*` endpoints.
  - Consequences: same schema in both places (regenerate DDL after every model
    change via `scripts/export_schema.py`); secrets via `wrangler secret put`;
    trial user is DB-seeded so activating Google login later needs no change.
  - Decided by / date: product owner, this conversation.

## PROPOSED (agent/author proposals — approve or change)
- P-02 Initial parameter values: see `config/parameters.yaml` (all hypotheses; calibrate with pilot data).
- P-03 (OPEN-01 part 2, interim) Goal-archetype templates: agent drafts free-form
  learner-goal → structured endpoint mappings (goal archetypes) as PROPOSED
  templates pending review by an English-teaching expert. Not framework-final;
  build behind the path-template loader interface (T6.1).
- P-05 (ADR-001 deviation, phase 1) Manual DI instead of Hilt in the Android app:
  a simple AppContainer object for build reliability while no local Android
  toolchain exists (CI-only verification). Swap to Hilt before phase 2;
  interface boundaries (repositories) stay identical.
- P-06 (MVP-1 evaluation build, decided by product owner): login and payments
  are OUT of the first evaluation build. Dev gate ENABLE_DEV_LOGIN=1 provides a
  shared trial user (unlimited) and the bundled admin initial password
  (Ailang-Admin-2026!, dev-only). Both are inert when the flag is off —
  production keeps Google-only auth (invariant 16) and env-based admin secrets.
- P-04 (OPEN-06, interim) AI provider default behind the adapter interface: implement
  against an OpenAI-compatible chat/completions adapter as the default candidate,
  hosted in a region reachable from Iran; final provider, hosting location and budget
  cap are decided by the T0.4 spike. Tests and CI use a fake provider (no real calls).

## OPEN (human must decide)
- OPEN-01 PART 1 RESOLVED by D-12 (learner-defined goal; A/B are quick-start presets).
  PART 2 STILL OPEN: who authors/reviews the final goal-archetype templates
  (needs an English-teaching expert). Interim: agent-drafted per P-03.
  Owner of decision: product owner + expert.
- OPEN-02 Minimum age (proposal: 18, self-declared) and age-gate UX.
- OPEN-03 Account recovery when Google access is lost; no email-based auto-merge.
- OPEN-04 Item inventory source: which frequency list / own corpus; licensing.
- OPEN-05 Cafe Bazaar / Myket billing capabilities: max subscription duration, auto-renew, promo offers, refunds; final package structure; prices and currency.
- OPEN-06 AI provider(s) and hosting location given access from Iran; monthly AI budget and alert threshold.
- OPEN-07 Exact mastery / pass thresholds and placement calibration method.
- OPEN-08 Test-out design (how a learner proves mastery to skip a step).
- OPEN-09 Day-7 minimum completion definition (what counts as done in 3–5 minutes).
- OPEN-10 After subscription ends: progress, review queue and content access policy; cancellation/refund/grace period.
- OPEN-11 Coin rules: rates, expiry, min conversion, stacking with 10% renewal offer.
- OPEN-12 Retention policy for audio, transcripts and analytics; privacy policy text; legal review.
- OPEN-13 SLOs, target concurrent users.

- OPEN-14 Parameter revisions are stored but not applied at runtime.
  Context: `PUT /admin/parameters` validates the snapshot and writes a
  `parameter_revision` row (+ audit). `load_parameters()` still reads
  `config/parameters.yaml` only, so an admin edit has no effect until redeploy.
  Options: (a) hot-reload the latest revision on every request (extra query),
  (b) cache the revision with a short TTL, (c) keep YAML as the source of truth
  and treat revisions as an audit-only record (document it as such).
  Proposed default: (b) — cache the latest revision for ~30s, fall back to YAML.
  Owner of decision: product owner. Interim behaviour is (c): revisions are an
  audit record, documented in RUNBOOK §5.

- OPEN-15 Exit-criteria item codes vs database item ids.
  Context: station/step/cycle `exit_criteria.items` carry catalog CODES
  (`w1`, `w2`, …) while `content_library.item.id` is an integer and the content
  importers key items by `form`. Nothing maps code → id, so lesson content is
  currently selected from published library items in id order rather than from
  the cycle's own item set (a plan/content mismatch, not a crash).
  Options: (a) add a `code` column to `item` and resolve criteria to ids,
  (b) keep criteria code-based and store a per-cycle item_id list in the
  skeleton job output, (c) make the catalog importer the single source of codes.
  Proposed default: (a) — a stable `code` column, backfilled by the importers.
  Owner of decision: product owner + content/expert review.

## Template for new entries
```
### D-XX / OPEN-XX  <title>
Context:
Options:
Proposed default:
Consequences:
Decided by / date:
```
