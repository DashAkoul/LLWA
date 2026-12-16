/**
 * پل میان نقشهٔ درسی و اجرای چرخه.
 *
 * ⚠️ مرز قطعیت (docs/CONTRACT.md):
 *   - تصمیم «کدام آیتم، کدام روز، چند آیتم تازه» قطعی و بدون AI است.
 *   - AI فقط شکاف کتابخانه را پر می‌کند، نه تصمیم برنامه را.
 *   - معیار خروج چرخه **کپی** گام است؛ هرگز توسط مدل ساخته نمی‌شود.
 *
 * توابع `buildSkeleton*` و `decideCycleClosure` خالص‌اند تا با تست قفل شوند.
 * بقیهٔ توابع فقط I/O لایهٔ repository را در یک جا جمع می‌کنند.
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
import {
  LESSONS_PER_CYCLE,
  buildEndpoint,
  buildEstimate,
  stepCriteria,
  stepEstLessons,
  stepsForStation,
  type StepCriteria,
} from './curriculum-plan';

// ═════════════════════════════════════════════════════════════════════
// ۱. اسکلت قطعی چرخه (S3)
// ═════════════════════════════════════════════════════════════════════

export interface SkeletonDay {
  dayNumber: number;
  kind: 'TEACHING' | 'HIDDEN_ASSESSMENT' | 'CONSOLIDATION';
  itemCodes: string[];
  reviewCodes: string[];
  /** متن انتقال روز ۶ — از exit_criteria می‌آید، نه از مدل */
  transferPrompt: string | null;
}

export interface CycleSkeleton {
  days: SkeletonDay[];
  /** ترتیب نهایی آیتم‌ها — برای ممیزی و تکرارپذیری */
  itemOrder: string[];
  /** آیتم‌هایی که نسخهٔ published نداشتند و به صف محتوا سپرده می‌شوند */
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
  /** فقط چرخهٔ ترمیمی: آیتم‌های شکست‌خورده و فرمت تازه */
  remediation?: {
    failedItems: readonly { itemId: string; severity: number; errorTags?: readonly string[] }[];
    previousFormats?: readonly string[];
    formatPool?: readonly string[];
  };
}

/**
 * مرتب‌سازی توپولوژیک قطعی: پیش‌نیازها اول، سپس بسامد، سپس شناسه.
 * ⚠️ بدون tie-break شناسه، خروجی به ترتیب کلید شیء JS وابسته می‌شود.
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
 *  - آیتم‌های تثبیت‌شده حذف می‌شوند (C7: هدف پایین نیاید، فقط تمدید زمان).
 *  - روز ۱..۵ آموزشی، روز ۶ انتقال بدون آیتم تازه، روز ۷ مرور سبک و بی نمره.
 *  - سقف آیتم تازه از `planLessonLoad` می‌آید (C12).
 */
