/**
 * ویرایش نقشهٔ درسی — C6.
 *
 * draft ⇒ ویرایش مستقیم مجاز است (بدون amendment).
 * locked ⇒ فقط از مسیر amendment با دلیل و before/after.
 * superseded ⇒ هیچ ویرایشی مجاز نیست.
 */
import {
  applyAmendment,
  assertRoadmapEditable,
  type AmendmentType,
} from '@llwa/shared/curriculum';
import type { ContentRepository, PlanNodeRow, RoadmapRow } from './repository';
import {
  ensureStationSteps,
  ensureStepCycles,
  parseOutline,
  type OutlineStep,
} from './plan-graph';
import type { StepCriteria } from './curriculum-plan';

/** گره‌های زیرمجموعهٔ یک گره (برای skip آبشاری) */
function descendantsOf(nodes: PlanNodeRow[], rootId: string): PlanNodeRow[] {
  const out: PlanNodeRow[] = [];
  const stack: string[] = [rootId];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    for (const n of nodes) {
      if (n.parent_id === id) {
        out.push(n);
        stack.push(n.id);
      }
    }
  }
  return out;
}

/** رد کردن زیردرخت (گره + همهٔ فرزندان) و بالا بردن نسخه‌ها */
async function skipSubtree(
  r: ContentRepository,
  nodes: PlanNodeRow[],
  root: PlanNodeRow
): Promise<string[]> {
  const targets = [root, ...descendantsOf(nodes, root.id)].filter(
    (n) => n.status !== 'skipped' && n.status !== 'completed'
  );
  for (const t of targets) {
    await r.updatePlanNodeStatus(t.id, 'skipped');
    await r.bumpPlanNodeVersion(t.id, t.version);
  }
  return targets.map((t) => t.id);
}

/** نگهبان: draft ⇒ ویرایش مستقیم؛ locked ⇒ فقط با amendment و دلیل */
function guardRoadmapEdit(roadmap: RoadmapRow, type: AmendmentType, reason: string): void {
  if (roadmap.status === 'draft') return;
  applyAmendment(roadmap.status, type, { reason, before: {}, after: {} });
}

/**
 * رد کردن یک ایستگاه/گام که تسلطش ثابت شده (test_out).
 * ⚠️ C7: هدف پایین نمی‌آید؛ فقط گره‌ای که تسلطش **اثبات شده** رد می‌شود
 * و دلیلش برای ممیزی ثبت می‌گردد.
 */
export async function testOutNode(
  r: ContentRepository,
  input: { roadmapId: string; nodeId: string; reason: string; actor?: string | null }
): Promise<{ skipped: string[] }> {
  const roadmap = await r.getCurrentRoadmapById(input.roadmapId);
  if (!roadmap) throw new Error('roadmap not found');
  const node = await r.getPlanNode(input.nodeId);
  if (!node || node.roadmap_id !== roadmap.id) throw new Error('plan node not found');
  if (node.status === 'skipped') return { skipped: [] };
  if (node.status === 'completed') throw new Error('completed node cannot be skipped');

  const reason = input.reason.trim();
  if (reason.length === 0) throw new Error('a reason is required to skip a node');
  guardRoadmapEdit(roadmap, 'test_out', reason);

  const nodes = await r.getPlanNodes(roadmap.id);
  const skipped = await skipSubtree(r, nodes, node);

  await r.insertAmendment({
    roadmapId: roadmap.id,
    nodeId: node.id,
    type: 'test_out',
    reason,
    before: { status: node.status, level: node.level, ordinal: node.ordinal },
    after: { status: 'skipped', skippedNodes: skipped },
    actor: input.actor ?? null,
  });
  return { skipped };
}

/**
 * تغییر ایستگاه شروع — فقط در فاز draft (C6).
 * ایستگاه‌های قبل از هدف skipped، هدف active و گام/چرخه‌هایش ساخته می‌شوند.
 */
