/**
 * پل بین «نقشهٔ یادگیری» فعلی LLWA و موتور برنامهٔ درسی.
 *
 * LLWA نقشه را قطعی از قالب‌ها می‌سازد (`buildLearningMap`) و معیار هر مرحله
 * را به‌صورت سنجه‌های تجمیعی نگه می‌دارد (`StageCriteria`). اینجا همان مراحل
 * به `NodeSpec` تبدیل می‌شوند تا اعتبارسنج پوشش و ماشین حالت روی نقشهٔ واقعی
 * اجرا شود — بدون تغییر مدل دادهٔ موجود.
 */
import { CYCLE_LENGTH_DAYS } from '../../constants/index.js';
import type { LearningMap, MapStage } from '../../types/index.js';
import { validateChildren } from './coverage.js';
import type { CurriculumIssue, NodeSpec } from './types.js';

/** هر چرخهٔ LLWA دقیقاً ۷ درس دارد */
export const LESSONS_PER_CYCLE = CYCLE_LENGTH_DAYS;

function stageToNode(stage: MapStage): NodeSpec {
  const lessons = Math.max(1, Math.round(stage.estimatedCycles)) * LESSONS_PER_CYCLE;
  return {
    id: stage.id,
    level: 'station',
    criteria: {
      kind: 'metrics',
      minAccuracy: stage.criteria.minAccuracy,
      minMasteredTerms: stage.criteria.minMasteredTerms,
      maxWeakTerms: stage.criteria.maxWeakTerms,
    },
    estLessons: { min: lessons, max: lessons },
    prerequisites: [...stage.prerequisites],
  };
}

function sortedStages(map: LearningMap): MapStage[] {
  return [...map.stages].sort((a, b) => a.order - b.order);
}

/**
 * نقشه → گره‌ها.
 *
 * والد (سطح roadmap) معیار «مرحلهٔ پایانی» را می‌گیرد، چون رسیدن به نتیجهٔ
 * نهایی یعنی عبور از آخرین مرحله. بودجهٔ زمانی والد = مجموع فرزندان، تا
 * بررسی TIME_BUDGET فقط وقتی معنا پیدا کند که فراخوان بودجهٔ کوچک‌تری بدهد.
 */
export function learningMapToNodeSpecs(
  map: LearningMap
): { parent: NodeSpec; stages: NodeSpec[] } {
  const ordered = sortedStages(map);
  const stages = ordered.map(stageToNode);
  const totalLessons = stages.reduce((sum, node) => sum + node.estLessons.max, 0);
  const last = ordered[ordered.length - 1];

  return {
    parent: {
      id: `map:${map.id}`,
      level: 'roadmap',
      criteria: last
        ? {
            kind: 'metrics',
            minAccuracy: last.criteria.minAccuracy,
            minMasteredTerms: last.criteria.minMasteredTerms,
            maxWeakTerms: last.criteria.maxWeakTerms,
          }
        : { kind: 'metrics', minAccuracy: 0, minMasteredTerms: 0, maxWeakTerms: 0 },
      estLessons: { min: totalLessons, max: totalLessons },
    },
    stages,
  };
}

export interface ValidateMapOptions {
  /** سقف تعداد مراحل، مثل [2, 8] */
  caps?: readonly [number, number];
  /** بودجهٔ درسی کل مسیر؛ اگر بدهی، TIME_BUDGET واقعی سنجیده می‌شود */
  totalLessonBudget?: number;
}

/**
 * اعتبارسنجی نقشهٔ یادگیری با قواعد موتور برنامه.
 *
 * چیزهایی که LLWA قبلاً بررسی نمی‌کرد و اینجا گرفته می‌شود:
 *  - شناسهٔ تکراری مرحله، ترتیب تکراری، `currentStageId` ناموجود
 *  - پیش‌نیازِ ناموجود یا پیش‌نیازی که به مرحلهٔ بعدی اشاره می‌کند
 *  - سنجه‌های نامعتبر (دقت بیرون از ۰..۱۰۰، برآورد چرخهٔ کمتر از ۱)
 *  - سقف تعداد مراحل و بودجهٔ زمانی
 */
export function validateLearningMap(
  map: LearningMap,
  options: ValidateMapOptions = {}
): CurriculumIssue[] {
  const issues: CurriculumIssue[] = [];
  const ids = new Set<string>();

  for (const stage of map.stages) {
    if (ids.has(stage.id)) {
      issues.push({ code: 'DUPLICATE_ID', detail: `duplicate stage id ${stage.id}` });
    }
    ids.add(stage.id);
  }

  const orders = map.stages.map((stage) => stage.order);
  if (new Set(orders).size !== orders.length) {
    issues.push({
      code: 'BAD_ORDER',
      detail: `stage order values must be unique, got ${orders.join(',')}`,
    });
  }

  if (!map.stages.some((stage) => stage.id === map.currentStageId)) {
    issues.push({
      code: 'MISSING_STAGE',
      detail: `currentStageId ${map.currentStageId} is not one of the map stages`,
    });
  }

  for (const stage of map.stages) {
    if (!Number.isFinite(stage.estimatedCycles) || stage.estimatedCycles < 1) {
      issues.push({
        code: 'BAD_CRITERIA',
        detail: `stage ${stage.id} has estimatedCycles < 1`,
      });
    }
    for (const prereq of stage.prerequisites) {
      if (!ids.has(prereq)) {
        issues.push({
          code: 'MISSING_PREREQ',
          detail: `stage ${stage.id} requires unknown stage ${prereq}`,
        });
      }
    }
  }

  const { parent, stages } = learningMapToNodeSpecs(map);
  const withBudget: NodeSpec =
    options.totalLessonBudget !== undefined
      ? { ...parent, estLessons: { min: 0, max: options.totalLessonBudget } }
      : parent;

  issues.push(
    ...validateChildren(withBudget, stages, {
      knownItems: new Set<string>(),
      caps: options.caps ? { station: options.caps } : undefined,
    })
  );

  return issues;
}
