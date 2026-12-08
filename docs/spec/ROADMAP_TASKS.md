# ROADMAP & TASKS

Agent: take tasks in order, one at a time. Do not start a task whose "Blocked by" items are unresolved.
Each task = plan → approval → implement → tests → docs → summary.

## Phase 0 — Decisions & spikes (human + agent)
- T0.1 Accept ADR-001 (stack). Owner: human. Output: DECISIONS.md updated.
- T0.2 Spike: Google Sign-In on real Android devices/networks in Iran. Output: short report (works / needs fallback). Human runs on devices; agent prepares a minimal test app.
- T0.3 Spike: Cafe Bazaar and Myket billing SDKs — capabilities (durations, renewal, offers, refunds) from CURRENT docs. Output: report resolving OPEN-05.
- T0.4 Spike: AI provider access/latency/cost from the chosen hosting location. Resolves OPEN-06.
- T0.5 Find the English-teaching expert to review the agent-drafted goal-archetype
      templates (P-03) and rubrics (OPEN-01 part 2). Part 1 of OPEN-01 is resolved
      by D-12: the learner defines their own goal; tracks A/B are quick-start presets.

## Phase 1 — Thin MVP (single track, text + pre-generated TTS, no payments)
**E1 Repo & foundations** (blocked by T0.1)
- T1.1 Monorepo skeleton (`android/`, `backend/`, `admin/`, `config/`, `docs/`), Docker Compose (Postgres, Redis), CI running lint + tests.
- T1.2 Config loader for `config/parameters.yaml` + typed access. Test: changing a value changes behavior.
- T1.3 i18n infrastructure (fa strings), RTL/bidi base layout.

**E2 Domain & database**
- T2.1 Migrations for DOMAIN_MODEL.md entities (user, profile, roadmap, plan_node, amendment, cycle, lesson, item, item_content, learner_item_state, review_event, observation, job, audit_log, feature_flag).
- T2.2 State machines (plan_node, cycle, item_content, roadmap) with transition tests incl. lock rules.

**E3 Learning engine (pure)** — implement `engine/` exactly per LEARNING_ENGINE_SPEC.md
- T3.1 Coverage validator (+golden test 1).
- T3.2 Leitner scheduler behind `Scheduler` interface (+tests 2, 8).
- T3.3 Review budget + new-item cap (+test 3).
- T3.4 Mastery + node/cycle evaluation + remediation selection (+tests 4, 7).
- T3.5 Lesson assembler (templates for teach/transfer/light/return) (+tests 4, 5, 9).
- T3.6 Sizing function for endpoint estimate.

**E4 Auth & onboarding API**
- T4.1 Google ID token verification (signature, issuer, audience, expiry, nonce). Reject all other login methods.
- T4.2 Onboarding endpoints (profile, free-form goal elicitation with A/B quick-start
      presets per D-12, scenarios/domain, minutes, adult confirmation).
- T4.3 Placement (rule-based for MVP; T7 prompt behind interface).

**E5 AI orchestration**
- T5.1 Provider adapter interface + one implementation (per ADR/OPEN-06), JSON-schema validation, retry/fallback, cost logging.
- T5.2 Job queue + idempotent job runner + status model.
- T5.3 Prompt registry (versioned) + golden-test harness.
- T5.4 Tasks T1–T6 from AI_TASKS_SPEC.md with validators.

**E6 Content library**
- T6.1 Item catalog import (OPEN-04) and path template loader (expert-authored).
- T6.2 Item content pipeline: generate → validate → human review queue → publish. Dedup (exact + semantic).
- T6.3 Pre-generated multi-voice TTS for published items (cached; no live calls).

**E7 Planning pipeline** — implement the event→job table in ARCHITECTURE.md §3
- T7.1 Roadmap creation (draft) from the learner's free-form goal mapped onto
      goal-archetype templates (per D-12/P-03) + lock at cycle-1 close + amendments.
- T7.2 Lazy generation of steps → cycles → skeleton → lessons with rolling buffer; cold start.
- T7.3 Cycle evaluation + remediation cycles + diagnostics + estimate update.

**E8 Android app**
- T8.1 Google login screen, onboarding flow, roadmap summary screen (range estimate + assumptions).
- T8.2 Lesson player (activity renderers, checkpoints, resume, active-recall flow), offline cache of next 2 lessons, idempotent sync.
- T8.3 Review reminders (WorkManager notifications), return lesson flow.
- T8.4 Day 6 and 7 experiences (no "exam" label; day 7 short/ungraded).

**E9 Admin (minimal)**
- T9.1 Feature flags (server-enforced), parameter view/edit with versioning, audit log.
- T9.2 Content review queue, job/cost dashboard, overrun alerts.

**E10 Pilot readiness**
- T10.1 Analytics events per PRD §16 (separate engagement vs learning metrics).
- T10.2 Security review, privacy text hooks, data deletion/export, backups, runbook.
- T10.3 Pilot with 50–200 learners; evaluate the hypothesis: adaptive cycle + day 6 improves retention vs a fixed path (needs a control group design).

## Phase 2 — Economy & stability
Billing providers (Cafe Bazaar, Myket) behind `BillingProvider`, server entitlement verification, coin ledger, 10% renewal offer, monitoring, content review tooling, second track, load tests. (Blocked by OPEN-05, OPEN-10, OPEN-11.)

## Phase 3 — Controllable audio
ASR, pronunciation assessment (rubric-calibrated), voice chatbot, each an independent module with server-side feature flags and text fallback. Run A/B tests from PRD §9.2.

## Phase 4 — Expansion
More target/source languages (language-pair layer), mentors/rewards only after unit economics and legal review.