export async function setStartStation(
  r: ContentRepository,
  input: { roadmapId: string; stationId: string; actor?: string | null }
): Promise<{ skipped: string[] }> {
  const roadmap = await r.getCurrentRoadmapById(input.roadmapId);
  if (!roadmap) throw new Error('roadmap not found');
  assertRoadmapEditable(roadmap.status);
  const outline = parseOutline(roadmap.endpoint);
  if (!outline) throw new Error('roadmap outline is missing');

  const nodes = await r.getPlanNodes(roadmap.id);
  const stations = nodes
    .filter((n) => n.level === 'station')
    .sort((a, b) => a.ordinal - b.ordinal);
  const target = stations.find((s) => s.id === input.stationId);
  if (!target) throw new Error('station not found');
  if (target.status === 'completed' || target.status === 'skipped') {
    throw new Error('target station is already closed');
  }

  const skipped: string[] = [];
  for (const st of stations) {
    if (st.ordinal < target.ordinal && st.status !== 'skipped') {
      const ids = await skipSubtree(r, nodes, st);
      skipped.push(...ids);
    }
    if (st.ordinal > target.ordinal && st.status === 'active') {
      await r.updatePlanNodeStatus(st.id, 'planned');
    }
  }

  if (target.status !== 'active') {
    await r.updatePlanNodeStatus(target.id, 'active');
    await r.bumpPlanNodeVersion(target.id, target.version);
  }

  const stationIndex = outline.stations.findIndex((s) => s.ordinal === target.ordinal);
  const outlineStation = outline.stations[stationIndex];
  if (outlineStation) {
    const steps = await ensureStationSteps(r, roadmap.id, target, stationIndex, null, outline);
    const first = [...steps].sort((a, b) => a.ordinal - b.ordinal)[0];
    if (first && first.status !== 'active') {
      await r.updatePlanNodeStatus(first.id, 'active');
      await ensureStepCycles(r, first, outline);
    }
  }
  return { skipped };
}

