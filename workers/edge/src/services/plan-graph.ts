/**
 * فاز ۳ — پل میان نقشهٔ درسی و اجرای چرخه.
 *
 * ⚠️ مرز قطعیت (docs/CONTRACT.md):
 *   - تصمیم «کدام آیتم، کدام روز، چند آیتم تازه» قطعی و بدون AI است.
 *   - AI فقط شکاف کتابخانه را پر میکند، نه تصمیم برنامه را.
 *   - معیار خروج چرخه **کپی** گام است؛ هرگز توسط مدل ساخته نمیشود.
 *
 * توابع `buildSkeleton*` و `decideCycleClosure` خالصاند تا با تست قفل شوند.
 * بقیهٔ توابع فقط I/O لایهٔ repository را در یک جا جمع میکنند.
 */
import {
  DEFAULT_CYCLE_RULES,
  DEFAULT_LESSON_RULES,
  DEFAULT_MASTERY,
  applyAmendment,
  composeRemediation,
  evaluateCycle,
  isEvaluable,
  itemMastered,
  planLessonLoad,
  transitionPlanNode,
  validateLearningMap,
  type AmendmentType,
  type CycleRulesConfig,
  type DueItem,
  type ExitCriteria,
  type ItemStateView,
  type LessonRulesConfig,
  type MasteryConfig,
  type NextAction,
} from '@llwa/shared/curriculum';
import type { LearningMap } from '@llwa/shared';
import type { ContentRepository, PlanNodeRow, RoadmapRow } from './repository';

// ─────────────────────────────────────────────────────────────────────
// ۱. اسکلت قطعی چرخه (S3)
// ─────────────────────────────────────────────────────────────────────

export interface SkeletonDay {
  dayNumber: number;
  kind: 'TEACHING' | 'HIDDEN_ASSESSMENT' | 'CONSOLIDATION';
  itemCodes: string[];
  reviewCodes: string[];
  /** متن انتقال روز ۶ — از exit_criteria میآید، نه از مدل */
  transferPrompt: string | null;
}

export interface CycleSkeleton {
  days: SkeletonDay[];
  /** ترتیب نهایی آیتمها — برای ممیزی و تکرارپذیری */
  itemOrder: string[];
  /** آیتمهایی که نسخهٔ published نداشتند و به صف محتوا سپرده میشوند */
  missingContent: string[];
  /** محاسبهٔ بار درس — شاهدی بر رعایت C12 */
  load: ReturnType<typeof planLessonLoad> | null;
}

export interface ItemMeta {
  frequencyRank?: number | null;
  prerequisites?: readonly string[];
}

export interface BuildSkeletonInput {
  criteria: ExitCriteria;
  itemStates?: Readonly<Record<string, ItemStateView>>;
  itemMeta?: Readonly<Record<string, ItemMeta>>;
  due?: readonly DueItem[];
  dailyMinutes: number;
  language?: string;
  rules?: LessonRulesConfig;
  mastery?: MasteryConfig;
  cycleRules?: CycleRulesConfig;
  /** فقط چرخهٔ ترمیمی: آیتمهای شکستخورده و فرمت تازه */
  remediation?: {
    failedItems: readonly { itemId: string; severity: number; errorTags?: readonly string[] }[];
    previousFormats?: readonly string[];
    formatPool?: readonly string[];
  };
}

/**
 * مرتبسازی توپولوژیک قطعی: پیشنیازها اول، سپس بسامد، سپس شناسه.
 * ⚠️ بدون tie-break شناسه، خروجی به ترتیب کلید شیء JS وابسته میشود.
 */
export function orderItems(
  items: readonly string[],
  meta: Readonly<Record<string, ItemMeta>> = {}
): string[] {
  const remaining = new Set(items);
  const out: string[] = [];
  while (remaining.size > 0) {
    const ready = [...remaining].filter((id) =>
      (meta[id]?.prerequisites ?? []).every((p) => !remaining.has(p))
    );
    const candidates = ready.length > 0 ? ready : [...remaining];
    candidates.sort((a, b) => {
      const rankA = meta[a]?.frequencyRank ?? Number.MAX_SAFE_INTEGER;
      const rankB = meta[b]?.frequencyRank ?? Number.MAX_SAFE_INTEGER;
      return rankA - rankB || a.localeCompare(b);
    });
    const picked = candidates[0]!;
    remaining.delete(picked);
    out.push(picked);
  }
  return out;
}

