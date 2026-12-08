# LEARNING ENGINE SPEC (deterministic core)

Lives in `engine/`. Pure functions, no I/O, no LLM. All numbers come from `config/parameters.yaml`.
Every algorithm below needs unit tests, including the golden cases at the end.

## 1. Coverage validator
```
validate_children(parent, children):
  errors = []
  covered_items = union(child.exit_criteria.items for child in children)
  missing = parent.exit_criteria.items - covered_items
  if missing: errors.append(("MISSING_COVERAGE", missing))
  for child in children:
    if not evaluable(child.exit_criteria): errors.append(("NOT_EVALUABLE", child.id))
    if any(item not in known_items for item in child.exit_criteria.items): errors.append(("UNKNOWN_ITEM", child.id))
  if prerequisite_order_violated(children): errors.append(("PREREQ_ORDER",))
  if not within_caps(children, level): errors.append(("SIZE_CAP",))
  if sum(est_lessons(children)) not fit time budget: errors.append(("TIME_BUDGET",))
  return errors   # empty list == valid
```
`evaluable` = has evaluator and (rule has thresholds | rubric_id exists).

## 2. Endpoint sizing (item budget)
```
new_per_cycle = new_items_per_lesson[minutes] * teaching_days
cycles_min    = ceil(len(endpoint.items) / new_per_cycle)
cycles_max    = ceil(cycles_min * remediation_estimate_factor)
```
Show the learner a range and the assumptions (daily minutes, consistency, starting level). Never a promise.

## 3. Leitner scheduler (per learner × item × mode)
```
on_review(state, correct, now):
  if correct:  box = min(state.box + 1, boxes)
  else:        box = 1                        # lapse (parameter on_lapse)
  interval = interval_days[box - 1]
  state.due_at = now + interval days          # REAL time, not lesson counter
  state.successes_by_day.add(date(now)) if correct and mode is production
  record review_event
```
Scheduler lives behind an interface `Scheduler` so FSRS can replace it later (state migration documented).
Active recall rule: the learner answers BEFORE seeing the correct answer.

## 4. Review budget and new-item cap
```
lesson_seconds   = minutes * 60
review_budget    = floor(lesson_seconds * review_share_max / seconds_per_review_trial)   # max review trials
due              = items with due_at <= now, ordered by (overdue_ratio desc, importance desc, past_errors desc)
reviews_today    = due[:review_budget]
overflow         = max(0, len(due) - review_budget)
new_items        = max(min_new_items, base_new - ceil(overflow / overdue_pressure_divisor))
```
Never silently extend the lesson time. Day 7: reviews optional, no new items. Day 6: transfer tasks first, then reviews, no new items.

## 5. Mastery
```
item_mastered(s) = s.box >= mastery.item.min_box
                   and s.production_successes >= mastery.item.min_production_successes
                   and len(s.successes_by_day) >= mastery.item.min_distinct_calendar_days
node_items_ok(node)  = mastered_share(node.items) >= node.exit_criteria.mastery_threshold
node_passed(node)    = node_items_ok(node) and transfer_score(node) >= node.exit_criteria.transfer_task.pass_score
```

## 6. Cycle evaluation (after day 6, before day 7)
```
result = node_passed(cycle)
if result:
   if step_complete(step): mark step completed; advance (enter next step; if last in station -> enter next station)
   else: next cycle = base cycle of same step
else:
   next cycle = remediation cycle (same step, same step criteria)
   if consecutive_remediations(step) >= remediation_diagnostic_after: run diagnostics (see 7)
   update estimate; notify learner; if cycles_used > overrun_alert_factor * estimate: admin alert (do not stop)
```
Never lower the endpoint automatically. The learner may change the goal explicitly (goal_change amendment → new roadmap version, mastery carried over).

## 7. Remediation composition and diagnostics
Remediation cycle: select the failed items first (ordered by error severity); use activity formats NOT used in the previous cycle; use the least-seen context variants; target the error tags (esp. `l1_transfer`). Repeating the identical cycle is forbidden.
Diagnostics (after 2 consecutive remediations on one step):
1. Lessons too long? (sessions_per_lesson high) → split lessons.
2. Item defect? (item fail-rate high across learners) → flag content for review queue.
3. Prerequisite gap? → insert short prerequisite cycle (amendment `prereq_insert`).
4. Wrong starting level? → offer re-test (amendment `calibration` allowed only if justified by evidence).

## 8. Lesson assembly (deterministic, no AI)
```
assemble(learner, cycle, day_index, minutes):
  template = TEMPLATES[kind_for(day_index)]        # teach | transfer | light | return
  reviews  = pick_reviews(...)                     # section 4
  newitems = cycle.skeleton[day_index].items[:new_items]
  for each item: variant = least_seen(item.content_variants, learner)
  activities = fill(template, reviews, newitems)   # retrieval first, then feedback
  est_seconds = estimate(activities)
  assert est_seconds <= minutes*60                 # else reduce items; never just drop exercises
```
Teach-lesson template (15 min): review(3) → input(4) → guided practice(5) → feedback(1) → micro transfer(2).
Day 6: transfer tasks → (then) reviews. Day 7: light review/clip, 3–5 min, ungraded.
Return lesson (absence ≥ `absence_return_lesson_after_days`): compressed review + short check before continuing.

## 9. Completion, splitting, two clocks
- Lesson may span sessions; save checkpoints. A learning day = lesson completed.
- If a lesson repeatedly needs > `max_sessions_before_split_flag` sessions → flag and auto-split.
- Curriculum progress uses lesson counters. SRS due times use timestamps.

## 10. Buffer generation (rolling)
- On entering a cycle: create skeleton.
- On completing lesson k: ensure lessons up to k+`buffer_lessons_ahead` are `ready`.
- On completing day 5: draft next cycle (provisional). After day 6 evaluation: refine days ≥ 2 of the next cycle.
- Cold start: first two lessons built during onboarding.

## 11. Draft → lock
During cycle 1 the roadmap is `draft`: allowed edits = start station, estimate, merge/drop stations already mastered; NOT the endpoint (unless the learner asks). After cycle 1 closes: one re-baseline, then `locked` v1.0. After locking only amendments (test_out, remediation, prereq_insert, goal_change).

## 12. Golden tests (must exist)
1. Parent coverage: removing one child item causes `MISSING_COVERAGE`.
2. Leitner: success from box 5 stays 5; failure from box 4 → box 1; due_at uses timestamps (3-day-long lesson does not shorten intervals).
3. New-item cap: 40 due items, budget 15 → new_items reduced per formula; lesson time never increases.
4. Day 6 completion with failing score: cycle can still close (after day 7) and spawns a remediation cycle.
5. Day 7 incomplete: cycle cannot close; day 7 failure is never recorded.
6. Locked roadmap: direct mutation rejected; amendment path accepted and logged with before/after.
7. Two consecutive remediation cycles trigger diagnostics exactly once.
8. Replay of the same sync batch does not duplicate reviews or coins.
9. No code path in "open lesson" calls an LLM.
10. Shared library queries return no learner identifiers.