/** تنظیم برآورد بازه‌ای — فقط در فاز draft (C6). هرگز یک عدد قطعی نیست. */
export async function reestimateRoadmap(
  r: ContentRepository,
  input: { roadmapId: string; cyclesMin: number; cyclesMax: number; actor?: string | null }
): Promise<void> {
  const roadmap = await r.getCurrentRoadmapById(input.roadmapId);
  if (!roadmap) throw new Error('roadmap not found');
  assertRoadmapEditable(roadmap.status);
  const { cyclesMin, cyclesMax } = input;
  if (!Number.isFinite(cyclesMin) || !Number.isFinite(cyclesMax) || cyclesMin < 1) {
    throw new Error('cyclesMin must be >= 1');
  }
  if (cyclesMax < cyclesMin) throw new Error('cyclesMax must be >= cyclesMin');
  if (cyclesMax > 400) throw new Error('cyclesMax is unreasonably large');
  const prev = (roadmap.estimate ?? {}) as Record<string, unknown>;
  const assumptions = Array.isArray(prev['assumptions'])
    ? (prev['assumptions'] as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  await r.updateRoadmapEndpoint(
    roadmap.id,
    roadmap.endpoint as Record<string, unknown>,
    { ...prev, cyclesMin: Math.round(cyclesMin), cyclesMax: Math.round(cyclesMax), assumptions }
  );
}

/**
 * درج یک گام پیش‌نیاز قبل از گام هدف (prereq_insert).
 * ⚠️ طرح (outline) هم هم‌زمان به‌روز می‌شود تا ordinal گام‌ها و عنوان‌ها
 * هم‌تراز بمانند؛ وگرنه DTO عنوان گام بعدی را روی گام تازه می‌گذاشت.
 */
export async function insertPrereqStep(
  r: ContentRepository,
  input: { roadmapId: string; beforeStepId: string; reason: string; actor?: string | null }
): Promise<PlanNodeRow> {
  const roadmap = await r.getCurrentRoadmapById(input.roadmapId);
  if (!roadmap) throw new Error('roadmap not found');
  const outline = parseOutline(roadmap.endpoint);
  if (!outline) throw new Error('roadmap outline is missing');

  const reason = input.reason.trim();
  if (reason.length === 0) throw new Error('a reason is required for prereq_insert');
  guardRoadmapEdit(roadmap, 'prereq_insert', reason);

  const target = await r.getPlanNode(input.beforeStepId);
  if (!target || target.roadmap_id !== roadmap.id || target.level !== 'step') {
    throw new Error('target step not found');
  }
  const station = target.parent_id ? await r.getPlanNode(target.parent_id) : null;
  if (!station) throw new Error('station of the target step not found');

  const nodes = await r.getPlanNodes(roadmap.id, 'step');
  const siblings = nodes
    .filter((n) => n.parent_id === station.id)
    .sort((a, b) => a.ordinal - b.ordinal);
  const insertAt = target.ordinal;

  // دو فاز: اول به ordinal موقت، بعد به ordinal نهایی (ایندکس یکتای (parent_id, ordinal))
  // ⚠️ ordinal اصلی قبل از هر تغییر جدا می‌شود؛ وگرنه فاز دوم مقدار موقت را می‌خواند.
  const toShift = siblings
    .filter((s) => s.ordinal >= insertAt)
    .map((s) => ({ id: s.id, ordinal: s.ordinal, version: s.version }));
  for (const s of toShift) await r.updatePlanNodeOrdinal(s.id, s.ordinal + 500);
  for (const s of toShift) {
    await r.updatePlanNodeOrdinal(s.id, s.ordinal + 1);
    await r.bumpPlanNodeVersion(s.id, s.version);
  }

  const stationIndex = outline.stations.findIndex((s) => s.ordinal === station.ordinal);
  const outlineStation = outline.stations[stationIndex];
  const outlineTarget = outlineStation?.steps.find((s) => s.ordinal === insertAt) ?? null;

  const prereqStep: OutlineStep = {
    ordinal: insertAt,
    key: `${outlineStation?.key ?? 'st'}-pre${insertAt}`,
    title: `Prerequisite: ${outlineTarget?.title ?? 'step'}`,
    titleUi: `پیش‌نیاز: ${outlineTarget?.titleUi ?? 'گام'}`,
    competency: outlineTarget?.competency ?? 'prerequisite',
    competencyUi: `پیش‌نیاز برای ${outlineTarget?.competencyUi ?? 'گام بعدی'}`,
    criteria:
      outlineTarget?.criteria ?? (station.exit_criteria as unknown as StepCriteria),
    estLessons: { min: 1, max: 2 },
    cycles: [
      {
        ordinal: 1,
        key: `${outlineStation?.key ?? 'st'}-pre${insertAt}-c1`,
        title: 'Prerequisite cycle',
        titleUi: 'چرخهٔ پیش‌نیاز',
        focus: outlineTarget?.cycles[0]?.focus ?? 'prerequisite',
        focusUi: outlineTarget?.cycles[0]?.focusUi ?? 'تثبیت پیش‌نیاز',
      },
    ],
  };

  if (outlineStation && outlineTarget) {
    const nextSteps: OutlineStep[] = [];
    for (const step of outlineStation.steps) {
      if (step.ordinal === insertAt) nextSteps.push(prereqStep);
      nextSteps.push({
        ...step,
        ordinal: step.ordinal >= insertAt ? step.ordinal + 1 : step.ordinal,
      });
    }
    outlineStation.steps = nextSteps.sort((a, b) => a.ordinal - b.ordinal);
    outline.totalCycles += 1;
    const endpoint = { ...(roadmap.endpoint as Record<string, unknown>), outline };
    const prevEstimate = (roadmap.estimate ?? {}) as Record<string, unknown>;
    const nextEstimate = {
      ...prevEstimate,
      cyclesMin: Number(prevEstimate['cyclesMin'] ?? 0) + 1,
      cyclesMax: Number(prevEstimate['cyclesMax'] ?? 0) + 1,
    };
    await r.updateRoadmapEndpoint(roadmap.id, endpoint, nextEstimate);
  }

  const created = await r.insertPlanNode({
    roadmapId: roadmap.id,
    parentId: station.id,
    level: 'step',
    ordinal: insertAt,
    exitCriteria: target.exit_criteria,
    estLessons: prereqStep.estLessons,
    status: 'planned',
    generatedBy: { task: 'prereq_insert', deterministic: true, before: target.id },
  });

  await r.insertAmendment({
    roadmapId: roadmap.id,
    nodeId: created.id,
    type: 'prereq_insert',
    reason,
    before: { beforeStepId: target.id, ordinal: insertAt },
    after: { newStepId: created.id, ordinal: insertAt },
    actor: input.actor ?? null,
  });
  return created;
}