export function buildSkeleton(input: BuildSkeletonInput): CycleSkeleton {
  const rules = input.rules ?? DEFAULT_LESSON_RULES;
  const cycleRules = input.cycleRules ?? DEFAULT_CYCLE_RULES;
  const mastery = input.mastery ?? DEFAULT_MASTERY;

  let candidates: string[] =
    input.criteria.kind === 'items' ? [...input.criteria.items] : [];

  if (input.remediation) {
    // آیتم‌های شکست‌خورده بر اساس severity مرتب می‌شوند و فرمت تازه الزامی است.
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

  // تقسیم گردشی: آیتم‌ها به ترتیب پیش‌نیاز/بسامد روی روزهای ۱..۵ پخش می‌شوند.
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

  // ⚠️ فقط آیتم‌هایی که واقعاً جا می‌شوند وارد اسکلت می‌شوند. بقیه همان نسخه
  // می‌مانند تا چرخهٔ بعد (نه یک درس طولانی‌تر) آن‌ها را بگیرد.
  const maxNew = teachingCount * Math.max(1, load.newItemCount);
  const placed = itemOrder.slice(0, maxNew);
  placed.forEach((code, index) => {
    days[index % teachingCount]!.itemCodes.push(code);
  });

  /**
   * ⚠️ روز ۶ (انتقال) و روز ۷ (مرور سبک) آیتم **تازه** ندارند، ولی بی‌آیتم
   * هم نیستند: محتوایشان از آیتم‌های همین چرخه ساخته می‌شود. قبلاً اگر مرور
   * سررسیدشده‌ای نبود (کاربر تازه‌کار) این دو روز صفر کد داشتند و مونتاژ
   * قطعی درس را `null` می‌کرد → کل چرخه بی‌صدا به AI برمی‌گشت.
   */
  const transferDay = days.find((d) => d.dayNumber === cycleRules.transferDay);
  if (transferDay && transferDay.reviewCodes.length === 0) {
    const cap = Math.min(placed.length, Math.max(4, load.newItemCount * 2));
    transferDay.reviewCodes = placed.slice(0, cap);
  }
  const lightDay = days.find((d) => d.dayNumber === cycleRules.lightDay);
  if (lightDay && lightDay.reviewCodes.length === 0) {
    const cap = Math.min(placed.length, Math.max(3, load.newItemCount));
    lightDay.reviewCodes = placed.slice(0, cap);
  }

  return {
    days,
    itemOrder: placed,
    // آیتم‌های خارج از ظرفیت، «صف محتوا» نیستند؛ فقط به چرخهٔ بعد موکول می‌شوند.
    missingContent: [],
    load,
  };
}

/** خواندن امن اسکلت ذخیره‌شده — هر فیلد با دفاع بررسی می‌شود */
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

// ═════════════════════════════════════════════════════════════════════
// ۲. بستن چرخه و تصمیم بعدی (S5)
// ═════════════════════════════════════════════════════════════════════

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
 * ⚠️ C9: چرخه فقط با تکمیل روز ۶ **و** ۷ بسته می‌شود. تکمیل ≠ قبولی.
 * روز ۷ هیچ نمره‌ای نمی‌پذیرد — امضای تابع هم پارامتر نمرهٔ روز ۷ ندارد.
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

export interface CycleEvaluationInput {
  cyclePassed: boolean;
  stepComplete: boolean;
  consecutiveRemediations: number;
  cyclesUsed: number;
  estimateCyclesMin: number;
  cfg?: MasteryConfig;
  cycleCfg?: CycleRulesConfig;
}

/**
 * ارزیابی چرخه بدون الزام تکمیل روز ۷ — برای مرحلهٔ «بین ۶ و ۷» (C9).
 * ⚠️ فقط تصمیم را برمی‌گرداند؛ بستن چرخه کار decideCycleClosure است.
 */
export function evaluateCycleOutcome(input: CycleEvaluationInput) {
  return evaluateCycle({
    cyclePassed: input.cyclePassed,
    stepComplete: input.stepComplete,
    consecutiveRemediations: input.consecutiveRemediations,
    cyclesUsed: input.cyclesUsed,
    estimateCyclesMin: input.estimateCyclesMin,
    cfg: input.cfg ?? DEFAULT_MASTERY,
    cycleCfg: input.cycleCfg ?? DEFAULT_CYCLE_RULES,
  });
}

// ═════════════════════════════════════════════════════════════════════
// ۳. طرح مسیر — نقشه → ایستگاه → گام → چرخه (S0..S2)
// ═════════════════════════════════════════════════════════════════════

/**
 * طرح کلی مسیر که در `roadmaps.endpoint.outline` ذخیره می‌شود.
 *
 * ⚠️ چرا اینجا و نه در `plan_nodes`: جدول `plan_nodes` فقط وضعیت اجرا
 * (ordinal، status، criteria) را نگه می‌دارد و ستون عنوان ندارد. عنوان و
 * شایستگی «طرح» است، نه «وضعیت» — و طرح باید همان جایی بماند که قرارداد
 * می‌گوید: خروجی نقشه = endpoint + ایستگاه‌ها.
 */
export interface OutlineCycle {
  ordinal: number;
  key: string;
  title: string;
  titleUi: string;
  focus: string;
  focusUi: string;
}

export interface OutlineStep {
  ordinal: number;
  key: string;
  title: string;
  titleUi: string;
  competency: string;
  competencyUi: string;
  criteria: StepCriteria;
  estLessons: { min: number; max: number };
  cycles: OutlineCycle[];
}

export interface OutlineStation {
  ordinal: number;
  key: string;
  title: string;
  titleUi: string;
  canDo: string;
  canDoUi: string;
  criteria: StepCriteria;
  steps: OutlineStep[];
}

export interface RoadmapOutline {
  stations: OutlineStation[];
  /** تعداد کل چرخه‌های مسیر — مبنای برآورد و درصد پیشرفت */
  totalCycles: number;
}

/**
 * ساخت طرح کامل مسیر از نقشه — **قطعی** و بدون I/O.
 *
 * ایستگاه‌ها از `map.stages` می‌آیند (عنوان و معیارشان همان است که کاربر
 * در نقشه می‌بیند) و گام/چرخه‌ها از قالب `curriculum-plan` بر اساس جایگاه.
 */
export function buildOutline(map: LearningMap): RoadmapOutline {
  const stages = [...map.stages].sort((a, b) => a.order - b.order);
  let totalCycles = 0;

  const stations: OutlineStation[] = stages.map((stage, index) => {
    const templates = stepsForStation(index, map.goal ?? null);
    const steps: OutlineStep[] = templates.map((template, stepIndex) => {
      const criteria = stepCriteria(stage.criteria, stepIndex, templates.length);
      const estLessons = stepEstLessons(template);
      const key = `${stage.id}-s${stepIndex + 1}`;
      return {
        ordinal: stepIndex + 1,
        key,
        title: template.title,
        titleUi: template.titleUi,
        competency: template.competency,
        competencyUi: template.competencyUi,
        criteria,
        estLessons,
        cycles: template.cycles.map((cycle, cycleIndex) => ({
          ordinal: cycleIndex + 1,
          key: `${key}-c${cycleIndex + 1}`,
          title: cycle.title,
          titleUi: cycle.titleUi,
          focus: cycle.focus,
          focusUi: cycle.focusUi,
        })),
      };
    });

    totalCycles += steps.reduce((sum, s) => sum + s.cycles.length, 0);

    return {
      ordinal: stage.order,
      key: stage.id,
      title: stage.title,
      titleUi: stage.titleUi,
      canDo: stage.objective,
      canDoUi: stage.objectiveUi,
      criteria: {
        minAccuracy: stage.criteria.minAccuracy,
        minMasteredTerms: stage.criteria.minMasteredTerms,
        maxWeakTerms: stage.criteria.maxWeakTerms,
      },
      steps,
    };
  });

  return { stations, totalCycles };
}

/** خواندن امن طرح از `endpoint` — هر فیلد با دفاع بررسی می‌شود. */
export function parseOutline(endpoint: unknown): RoadmapOutline | null {
  if (!endpoint || typeof endpoint !== 'object') return null;
  const outline = (endpoint as Record<string, unknown>)['outline'];
  if (!outline || typeof outline !== 'object') return null;
  const stations = (outline as Record<string, unknown>)['stations'];
  if (!Array.isArray(stations) || stations.length === 0) return null;

  const out: OutlineStation[] = [];
  for (const rawStation of stations) {
    if (!rawStation || typeof rawStation !== 'object') return null;
    const s = rawStation as Record<string, unknown>;
    const stepsRaw = s['steps'];
    if (!Array.isArray(stepsRaw) || stepsRaw.length === 0) return null;

    const steps: OutlineStep[] = [];
    for (const rawStep of stepsRaw) {
      if (!rawStep || typeof rawStep !== 'object') return null;
      const st = rawStep as Record<string, unknown>;
      const cyclesRaw = st['cycles'];
      if (!Array.isArray(cyclesRaw)) return null;
      const criteria = st['criteria'] as Record<string, unknown> | undefined;
      const estLessons = st['estLessons'] as Record<string, unknown> | undefined;

      steps.push({
        ordinal: Number(st['ordinal'] ?? steps.length + 1),
        key: String(st['key'] ?? ''),
        title: String(st['title'] ?? ''),
        titleUi: String(st['titleUi'] ?? st['title'] ?? ''),
        competency: String(st['competency'] ?? ''),
        competencyUi: String(st['competencyUi'] ?? st['competency'] ?? ''),
        criteria: {
          minAccuracy: Number(criteria?.['minAccuracy'] ?? 75),
          minMasteredTerms: Number(criteria?.['minMasteredTerms'] ?? 10),
          maxWeakTerms: Number(criteria?.['maxWeakTerms'] ?? 4),
        },
        estLessons: {
          min: Number(estLessons?.['min'] ?? LESSONS_PER_CYCLE),
          max: Number(estLessons?.['max'] ?? LESSONS_PER_CYCLE),
        },
        cycles: cyclesRaw
          .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object')
          .map((c, i) => ({
            ordinal: Number(c['ordinal'] ?? i + 1),
            key: String(c['key'] ?? ''),
            title: String(c['title'] ?? ''),
            titleUi: String(c['titleUi'] ?? c['title'] ?? ''),
            focus: String(c['focus'] ?? ''),
            focusUi: String(c['focusUi'] ?? c['focus'] ?? ''),
          })),
      });
    }

    const stationCriteria = s['criteria'] as Record<string, unknown> | undefined;
    out.push({
      ordinal: Number(s['ordinal'] ?? out.length + 1),
      key: String(s['key'] ?? ''),
      title: String(s['title'] ?? ''),
      titleUi: String(s['titleUi'] ?? s['title'] ?? ''),
      canDo: String(s['canDo'] ?? ''),
      canDoUi: String(s['canDoUi'] ?? s['canDo'] ?? ''),
      criteria: {
        minAccuracy: Number(stationCriteria?.['minAccuracy'] ?? 75),
        minMasteredTerms: Number(stationCriteria?.['minMasteredTerms'] ?? 10),
        maxWeakTerms: Number(stationCriteria?.['maxWeakTerms'] ?? 4),
      },
      steps,
    });
  }

  return {
    stations: out,
    totalCycles: out.reduce(
      (sum, s) => sum + s.steps.reduce((n, st) => n + st.cycles.length, 0),
      0
    ),
  };
}

/** نقشهٔ نامعتبر هرگز ذخیره نمی‌شود — اعتبارسنج قبل از insert (پذیرش ۱). */
export function assertValidMap(map: LearningMap): void {
  const issues = validateLearningMap(map);
  if (issues.length > 0) {
    throw new Error(`invalid learning map: ${issues.map((i) => `${i.code}: ${i.detail}`).join('; ')}`);
  }
}

/** معیار گام در شکل قابل ذخیره در `plan_nodes.exit_criteria` */
function toExitCriteria(criteria: StepCriteria): Record<string, unknown> {
  return {
    kind: 'metrics',
    minAccuracy: criteria.minAccuracy,
    minMasteredTerms: criteria.minMasteredTerms,
    maxWeakTerms: criteria.maxWeakTerms,
  };
}

/**
 * ساخت گام‌های یک ایستگاه — **فقط وقتی ایستگاه فعال می‌شود** (C2).
 * ایدمپوتنت: اگر گام‌ها وجود داشته باشند، چیزی ساخته نمی‌شود.
 */
export async function ensureStationSteps(
  r: ContentRepository,
  roadmapId: string,
  station: PlanNodeRow,
  stationIndex: number,
  goal: string | null,
  outline: RoadmapOutline
): Promise<PlanNodeRow[]> {
  const existing = (await r.getPlanNodes(roadmapId, 'step')).filter(
    (n) => n.parent_id === station.id
  );

  /**
   * ⚠️ ارتقای نقشهٔ قدیمی: `ensurePlan` نسخهٔ قبل هر ایستگاه را به **یک**
   * گام نگاشت می‌کرد (`generated_by.task = 'ensurePlan'`). اگر همان تنها
   * گام را ببینیم، گام‌های ۲..N را از طرح اضافه می‌کنیم تا حساب‌های موجود
   * هم ساختار «۳–۶ گام در ایستگاه» را بگیرند — بدون پاک‌کردن پیشرفت.
   */
  const legacySingle =
    existing.length === 1 &&
    (existing[0]!.generated_by as Record<string, unknown> | null | undefined)?.['task'] ===
      'ensurePlan';

  if (existing.length > 0 && !legacySingle) {
    return existing.sort((a, b) => a.ordinal - b.ordinal);
  }

  const planned = outline.stations.find((s) => s.ordinal === station.ordinal);
  const steps = planned?.steps ?? [];
  const templates = steps.length > 0 ? null : stepsForStation(stationIndex, goal);

  if (legacySingle) {
    for (const step of steps) {
      if (step.ordinal === 1) continue;
      await r.insertPlanNode({
        roadmapId,
        parentId: station.id,
        level: 'step',
        ordinal: step.ordinal,
        exitCriteria: toExitCriteria(step.criteria),
        estLessons: step.estLessons,
        status: 'planned',
        generatedBy: { task: 'curriculum-plan', deterministic: true, stepKey: step.key },
      });
    }
    const upgraded = (await r.getPlanNodes(roadmapId, 'step')).filter(
      (n) => n.parent_id === station.id
    );
    return upgraded.sort((a, b) => a.ordinal - b.ordinal);
  }

  const created: PlanNodeRow[] = [];
  if (steps.length > 0) {
    for (const [index, step] of steps.entries()) {
      created.push(
        await r.insertPlanNode({
          roadmapId,
          parentId: station.id,
          level: 'step',
          ordinal: step.ordinal,
          exitCriteria: toExitCriteria(step.criteria),
          estLessons: step.estLessons,
          status: index === 0 ? 'active' : 'planned',
          generatedBy: { task: 'curriculum-plan', deterministic: true, stepKey: step.key },
        })
      );
    }
    return created;
  }

  // fallback: طرح در دسترس نبود (نقشهٔ قدیمی) — از قالب مستقیم بساز
  for (const [index, template] of (templates ?? []).entries()) {
    created.push(
      await r.insertPlanNode({
        roadmapId,
        parentId: station.id,
        level: 'step',
        ordinal: index + 1,
        exitCriteria: toExitCriteria(
          stepCriteria(station.exit_criteria as unknown as StepCriteria, index, templates!.length)
        ),
        estLessons: stepEstLessons(template),
        status: index === 0 ? 'active' : 'planned',
        generatedBy: { task: 'curriculum-plan', deterministic: true, fallback: true },
      })
    );
  }
  return created;
}

/**
 * ساخت چرخه‌های یک گام — **فقط وقتی گام فعال می‌شود** (C2).
 * ایدمپوتنت: اگر گرهٔ چرخه وجود داشته باشد، چیزی ساخته نمی‌شود.
 */
export async function ensureStepCycles(
  r: ContentRepository,
  step: PlanNodeRow,
  outline: RoadmapOutline
): Promise<PlanNodeRow[]> {
  const existing = (await r.getPlanNodes(step.roadmap_id, 'cycle')).filter(
    (n) => n.parent_id === step.id
  );
  if (existing.length > 0) return existing.sort((a, b) => a.ordinal - b.ordinal);

  // پیدا کردن گام در طرح: با والد ایستگاه و ordinal
  const parent = step.parent_id ? await r.getPlanNode(step.parent_id) : null;
  const station = parent
    ? outline.stations.find((s) => s.ordinal === parent.ordinal)
    : undefined;
  const planned = station?.steps.find((s) => s.ordinal === step.ordinal);
  const cycleCount = Math.max(1, planned?.cycles.length ?? 1);

  const created: PlanNodeRow[] = [];
  for (let i = 0; i < cycleCount; i += 1) {
    created.push(
      await r.insertPlanNode({
        roadmapId: step.roadmap_id,
        parentId: step.id,
        level: 'cycle',
        ordinal: i + 1,
        // ⚠️ معیار چرخه **کپی** معیار گام است — هرگز ساخته نمی‌شود (C7)
        exitCriteria: step.exit_criteria,
        estLessons: { min: LESSONS_PER_CYCLE, max: LESSONS_PER_CYCLE },
        status: i === 0 ? 'active' : 'planned',
        generatedBy: {
          task: 'curriculum-plan',
          deterministic: true,
          cycleKey: planned?.cycles[i]?.key ?? null,
        },
      })
    );
  }
  return created;
}

/**
 * S0 — ساخت نقشه و ایستگاه‌ها. ایدمپوتنت: ایندکس یکتای ۰۰۱۹ اجازهٔ دو نقشهٔ
 * جاری نمی‌دهد.
 *
 * ⚠️ ترتیب تولد (C2): ثبت‌نام ⇒ نقشه + همهٔ ایستگاه‌ها + گام‌های ایستگاه ۱.
 * گام‌های ایستگاه‌های بعد فقط با فعال‌شدن همان ایستگاه ساخته می‌شوند.
 */
export async function ensurePlan(
  r: ContentRepository,
  userId: string,
  map: LearningMap,
  opts: {
    dailyMinutes?: number | null;
    version?: number;
    /** گروه سنی کاربر — فرض برآورد */
    ageGroup?: string | null;
  } = {}
): Promise<RoadmapRow> {
  assertValidMap(map);

  const dailyMinutes = Math.max(1, Math.round(opts.dailyMinutes ?? 15));
  const outline = buildOutline(map);
  /** قالب مسیر = هدف یادگیری؛ در roadmaps.template_id ذخیره می‌شود */
  const templateId = String(map.goal ?? 'DAILY').toLowerCase();
  const estimateExtras = [
    `template:${templateId}`,
    opts.ageGroup ? `ageGroup:${opts.ageGroup}` : null,
    map.uiLanguage ? `uiLanguage:${map.uiLanguage}` : null,
  ];
  const existing = await r.getCurrentRoadmap(userId);

  let roadmap = existing;
  if (!roadmap) {
    roadmap = await r.createRoadmap({
      userId,
      endpoint: {
        ...buildEndpoint({
          goal: map.goal ?? null,
          stations: outline.stations.map((s) => ({
            id: s.key,
            objective: s.canDo,
            title: s.title,
          })),
          totalCycles: outline.totalCycles,
          dailyMinutes,
        }),
        outcome: map.outcome ?? null,
        outline,
      },
      estimate: {
        ...buildEstimate({
          totalCycles: outline.totalCycles,
          dailyMinutes,
          level: map.calibration?.estimated ?? null,
          extras: estimateExtras,
        }),
      } as Record<string, unknown>,
      version: opts.version,
      templateId,
    });
  } else if (!parseOutline(roadmap.endpoint)) {
    /**
     * ⚠️ نقشهٔ ساخته‌شده با نسخهٔ قبل `outline` ندارد (فقط outcome و
     * finalStageId). بدون طرح، گام و چرخه‌ای ساخته نمی‌شود و مسیر پنج‌سطحی
     * برای همان کاربر بی‌اثر می‌ماند. اینجا endpoint را ارتقا می‌دهیم.
     * روی نقشهٔ قفل‌شده دست نمی‌زنیم (C6: فقط amendment).
     */
    if (roadmap.status === 'draft') {
      const endpoint = {
        ...roadmap.endpoint,
        ...buildEndpoint({
          goal: map.goal ?? null,
          stations: outline.stations.map((s) => ({
            id: s.key,
            objective: s.canDo,
            title: s.title,
          })),
          totalCycles: outline.totalCycles,
          dailyMinutes,
        }),
        outcome: roadmap.endpoint['outcome'] ?? map.outcome ?? null,
        outline,
      };
      const estimate = {
        ...buildEstimate({
          totalCycles: outline.totalCycles,
          dailyMinutes,
          level: map.calibration?.estimated ?? null,
        }),
      } as Record<string, unknown>;
      await r.updateRoadmapEndpoint(roadmap.id, endpoint, estimate);
      roadmap = { ...roadmap, endpoint, estimate };
    }
  }

  const stations = await r.getPlanNodes(roadmap.id, 'station');
  if (stations.length === 0) {
    const sorted = [...outline.stations].sort((a, b) => a.ordinal - b.ordinal);
    for (const [index, station] of sorted.entries()) {
      await r.insertPlanNode({
        roadmapId: roadmap.id,
        parentId: null,
        level: 'station',
        ordinal: station.ordinal,
        exitCriteria: toExitCriteria(station.criteria),
        estLessons: {
          min: station.steps.reduce((n, s) => n + s.estLessons.min, 0),
          max: station.steps.reduce((n, s) => n + s.estLessons.max, 0),
        },
        status: index === 0 ? 'active' : 'planned',
        generatedBy: { task: 'curriculum-plan', deterministic: true, stationKey: station.key },
      });
    }
  }

  // گام‌های ایستگاه فعال — همین حالا (کاربر از ایستگاه ۱ شروع می‌کند)
  const activeStation = await ensureActiveStation(r, roadmap.id);
  if (activeStation) {
    const stationIndex = activeStation.ordinal - 1;
    const steps = await ensureStationSteps(
      r,
      roadmap.id,
      activeStation,
      stationIndex,
      map.goal ?? null,
      outline
    );
    const activeStep = steps.find((s) => s.status === 'active') ?? steps[0];
    if (activeStep) await ensureStepCycles(r, activeStep, outline);
  }

  return roadmap;
}

/**
 * ایستگاه فعال (یا اولین ایستگاه در انتظار). اگر هیچ ایستگاه فعالی نبود و
 * ایستگاه بعدی `planned` بود، آن را فعال می‌کند.
 */
export async function ensureActiveStation(
  r: ContentRepository,
  roadmapId: string
): Promise<PlanNodeRow | null> {
  const stations = (await r.getPlanNodes(roadmapId, 'station')).sort(
    (a, b) => a.ordinal - b.ordinal
  );
  const active = stations.find((s) => s.status === 'active');
  if (active) return active;
  const next = stations.find((s) => s.status === 'planned');
  if (!next) return null;
  await r.updatePlanNodeStatus(next.id, 'active');
  return { ...next, status: 'active' };
}

/**
 * S1 — اولین گام قابل اجرا در ایستگاه فعال.
 *
 * ⚠️ اگر گام‌های ایستگاه ساخته نشده باشند، همین‌جا ساخته می‌شوند (ورود به
 * ایستگاه = تولد گام‌ها). گام اول فعال است، بقیه `planned`.
 */
export async function ensureActiveStep(
  r: ContentRepository,
  roadmapId: string
): Promise<PlanNodeRow | null> {
  const roadmap = await r.getCurrentRoadmapById(roadmapId);
  const outline = parseOutline(roadmap?.endpoint);

  for (let guard = 0; guard < 8; guard += 1) {
    const station = await ensureActiveStation(r, roadmapId);
    if (!station) return null;

    let steps = (await r.getPlanNodes(roadmapId, 'step'))
      .filter((n) => n.parent_id === station.id)
      .sort((a, b) => a.ordinal - b.ordinal);

    if (steps.length === 0) {
      if (!outline) return null;
      steps = await ensureStationSteps(
        r,
        roadmapId,
        station,
        station.ordinal - 1,
        null,
        outline
      );
    }

    const active = steps.find((s) => s.status === 'active');
    if (active) return active;

    const next = steps.find((s) => s.status === 'planned');
    if (next) {
      await r.updatePlanNodeStatus(next.id, 'active');
      return { ...next, status: 'active' };
    }

    // همهٔ گام‌های ایستگاه تمام شده‌اند ⇒ ایستگاه کامل است
    await r.updatePlanNodeStatus(station.id, 'completed');
  }
  return null;
}

/**
 * S2 — گرهٔ چرخه برای چرخهٔ در حال تولید.
 *
 * ⚠️ معیار خروج کپی گام است؛ اینجا هیچ AI وجود ندارد.
 * اگر همهٔ گره‌های چرخه مصرف شده باشند، فقط یک **چرخهٔ ترمیمی** مجاز است
 * (C7: زمان بیشتر، نه هدف کمتر).
 */
export async function ensureCycleNode(
  r: ContentRepository,
  step: PlanNodeRow,
  options: {
    kind?: 'base' | 'remediation';
    cyclesPerStepMax?: number;
    outline?: RoadmapOutline | null;
  } = {}
): Promise<PlanNodeRow> {
  const roadmap = await r.getCurrentRoadmapById(step.roadmap_id);
  const outline = options.outline ?? parseOutline(roadmap?.endpoint);

  const unlinked = await r.findUnlinkedCycleNode(step.id);
  if (unlinked) {
    /**
     * ⚠️ وضعیت گرهٔ موجود بر تصمیم تازه **مقدم** است: اگر بستن چرخهٔ قبل
     * این گره را `remediation` علامت زده، این چرخه همان ترمیمی می‌ماند —
     * حتی اگر فراخوان `kind=base` خواسته باشد. وگرنه برچسب ترمیمی پاک
     * می‌شد و `countConsecutiveRemediations` هیچ‌وقت درست نمی‌شد.
     */
    const status: PlanNodeRow['status'] =
      unlinked.status === 'remediation' ? 'remediation' : 'active';
    if (unlinked.status !== status) {
      transitionPlanNode(unlinked.status, status);
      await r.updatePlanNodeStatus(unlinked.id, status);
    }
    return { ...unlinked, status };
  }

  const existing = (await r.getPlanNodes(step.roadmap_id, 'cycle')).filter(
    (n) => n.parent_id === step.id
  );

  const criteria = step.exit_criteria;
  if (!isEvaluable(criteria as unknown as ExitCriteria)) {
    throw new Error('step exit criteria is not evaluable; refusing to create a cycle');
  }

  if ((options.kind ?? 'base') === 'remediation') {
    // چرخهٔ ترمیمی همیشه مجاز است — زمان بیشتر برای همان هدف
    return r.insertPlanNode({
      roadmapId: step.roadmap_id,
      parentId: step.id,
      level: 'cycle',
      ordinal: existing.length + 1,
      exitCriteria: criteria,
      estLessons: { min: LESSONS_PER_CYCLE, max: LESSONS_PER_CYCLE },
      status: 'remediation',
      generatedBy: { task: 'ensureCycleNode', deterministic: true, kind: 'remediation' },
    });
  }

  // گام فعال ولی چرخه‌هایش ساخته نشده‌اند ⇒ همین حالا بساز (ورود به گام)
  if (existing.length === 0) {
    if (!outline) {
      throw new Error('roadmap outline is missing; cannot materialise step cycles');
    }
    const created = await ensureStepCycles(r, step, outline);
    const first = created[0];
    if (!first) throw new Error('step has no cycle node');
    return first;
  }

  const cap = Math.max(1, options.cyclesPerStepMax ?? 3);
  if (existing.length >= cap) {
    /**
     * ⚠️ سقف چرخه‌های برنامه‌ریزی‌شده پر شده و گام هم عبور نکرده ⇒ تمدید
     * زمان (چرخهٔ ترمیمی)، نه شکست تولید. `C7` صریح است: شکست مکرر یعنی
     * زمان بیشتر، هرگز هدف کمتر یا خطای کاربر.
     */
    console.warn('[curriculum] cycles_per_step cap reached; extending with remediation');
    return r.insertPlanNode({
      roadmapId: step.roadmap_id,
      parentId: step.id,
      level: 'cycle',
      ordinal: existing.length + 1,
      exitCriteria: criteria,
      estLessons: { min: LESSONS_PER_CYCLE, max: LESSONS_PER_CYCLE },
      status: 'remediation',
      generatedBy: { task: 'ensureCycleNode', deterministic: true, kind: 'remediation', reason: 'cap' },
    });
  }

  const created = await r.insertPlanNode({
    roadmapId: step.roadmap_id,
    parentId: step.id,
    level: 'cycle',
    ordinal: existing.length + 1,
    exitCriteria: criteria,
    estLessons: step.est_lessons,
    status: 'active',
    generatedBy: { task: 'ensureCycleNode', deterministic: true },
  });
  return created;
}

/**
 * پیشبرد پس از عبور از یک گام: گام بعدی همان ایستگاه، وگرنه ایستگاه بعد.
 * ⚠️ این تابع هرگز هدف را پایین نمی‌آورد؛ فقط ترتیب را جلو می‌برد (C7).
 */
export async function advanceAfterStepComplete(
  r: ContentRepository,
  step: PlanNodeRow
): Promise<{ nextStepId: string | null; nextStationId: string | null }> {
  await r.updatePlanNodeStatus(step.id, 'completed');
  if (!step.parent_id) return { nextStepId: null, nextStationId: null };

  const siblings = (await r.getPlanNodes(step.roadmap_id, 'step'))
    .filter((n) => n.parent_id === step.parent_id)
    .sort((a, b) => a.ordinal - b.ordinal);

  const nextStep = siblings.find(
    (n) => n.id !== step.id && (n.status === 'planned' || n.status === 'active')
  );
  if (nextStep) {
    if (nextStep.status === 'planned') {
      await r.updatePlanNodeStatus(nextStep.id, 'active');
    }
    return { nextStepId: nextStep.id, nextStationId: step.parent_id };
  }

  await r.updatePlanNodeStatus(step.parent_id, 'completed');
  const nextStation = await ensureActiveStation(r, step.roadmap_id);
  return { nextStepId: null, nextStationId: nextStation?.id ?? null };
}

/**
 * قفل نقشه پس از بستن چرخهٔ اول — از این پس فقط amendment مجاز است (C6).
 * ایدمپوتنت و بی‌صدا: اگر نقشه قبلاً قفل شده باشد کاری نمی‌کند.
 */
export async function lockRoadmapAfterFirstCycle(
  r: ContentRepository,
  roadmapId: string
): Promise<boolean> {
  const roadmap = await r.getCurrentRoadmapById(roadmapId);
  if (!roadmap || roadmap.status !== 'draft') return false;
  await r.updateRoadmapStatus(roadmapId, 'locked');
  return true;
}

// ═════════════════════════════════════════════════════════════════════
// ۴. نمای نقشه برای اپ (DTO)
// ═════════════════════════════════════════════════════════════════════

export interface RoadmapCycleDto {
  ordinal: number;
  title: string;
  focus: string;
  status: PlanNodeRow['status'];
  /** چرخه‌ای که همین حالا در جریان است */
  isCurrent: boolean;
}

export interface RoadmapStepDto {
  id: string | null;
  ordinal: number;
  title: string;
  competency: string;
  status: PlanNodeRow['status'];
  totalCycles: number;
  completedCycles: number;
  isCurrent: boolean;
  cycles: RoadmapCycleDto[];
}

export interface RoadmapStationDto {
  id: string | null;
  ordinal: number;
  title: string;
  canDo: string;
  status: PlanNodeRow['status'];
  totalSteps: number;
  completedSteps: number;
  isCurrent: boolean;
  /** فقط ایستگاه جاری گام‌هایش را کامل می‌آورد؛ بقیه شمارش خلاصه دارند */
  steps: RoadmapStepDto[];
}

export interface RoadmapPositionDto {
  stationOrdinal: number;
  stationTitle: string;
  stepOrdinal: number;
  stepTitle: string;
  competency: string;
  cycleOrdinal: number;
  cycleTitle: string;
  cycleFocus: string;
  /** روز ۱..۷ در چرخهٔ جاری */
  dayNumber: number | null;
}

export interface RoadmapDto {
  status: RoadmapRow['status'];
  locked: boolean;
  outcome: string;
  canDo: string[];
  itemSet: string[];
  taskBattery: { type: string; rubricId: string; passScore: number }[];
  estimate: { cyclesMin: number; cyclesMax: number; assumptions: string[] };
  /** درصد پیشرفت بر مبنای چرخه‌های تمام‌شده */
  progressPct: number;
  totalCycles: number;
  completedCycles: number;
  stations: RoadmapStationDto[];
  current: RoadmapPositionDto | null;
}

export interface BuildRoadmapDtoInput {
  roadmap: RoadmapRow;
  nodes: readonly PlanNodeRow[];
  /** روز جاری چرخه (۱..۷) — اگر معلوم باشد */
  dayNumber?: number | null;
  /** شمارهٔ چرخهٔ در جریان — برای علامت‌گذاری «همین حالا» */
  currentCycleNumber?: number | null;
}

function asNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * ساخت نمای نقشه از طرح (عنوان‌ها) + گره‌ها (وضعیت‌ها).
 *
 * ⚠️ چرا این تابع خالص است: نمای نقشه چیزی است که کاربر هر روز می‌بیند.
 * اگر منطقش به DB گره بخورد، نمی‌توان با تست قفل کرد که «ایستگاه جاری،
 * گام جاری و چرخهٔ جاری درست علامت خورده‌اند».
 */
export function buildRoadmapDto(input: BuildRoadmapDtoInput): RoadmapDto | null {
  const outline = parseOutline(input.roadmap.endpoint);
  if (!outline) return null;

  const endpoint = input.roadmap.endpoint as Record<string, unknown>;
  const estimate = input.roadmap.estimate as Record<string, unknown>;

  const stations = [...input.nodes].filter((n) => n.level === 'station');
  const steps = [...input.nodes].filter((n) => n.level === 'step');
  const cycles = [...input.nodes].filter((n) => n.level === 'cycle');

  const stationNode = (ordinal: number) =>
    stations.find((n) => n.ordinal === ordinal) ?? null;
  const stepNodes = (stationId: string | null) =>
    stationId ? steps.filter((n) => n.parent_id === stationId) : [];
  const cycleNodes = (stepId: string | null) =>
    stepId ? cycles.filter((n) => n.parent_id === stepId) : [];

  let completedCycles = 0;
  let totalCycles = 0;
  let currentStationOrdinal: number | null = null;

  const stationDtos: RoadmapStationDto[] = outline.stations.map((station) => {
    const node = stationNode(station.ordinal);
    const nodeSteps = stepNodes(node?.id ?? null);

    const stepDtos: RoadmapStepDto[] = station.steps.map((step) => {
      const stepNode = nodeSteps.find((n) => n.ordinal === step.ordinal) ?? null;
      const nodeCycles = cycleNodes(stepNode?.id ?? null);

      const cycleDtos: RoadmapCycleDto[] = step.cycles.map((cycle) => {
        const cycleNode = nodeCycles.find((n) => n.ordinal === cycle.ordinal) ?? null;
        const status: PlanNodeRow['status'] = cycleNode?.status ?? 'planned';
        totalCycles += 1;
        if (status === 'completed') completedCycles += 1;
        return {
          ordinal: cycle.ordinal,
          title: cycle.titleUi || cycle.title,
          focus: cycle.focusUi || cycle.focus,
          status,
          isCurrent: false,
        };
      });

      const stepCompleted = cycleDtos.filter((c) => c.status === 'completed').length;
      const isCurrent =
        (stepNode?.status === 'active' || stepNode?.status === 'remediation') &&
        stepCompleted < cycleDtos.length;

      return {
        id: stepNode?.id ?? null,
        ordinal: step.ordinal,
        title: step.titleUi || step.title,
        competency: step.competencyUi || step.competency,
        status: stepNode?.status ?? 'planned',
        totalCycles: cycleDtos.length,
        completedCycles: stepCompleted,
        isCurrent,
        cycles: cycleDtos,
      };
    });

    const completedSteps = stepDtos.filter((s) => s.status === 'completed').length;
    const stationStatus: PlanNodeRow['status'] = node?.status ?? 'planned';

    // ایستگاه جاری = فعال، یا اولین ایستگاهی که تمام نشده
    if (currentStationOrdinal == null) {
      if (stationStatus === 'active' || stationStatus === 'remediation') {
        currentStationOrdinal = station.ordinal;
      }
    }

    return {
      id: node?.id ?? null,
      ordinal: station.ordinal,
      title: station.titleUi || station.title,
      canDo: station.canDoUi || station.canDo,
      status: stationStatus,
      totalSteps: stepDtos.length,
      completedSteps,
      isCurrent: stationStatus === 'active' || stationStatus === 'remediation',
      steps: stepDtos,
    };
  });

  // اگر هیچ ایستگاهی «فعال» نبود (همه پیش‌برنامه‌ریزی‌شده)، اولین ناتمام جاری است
  if (currentStationOrdinal == null) {
    const firstOpen = stationDtos.find((s) => s.status !== 'completed');
    if (firstOpen) {
      currentStationOrdinal = firstOpen.ordinal;
      firstOpen.isCurrent = true;
    }
  }

  const currentStation = stationDtos.find((s) => s.ordinal === currentStationOrdinal) ?? null;

  // گام جاری در ایستگاه جاری
  let currentStep: RoadmapStepDto | null = null;
  if (currentStation) {
    currentStep =
      currentStation.steps.find((s) => s.isCurrent) ??
      currentStation.steps.find((s) => s.status !== 'completed') ??
      null;
    if (currentStep) {
      currentStep.isCurrent = true;
    }
  }

  // چرخهٔ جاری در گام جاری
  let currentCycle: RoadmapCycleDto | null = null;
  if (currentStep) {
    currentCycle =
      currentStep.cycles.find((c) => c.status === 'active' || c.status === 'remediation') ??
      currentStep.cycles.find((c) => c.status !== 'completed') ??
      null;
    if (currentCycle) {
      currentCycle.isCurrent = true;
    }
  }

  const canDoRaw = endpoint['canDo'];
  const itemSetRaw = endpoint['itemSet'];
  const batteryRaw = endpoint['taskBattery'];

  const dto: RoadmapDto = {
    status: input.roadmap.status,
    locked: input.roadmap.status === 'locked',
    outcome: String(endpoint['outcome'] ?? ''),
    canDo: Array.isArray(canDoRaw)
      ? canDoRaw.filter((x): x is string => typeof x === 'string')
      : outline.stations.map((s) => s.canDoUi || s.canDo).filter(Boolean),
    itemSet: Array.isArray(itemSetRaw)
      ? itemSetRaw.filter((x): x is string => typeof x === 'string')
      : [],
    taskBattery: Array.isArray(batteryRaw)
      ? (batteryRaw as Record<string, unknown>[]).map((t) => ({
          type: String(t['type'] ?? 'scenario'),
          rubricId: String(t['rubricId'] ?? ''),
          passScore: asNumber(t['passScore'], 0.7),
        }))
      : [],
    estimate: {
      cyclesMin: asNumber(estimate['cyclesMin'], outline.totalCycles),
      cyclesMax: asNumber(estimate['cyclesMax'], outline.totalCycles),
      assumptions: Array.isArray(estimate['assumptions'])
        ? (estimate['assumptions'] as unknown[]).filter(
            (x): x is string => typeof x === 'string'
          )
        : [],
    },
    progressPct:
      totalCycles > 0 ? Math.round((completedCycles / totalCycles) * 100) : 0,
    totalCycles,
    completedCycles,
    stations: stationDtos,
    current:
      currentStation && currentStep && currentCycle
        ? {
            stationOrdinal: currentStation.ordinal,
            stationTitle: currentStation.title,
            stepOrdinal: currentStep.ordinal,
            stepTitle: currentStep.title,
            competency: currentStep.competency,
            cycleOrdinal: currentCycle.ordinal,
            cycleTitle: currentCycle.title,
            cycleFocus: currentCycle.focus,
            dayNumber: input.dayNumber ?? null,
          }
        : null,
  };

  return dto;
}

/** نگهبان رسمی تغییر نقشهٔ قفل‌شده — amendment بدون دلیل رد می‌شود. */
export function guardAmendment(
  roadmapStatus: RoadmapRow['status'],
  type: AmendmentType,
  input: { reason: string; before: Record<string, unknown>; after: Record<string, unknown> }
) {
  return applyAmendment(roadmapStatus, type, input);
}
