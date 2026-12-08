# DOMAIN MODEL

Notation: `field: type`. All tables have `id`, `created_at`, `updated_at`. Concrete SQL types are up to the implementation; keep the semantics.

## Identity & learner
- **user**: `provider='google'`, `provider_sub` (unique), `email` (informational only), `created_at`, `deleted_at`.
- **learner_profile**: `user_id`, `ui_lang`, `source_lang`, `target_lang`, `goal_text` (learner's own words; per D-12 the learner defines their endpoint), `preset_id` (optional quick-start preset: A|B), `scenarios[]` or `tech_domain`, `daily_minutes`, `self_level`, `adult_confirmed_at`.
- **consent**: `user_id`, `type` (audio_recording|notifications|analytics), `granted`, `at`, `policy_version`.

## Planning hierarchy (nodes)
- **roadmap**: `learner_id`, `version`, `status` (draft|locked|superseded), `endpoint` (can_do[], item_set_id, task_battery_id), `template_id`, `estimate{cycles_min,cycles_max,assumptions}`, `locked_at`.
- **plan_node**: `roadmap_id`, `level` (station|step|cycle|lesson), `parent_id`, `ordinal`, `status` (planned|active|completed|remediation|skipped), `exit_criteria` (see below), `est_lessons{min,max}`, `generated_by{task,model,prompt_version}`, `validation_report`, `version`.
- **amendment**: `roadmap_id`, `node_id?`, `type` (test_out|remediation|prereq_insert|goal_change|calibration), `reason`, `source_observation_ids[]`, `before`, `after`, `at`.

### exit_criteria (machine-checkable)
```json
{
  "items": ["item_id", "..."],
  "mastery_threshold": 0.85,
  "transfer_task": {"type": "scenario|video_clip|text", "rubric_id": "…", "pass_score": 0.7},
  "evaluator": "rule|rubric"
}
```
Reject any node whose criteria lack an evaluator or reference unknown items.

## Cycle
- **cycle**: `node_id`, `kind` (base|remediation), `state` (planned|active|transfer|evaluated|closing|closed), `evaluation{passed, mastered_share, transfer_score}`, `closed_at`.
- **daily_lesson**: `cycle_id`, `day_index` (1..7), `kind` (teach|transfer|light|return), `status` (planned|generating|ready|in_progress|completed), `activities[]`, `est_seconds`, `sessions_count`, `completed_at`, `content_version_refs[]`.

## Items & content (shared library, NO user data)
- **item**: `target_lang`, `type` (word|chunk|pattern|function|sound), `form`, `meaning_refs[]`, `cefr_estimate`, `frequency_rank`, `prerequisites[]`, `tags[]`, `version`, `status`.
- **item_l1_note**: `item_id`, `source_lang`, `transfer_risk`, `common_errors[]`.
- **item_content**: `item_id`, `kind` (explanation|example|exercise|audio), `variant_no`, `payload`, `status` (draft|validating|approved|published|deprecated|blocked), `version`, `provenance`, `license`, `qa_report`, `reviewed_by`, `reviewed_at`.
- **error_taxonomy**: `domain` (orthographic|phonological|lexical|morphosyntactic|syntactic|pragmatic), `mechanism` (omission|addition|misformation|misordering), `cause` (l1_transfer|overgeneralization|slip|unknown).

## Learner state (per learner)
- **learner_item_state**: `learner_id`, `item_id`, `mode` (recognition|recall_l1_l2|production_in_context|listening|speaking), `box` (1..5), `interval_days`, `due_at`, `last_reviewed_at`, `attempts`, `successes_by_day` (set of dates), `error_tags[]`, `algorithm`, `algorithm_version`.
- **review_event**: `learner_id`, `item_id`, `mode`, `at`, `answer_type`, `correct`, `attempt_no`, `interval_before`, `interval_after`, `algorithm_version`, `lesson_id`, `context_variant_no`.
- **observation**: `learner_id`, `lesson_id`, `item_id`, `kind`, `correct`, `error_tags[]`, `time_ms`, `hints_used`, `assessor_confidence`, `rubric_version?`.

## Platform
- **feature_flag**: `key`, `env`, `enabled`, `scope`, `depends_on[]`, `changed_by`, `changed_at`.
- **ai_task_config**: `task`, `provider`, `model`, `prompt_version`, `params`, `budget_cap`, `acceptance_criteria`.
- **job**: `type`, `status` (queued|running|validating|succeeded|failed|retrying|cancelled), `idempotency_key`, `attempts`, `cost`, `latency_ms`, `error`.
- **audit_log**: `actor`, `action`, `target`, `before`, `after`, `at`.
- **subscription/entitlement**: `user_id`, `market`, `plan`, `purchase_token_ref`, `status`, `starts_at`, `ends_at`.
- **coin_ledger**: `user_id`, `delta`, `reason`, `ref_event_id` (unique for idempotency), `balance_after` (derived/verified).
- **offer**: `user_id`, `type` (renewal_10), `expires_at`, `used_at`.

## State machines
- **plan_node**: planned → active → completed | remediation → active … ; planned/active → skipped (test_out only).
- **cycle**: planned → active(days 1–5) → transfer(day 6) → evaluated → closing(day 7) → closed.
  - `evaluated` is computed after day-6 completion and BEFORE day 7.
  - A cycle can close only if day 6 and day 7 are completed.
- **item_content**: draft → validating → approved → published → deprecated | blocked. A published version used by a live lesson is immutable; changes create a new version.
- **roadmap**: draft → locked (after cycle 1 closes) → superseded (on goal change, new version).

## Invariants to test
- Child criteria union ⊇ parent criteria (else reject).
- No step exists before its station is active; no cycle before its step is active; no lesson before its cycle skeleton.
- Locked roadmap rows cannot be mutated except through an `amendment`.
- Day-7 observations never produce a failure record.
- `coin_ledger.ref_event_id` unique ⇒ replayed sync cannot double-credit.
- Shared library tables contain no learner identifiers.