/**
 * اسکلت ۷ روزه. بدون AI، بدون Date.now()، بدون تصادف — همان ورودی همان خروجی.
 *
 * قواعد:
 *  - آیتمهای تثبیتشده حذف میشوند (C7: هدف پایین نیاید، فقط تمدید زمان).
 *  - روز ۱..۵ آموزشی، روز ۶ انتقال بدون آیتم تازه، روز ۷ مرور سبک و بی نمره.
 *  - سقف آیتم تازه از `planLessonLoad` میآید (C12).
 */
export function buildSkeleton(input: BuildSkeletonInput): CycleSkeleton {
  const rules = input.rules ?? DEFAULT_LESSON_RULES;
  const cycleRules = input.cycleRules ?? DEFAULT_CYCLE_RULES;
  const mastery = input.mastery ?? DEFAULT_MASTERY;

  let candidates: string[] =
    input.criteria.kind === 'items' ? [...input.criteria.items] : [];

  if (input.remediation) {
    // آیتمهای شکستخورده بر اساس severity مرتب میشوند و فرمت تازه الزامی است.
    const plan = composeRemediation({
      failedItems: input.remediation.failedItems,
      previousFormats: input.remediation.previousFormats ?? [],
      formatPool: input.remediation.formatPool ?? ['narrative', 'drill', 'dialogue', 'scenario'],
    });
    candidates = plan.itemIds.filter((id) => candidates.includes(id));
  } else {
    candidates = candidates.filter((id) => {
      const state = input.itemStates?.[id];
      return !state || !itemMastered(state, mastery);
    });
  }

  const itemOrder = orderItems(candidates, input.itemMeta);
  const minutes = Math.max(1, Math.min(30, Math.round(input.dailyMinutes || 15)));
  const load = planLessonLoad({ lessonMinutes: minutes, due: input.due ?? [], rules });

  // تقسیم گردشی: آیتمها به ترتیب پیشنیاز/بسامد روی روزهای ۱..۵ پخش میشوند.
  const teachingCount = cycleRules.teachingDays;
  const transfer = input.criteria.kind === 'items' ? input.criteria.transferTask : null;
  const days: SkeletonDay[] = [];
  for (let day = 1; day <= cycleRules.lightDay; day += 1) {
    const teaching = day <= teachingCount;
    days.push({
      dayNumber: day,
      kind:
        day === cycleRules.lightDay
          ? 'CONSOLIDATION'
          : day === cycleRules.transferDay
            ? 'HIDDEN_ASSESSMENT'
            : 'TEACHING',
      itemCodes: [],
      reviewCodes: teaching ? load.reviews.slice() : [],
      transferPrompt:
        day === cycleRules.transferDay && transfer
          ? `${transfer.type}:${transfer.rubricId}`
          : null,
    });
  }

  // ⚠️ فقط آیتمهایی که واقعاً جا میشوند وارد اسکلت میشوند. بقیه همان نسخه
  // میمانند تا چرخهٔ بعد (نه یک درس طولانیتر) آنها را بگیرد.
  const maxNew = teachingCount * Math.max(1, load.newItemCount);
  const placed = itemOrder.slice(0, maxNew);
  placed.forEach((code, index) => {
    days[index % teachingCount]!.itemCodes.push(code);
  });

  return {
    days,
    itemOrder: placed,
    // آیتمهای خارج از ظرفیت، «صف محتوا» نیستند؛ فقط به چرخهٔ بعد موکول میشوند.
    missingContent: [],
    load,
  };
}

/** خواندن امن اسکلت ذخیرهشده — هر فیلد با دفاع بررسی میشود */
export function parseSkeleton(raw: unknown): CycleSkeleton | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record['days']) || record['days'].length === 0) return null;
  const days: SkeletonDay[] = [];
  for (const day of record['days']) {
    if (!day || typeof day !== 'object') return null;
    const d = day as Record<string, unknown>;
    if (!Number.isInteger(d['dayNumber'])) return null;
    if (!Array.isArray(d['itemCodes']) || !d['itemCodes'].every((c) => typeof c === 'string')) {
      return null;
    }
    if (!Array.isArray(d['reviewCodes']) || !d['reviewCodes'].every((c) => typeof c === 'string')) {
      return null;
    }
    days.push({
      dayNumber: Number(d['dayNumber']),
      kind: (d['kind'] as SkeletonDay['kind']) ?? 'TEACHING',
      itemCodes: d['itemCodes'] as string[],
      reviewCodes: d['reviewCodes'] as string[],
      transferPrompt: typeof d['transferPrompt'] === 'string' ? d['transferPrompt'] : null,
    });
  }
  return {
    days,
    itemOrder: Array.isArray(record['itemOrder'])
      ? (record['itemOrder'] as unknown[]).filter((c): c is string => typeof c === 'string')
      : [],
    missingContent: [],
    load: null,
  };
}

