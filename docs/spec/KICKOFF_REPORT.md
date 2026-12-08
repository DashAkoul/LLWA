# KICKOFF REPORT (P0)

Date: 2026-11-11. Author: agent. Scope: consistency review of CLAUDE.md, DECISIONS.md,
PRD.md (v2.0), ARCHITECTURE.md, DOMAIN_MODEL.md, LEARNING_ENGINE_SPEC.md,
AI_TASKS_SPEC.md, ROADMAP_TASKS.md, config/parameters.yaml. No code written.

## 1. Product in one paragraph

Android-only app for adult Persian speakers who need fast, functional English for a
self-defined goal. The learner states their own endpoint during onboarding (D-12);
tracks A (travel/conversation) and B (technical) are quick-start presets over
expert-authored goal-archetype templates. A versioned roadmap (endpoint → stations →
steps → cycles → 7-day cycles of daily lessons) is drafted at signup, locked after
cycle 1, and afterwards only changes via recorded amendments. Execution adapts
(remediation cycles, different formats, content variants) but the plan never silently
changes. All LLM calls run on the backend; the model generates content only — a
deterministic rule engine + validators make every planning decision. Lessons are
assembled deterministically from a reusable, human-reviewed item library, pre-generated
2 lessons ahead, cached offline; opening a lesson never calls an LLM. Payments via
Iranian markets (Cafe Bazaar/Myket), Google-only login, server-verified money.

## 2. The 16 invariants (my own words, one line each)

1. Roadmap/Station/Step/Cycle/Lesson are distinct entities; never merged.
2. Lazy generation: stations at signup (draft until cycle-1 close, then locked v1.0);
   steps on station entry; cycles on step entry; cycle skeleton on cycle entry; lessons
   via a 2-lesson rolling buffer; cold start builds the first two lessons.
3. Every node has a structured, machine-checkable exit_criteria from creation; a node
   without an evaluable criterion is rejected.
4. Coverage validator: union of children's criteria ⊇ parent's; prerequisites ordered;
   size caps respected; AI output failing validation is never persisted as active.
5. Locked roadmap changes only via recorded amendments (test-out, remediation,
   prereq_insert, goal_change); learner performance never moves stations/steps.
6. Repeated failure ⇒ more time (remediation cycles, different formats), never a
   lowered goal; diagnostics after 2 consecutive remediation cycles.
7. Learning day = completed lesson (even across calendar days); two clocks: curriculum
   by lesson counters, SRS by real timestamps.
8. Day 6 (transfer) and Day 7 (short, ungraded) completion is mandatory to close a
   cycle; completion ≠ passing; Day 7 never records failure.
9. No live LLM call on the lesson-open path; lessons are pre-generated, validated,
   buffered, cached on device.
10. Item library is separate from deterministic lesson assembly; 5–8 context variants
    per item; least-seen variant chosen; never regenerate existing content; the shared
    library holds no user data.
11. Adaptation is a deterministic rule engine; the LLM only fills content decisions.
12. Model calls only from the backend; no AI keys in the app; provider behind an adapter.
13. Feature flags are enforced server-side (API + workers), not just hidden in UI.
14. Prices, entitlements, coin balance, discounts are server-verified; coins are a
    transaction ledger with unique ref_event_id (replay-safe).
15. Languages are data, not code; no hard-coded fa/en in logic; RTL/bidi from day one.
16. Google-only login; identity key is provider `sub`, never email; no auto-merge.

## 3. Contradictions / ambiguities found

| # | Finding | Resolution |
|---|---|---|
| C1 | DOMAIN_MODEL `learner_profile.track (A|B)` and AI_TASKS_SPEC T1 input `track` conflict with D-12 (learner-defined goal). | **Aligned in this commit:** profile now has `goal_text` (learner's own words) + optional `preset_id` (A/B). T1 input updated. |
| C2 | PRD §4 onboarding step 3 still reads "choose track A or B". | Aligned: PRD §0 amendment note added referencing D-12 (presets + free-form goal). |
| C3 | `plan_node.level` includes `lesson`, but `daily_lesson` is a separate entity — risk of duplication. | Design decision at T2.1: `plan_node` covers station/step/cycle; `daily_lesson` is the lesson entity (not a plan_node row). To be tested in T2.2. |
| C4 | LEARNING_ENGINE_SPEC §2 sizing uses `remediation_estimate_factor` from config — present (1.5). No conflict. | None. |
| C5 | parameters.yaml `mastery.node_exit_threshold: 0.85` vs PRD "مastery_threshold اولیه ۰٫۸۵" and step core share 0.80 — consistent, two different thresholds (node criteria vs step core items). | None; document distinction in T3 tests. |
| C6 | PRD §13 coin discount caps (5% monthly, ~1/3 for longer) are prose-only; not in parameters.yaml. | Added as config values at T2.1 only after OPEN-11 decision; until then no coin code. |
| C7 | OPEN-09 (day-7 "done" definition in 3–5 min) undefined but blocking day-7 logic tests. | Propose default in DECISIONS.md; needs owner confirmation. |

## 4. Decisions needed before Phase 1, ordered by blocking power

1. **OPEN-06 — AI provider + hosting + budget** (blocks T5.1 real adapter, cost logging).
   Engine/content work proceeds behind the adapter interface with a fake provider.
2. **OPEN-04 — item inventory source + license** (blocks T6.1 catalog import). Engine and
   tests run on fixture items meanwhile.
3. **OPEN-01 part 2 — expert review of goal-archetype templates** (blocks content quality
   gate; agent drafts per P-03 meanwhile).
4. **OPEN-09 — day-7 completion definition** (needed before T8.4 logic tests).
5. **OPEN-05 / OPEN-10 / OPEN-11 — billing, post-subscription policy, coins** (phase 2 only).
6. **OPEN-02/03/07/08/12/13** — can trail into phase 1–2; each is recorded in DECISIONS.md.

## 5. ADR-001 (stack) — proposed acceptance with notes

Stack as proposed in P-01 (Kotlin/Compose/Room/Hilt for Android; Python 3.12/FastAPI/
SQLAlchemy 2/Alembic/PostgreSQL/Pydantic; Redis + job queue; minimal admin panel;
Docker Compose). Notes added at acceptance:
- Android Gradle scaffolding is created at T8.1, not at T1.1 (avoids unmaintainable
  placeholder builds); `android/` exists as a placeholder until then.
- Job queue library (Celery vs arq) is an implementation detail decided at T5.2 behind
  the worker interface; compose file already provisions Redis.
- Config loader uses pydantic models over `config/parameters.yaml` (T1.2), DB-backed
  versioned parameters arrive with the admin panel (T9.1).

## 6. Manual human actions (agent cannot do these)

1. Google Cloud project + OAuth clients (web client secret for backend verification,
   Android client with SHA-1).
2. Cafe Bazaar / Myket developer accounts (identity verification takes time).
3. T0.2 spike on a real Android device + real Iranian networks (agent can provide a test app).
4. Choose the AI provider / hosting (OPEN-06) and set a monthly budget cap.
5. Pick the item inventory source + license (OPEN-04).
6. Find the English-teaching expert (template review, rubrics, L1 transfer list sign-off).
7. Legal review of privacy text (OPEN-12).

## 7. What this report does NOT do

- No code, no migrations, no AI integration. Phase 1 starts at T1.1 after ADR-001
  acceptance (recorded in DECISIONS.md in the same change-set).
