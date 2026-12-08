# AI TASKS SPEC (prompts used INSIDE the app, run by the backend)

Rules for all tasks:
- Output is JSON only, validated against a Pydantic/JSON Schema. Invalid output → retry (max `content.qa_retry_max`) → fallback. Never show raw model output to users.
- The model is an advisor/generator. It never decides adaptation, pricing, or safety rules.
- Each task has its own versioned prompt, model, params, cost cap and acceptance tests (golden examples).
- Send only the minimum learner data needed. No emails, no names, no tokens.
- Languages are variables: `{source_lang}`, `{target_lang}` — never hard-coded.
- Prompt text below is a starting template; version it in the prompt registry and test with golden cases before use.

## T1 `plan_roadmap` (at signup)
Input: path template (expert-written), learner params (goal_text + optional preset per D-12, scenarios/tech domain, daily minutes, placement result), item catalog IDs.
Task: choose/order/prune stations from the template and fill parameters. It must NOT invent stations outside the template.
Output schema:
```json
{"endpoint":{"can_do":["…"],"item_ids":["…"]},
 "stations":[{"ordinal":1,"title":"…","exit_criteria":{"items":["…"],"mastery_threshold":0.85,"transfer_task":{"type":"scenario","rubric_id":"…","pass_score":0.7},"evaluator":"rubric"},"est_lessons":{"min":0,"max":0}}],
 "assumptions":["…"]}
```
Template:
```
SYSTEM: You are a curriculum planner for {source_lang}-speaking adults learning {target_lang} for a specific purpose.
Use ONLY the provided template stations and item IDs. Output valid JSON matching the schema. Do not add items not in the catalog.
USER: Template: {template_json}\nLearner: {learner_json}\nConstraints: {caps_json}
```
Validated by: coverage validator, caps, time budget.

## T2 `generate_steps` (on entering a station)
Input: station + exit criteria, item catalog subset, learner state summary.
Output: 3–6 steps, each with structured exit criteria whose item union covers the station criteria.
Template:
```
SYSTEM: Split the given station into ordered learning steps. Every step needs machine-checkable exit_criteria. The union of step items must cover the station items. Respect prerequisites. JSON only.
USER: Station: {station_json}\nItems: {items_json}\nLearner summary: {summary_json}\nCaps: {caps_json}
```

## T3 `generate_cycles` (on entering a step)
Input: step + criteria + learner summary. Output: 1–3 base cycles with exit criteria and a per-cycle item set (~teaching_days × new_items_per_lesson new items max).

## T4 `build_cycle_skeleton` (on entering a cycle)
Input: cycle criteria, learner item states (aggregated), previous cycle observations summary, remediation flag + error tags.
Output: per day 1–5 the item IDs and activity types; day 6 transfer task spec (new context, uses taught items, NOT labeled as a test); day 7 light content spec.
Constraint: item selection must respect the rule-engine decision (`engine/`) passed in the input; the model only fills content-relevant choices.

## T5 `generate_item_content` (only when library lacks it)
Input: item (form, type, level, L1 notes), `{source_lang}`, `{target_lang}`, track/context, existing variants (avoid duplicates).
Output:
```json
{"explanation":"…(short, explicit, with L1 contrast if relevant)…",
 "examples":[{"text":"…","gloss":"…","context":"…"}],
 "exercises":[{"mode":"recall_l1_l2|production_in_context|recognition|listening","prompt":"…","answer_key":["…"],"accepted_variants":["…"],"feedback_correct":"…","feedback_wrong":"…"}]}
```
Rules: 5–8 distinct context variants over time; natural English; level-appropriate; answer key must be unambiguous; no real people names/brands issues; safe content. All content enters as `draft` → validator T6 → `approved`.

## T6 `validate_content` (machine QA, separate model call + deterministic checks)
Checks: schema validity, correct answer present, accepted variants, level fit, duplicates (exact + semantic), time estimate, unsafe/incorrect language, alignment to item. Returns `{passed, issues[]}`. Failed content is never published. Also run golden-set regression periodically.

## T7 `score_placement`
Input: learner answers + rubric version. Output: per-skill ability estimate, strengths, gaps, confidence, recommended start. Open-ended production needs rubric + a calibration set; low confidence ⇒ conservative placement.

## T8 `tag_errors` (assist only)
Input: learner answer, expected answer, item. Output: taxonomy tags. `l1_transfer` is accepted only if it matches the contrastive list for the language pair; otherwise `unknown`.

## Prompt registry
Store: task, version, text, params, model, status (draft/active/retired), changelog, golden-test results. Publishing a new version and rollback are audited admin actions.