// ─────────────────────────────────────────────────────────────────────
// ۲. بستن چرخه و تصمیم بعدی (S5)
// ─────────────────────────────────────────────────────────────────────

export interface CloseDecisionInput {
  day6Completed: boolean;
  day7Completed: boolean;
  cyclePassed: boolean;
  stepComplete: boolean;
  consecutiveRemediations: number;
  cyclesUsed: number;
  estimateCyclesMin: number;
  cfg?: MasteryConfig;
  cycleCfg?: CycleRulesConfig;
}

export type CloseDecision =
  | { ok: false; reason: 'DAY_6_INCOMPLETE' | 'DAY_7_INCOMPLETE'; decision: null }
  | { ok: true; reason: 'CLOSED'; decision: ReturnType<typeof evaluateCycle>; next: NextAction };

/**
 * ⚠️ C9: چرخه فقط با تکمیل روز ۶ **و** ۷ بسته میشود. تکمیل ≠ قبولی.
 * روز ۷ هیچ نمرهای نمیپذیرد — امضای تابع هم پارامتر نمرهٔ روز ۷ ندارد.
 */
export function decideCycleClosure(input: CloseDecisionInput): CloseDecision {
  if (!input.day6Completed) {
    return { ok: false, reason: 'DAY_6_INCOMPLETE', decision: null };
  }
  if (!input.day7Completed) {
    return { ok: false, reason: 'DAY_7_INCOMPLETE', decision: null };
  }
  const decision = evaluateCycle({
    cyclePassed: input.cyclePassed,
    stepComplete: input.stepComplete,
    consecutiveRemediations: input.consecutiveRemediations,
    cyclesUsed: input.cyclesUsed,
    estimateCyclesMin: input.estimateCyclesMin,
    cfg: input.cfg ?? DEFAULT_MASTERY,
    cycleCfg: input.cycleCfg ?? DEFAULT_CYCLE_RULES,
  });
  return { ok: true, reason: 'CLOSED', decision, next: decision.action };
}

// ─────────────────────────────────────────────────────────────────────
// ۳. گرهها و نقشه (S0..S2)
// ─────────────────────────────────────────────────────────────────────

/** نقشهٔ نامعتبر هرگز ذخیره نمیشود — اعتبارسنج قبل از insert (پذیرش ۱). */
export function assertValidMap(map: LearningMap): void {
  const issues = validateLearningMap(map);
  if (issues.length > 0) {
    throw new Error(`invalid learning map: ${issues.map((i) => `${i.code}: ${i.detail}`).join('; ')}`);
  }
}

/**
 * S0 — ساخت نقشه و گرهها. ایدمپوتنت: ایندکس یکتای ۰۰۱۹ اجازهٔ دو نقشهٔ
 * جاری نمیدهد. چون LLWA سطح «گام» جداگاندارد، هر مرحلهٔ نقشه به یک
 * ایستگاه + یک گام نگاشته میشود (C2 رعایت میشود: پریدن از سطح وجود ندارد).
 */
export async function ensurePlan(
  r: ContentRepository,
  userId: string,
  map: LearningMap
): Promise<RoadmapRow> {
  assertValidMap(map);

  const existing = await r.getCurrentRoadmap(userId);
  if (existing && (await r.getPlanNodes(existing.id)).length > 0) return existing;

  const stages = [...map.stages].sort((a, b) => a.order - b.order);
  const cyclesMin = stages.reduce((sum, s) => sum + Math.max(1, s.estimatedCycles), 0);
  // ⚠️ اگر نقشه وجود دارد ولی گرههایش ناقصاند، همان نقشه را پر میکنیم.
  // ساخت نقشهٔ دوم با ایندکس یکتای `idx_roadmaps_one_current` برخورد میکند.
  const roadmap =
    existing ??
    (await r.createRoadmap({
      userId,
      endpoint: { outcome: map.outcome ?? null, finalStageId: stages.at(-1)?.id ?? null },
      estimate: {
        cyclesMin,
        cyclesMax: cyclesMin,
        assumptions: ['map:buildLearningMap', 'gamification:off'],
      },
    }));

  for (const [index, stage] of stages.entries()) {
    const ordinal = index + 1;
    const station = await r.insertPlanNode({
      roadmapId: roadmap.id,
      parentId: null,
      level: 'station',
      ordinal,
      exitCriteria: {
        kind: 'metrics',
        minAccuracy: stage.criteria.minAccuracy,
        minMasteredTerms: stage.criteria.minMasteredTerms,
        maxWeakTerms: stage.criteria.maxWeakTerms,
      },
      estLessons: {
        min: Math.max(1, stage.estimatedCycles) * 7,
        max: Math.max(1, stage.estimatedCycles) * 7,
      },
      status: ordinal === 1 ? 'active' : 'planned',
    });

    await r.insertPlanNode({
      roadmapId: roadmap.id,
      parentId: station.id,
      level: 'step',
      ordinal: 1,
      exitCriteria: station.exit_criteria,
      estLessons: station.est_lessons,
      status: ordinal === 1 ? 'active' : 'planned',
      generatedBy: { task: 'ensurePlan', deterministic: true },
    });
  }

  return roadmap;
}

/** S1 — اولین گام قابل اجرا. */
export async function ensureActiveStep(
  r: ContentRepository,
  roadmapId: string
): Promise<PlanNodeRow | null> {
  // ⚠️ ordinal گامها وابسته به والد است (همه ۱اند)، پس ترتیب واقعی را
  // از ordinal ایستگاهها میگیریم — وگرنه کاربر گامها را بترتیب دلخواه DB میدید.
  const stationOrder = new Map(
    (await r.getPlanNodes(roadmapId, 'station')).map((s) => [s.id, s.ordinal])
  );
  const steps = (await r.getPlanNodes(roadmapId, 'step')).sort(
    (a, b) =>
      (stationOrder.get(a.parent_id ?? '') ?? 0) - (stationOrder.get(b.parent_id ?? '') ?? 0) ||
      a.ordinal - b.ordinal
  );
  const active = steps.find((s) => s.status === 'active' || s.status === 'planned');
  if (!active) return null;
  if (active.status === 'planned') {
    await r.updatePlanNodeStatus(active.id, 'active');
  }
  return active;
}

/**
 * S2 — گرهٔ چرخه. ⚠️ معیار خروج کپی گام است؛ اینجا هیچ AI وجود ندارد.
 *
 * یک چرخهٔ base نمیتواند از سقف `cycles_per_step.max` بگذرد؛ عبور فقط با
 * amendment نوع remediation مجاز است (C7: زمان بیشتر، نه هدف کمتر).
 */
export async function ensureCycleNode(
  r: ContentRepository,
  step: PlanNodeRow,
  options: { kind?: 'base' | 'remediation'; cyclesPerStepMax?: number } = {}
): Promise<PlanNodeRow> {
  const unlinked = await r.findUnlinkedCycleNode(step.id);
  if (unlinked) {
    const wanted = options.kind ?? 'base';
    const status = wanted === 'remediation' ? 'remediation' : 'active';
    if (unlinked.status !== status) {
      transitionPlanNode(unlinked.status, status);
      await r.updatePlanNodeStatus(unlinked.id, status);
    }
    return unlinked;
  }

  const existing = (await r.getPlanNodes(step.roadmap_id, 'cycle')).filter(
    (n) => n.parent_id === step.id
  );
  const cap = Math.max(1, options.cyclesPerStepMax ?? 3);
  if (existing.length >= cap && (options.kind ?? 'base') === 'base') {
    throw new Error('cycles_per_step cap reached; a remediation amendment is required');
  }

  const criteria = step.exit_criteria;
  if (!isEvaluable(criteria as unknown as ExitCriteria)) {
    throw new Error('step exit criteria is not evaluable; refusing to create a cycle');
  }

  const created = await r.insertPlanNode({
    roadmapId: step.roadmap_id,
    parentId: step.id,
    level: 'cycle',
    ordinal: existing.length + 1,
    exitCriteria: criteria,
    estLessons: step.est_lessons,
    status: options.kind === 'remediation' ? 'remediation' : 'active',
    generatedBy: { task: 'ensureCycleNode', deterministic: true },
  });
  return created;
}

/** نگهبان رسمی تغییر نقشهٔ قفلشده — amendment بدون دلیل رد میشود. */
export function guardAmendment(
  roadmapStatus: RoadmapRow['status'],
  type: AmendmentType,
  input: { reason: string; before: Record<string, unknown>; after: Record<string, unknown> }
) {
  return applyAmendment(roadmapStatus, type, input);
}
