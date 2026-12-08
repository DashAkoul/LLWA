/**
 * تثبیت (mastery) + ارزیابی گره/چرخه + انتخاب remediation + تشخیص (diagnostics).
 *
 * قواعد سخت:
 *   - شکست مکرر ⇒ **تمدید زمان** با فرمت متفاوت، هرگز پایین آوردن هدف.
 *   - تشخیص (diagnostics) دقیقاً یک‌بار و در لحظهٔ عبور از آستانه اجرا می‌شود.
 *   - تثبیت یک آیتم سه شرط دارد: جعبه، تعداد موفقیت تولیدی، تعداد روز متمایز.
 */
import type {
  CycleRulesConfig,
  ItemStateView,
  MasteryConfig,
} from './types.js';

// ─────────────────────────────────────────────────────────────────────
// ۱. تثبیت آیتم
// ─────────────────────────────────────────────────────────────────────

export function itemMastered(state: ItemStateView, cfg: MasteryConfig): boolean {
  return (
    state.box >= cfg.item.minBox &&
    state.productionSuccesses >= cfg.item.minProductionSuccesses &&
    new Set(state.successDays).size >= cfg.item.minDistinctCalendarDays
  );
}

/** سهم آیتم‌های تثبیت‌شده در یک مجموعه (۰..۱) */
export function masteredShare(
  items: readonly string[],
  states: Readonly<Record<string, ItemStateView>>,
  cfg: MasteryConfig
): number {
  if (items.length === 0) return 0;
  const mastered = items.filter((item) => {
    const state = states[item];
    return state !== undefined && itemMastered(state, cfg);
  }).length;
  return mastered / items.length;
}

/** آیا سهم تثبیت به آستانهٔ خروج گره رسیده است؟ */
export function nodeItemsOk(
  items: readonly string[],
  states: Readonly<Record<string, ItemStateView>>,
  cfg: MasteryConfig
): boolean {
  if (items.length === 0) return false;
  return masteredShare(items, states, cfg) >= cfg.nodeExitThreshold;
}

/** عبور از گره = تثبیت آیتم‌ها **و** قبولی تسک انتقال */
export function nodePassed(
  items: readonly string[],
  states: Readonly<Record<string, ItemStateView>>,
  cfg: MasteryConfig,
  transferScore: number,
  passScore?: number
): boolean {
  const threshold = passScore ?? cfg.transferTaskPassScore;
  return nodeItemsOk(items, states, cfg) && transferScore >= threshold;
}

// ─────────────────────────────────────────────────────────────────────
// ۲. تصمیم بعد از بستن چرخه
// ─────────────────────────────────────────────────────────────────────

export const NEXT_ACTION_STEP_COMPLETE = 'step_complete';
export const NEXT_ACTION_NEXT_BASE = 'next_base_cycle';
export const NEXT_ACTION_REMEDIATION = 'remediation';

export type NextAction =
  | typeof NEXT_ACTION_STEP_COMPLETE
  | typeof NEXT_ACTION_NEXT_BASE
  | typeof NEXT_ACTION_REMEDIATION;

export interface CycleDecision {
  action: NextAction;
  runDiagnostics: boolean;
  updateEstimate: boolean;
  adminAlert: boolean;
}

export interface EvaluateCycleInput {
  cyclePassed: boolean;
  stepComplete: boolean;
  /** تعداد remediationهای پشت‌سرهم **قبل** از این چرخه */
  consecutiveRemediations: number;
  /** تعداد چرخه‌های وارد‌شدهٔ این گام (شامل چرخهٔ جاری) */
  cyclesUsed: number;
  estimateCyclesMin: number;
  cfg: MasteryConfig;
  cycleCfg?: CycleRulesConfig;
}

export function evaluateCycle(input: EvaluateCycleInput): CycleDecision {
  const diagnosticAfter = input.cycleCfg?.remediationDiagnosticAfter ?? 2;
  const overrunFactor = input.cycleCfg?.overrunAlertFactor ?? 2;
  const adminAlert = input.cyclesUsed > overrunFactor * input.estimateCyclesMin;

  if (input.cyclePassed) {
    return {
      action: input.stepComplete ? NEXT_ACTION_STEP_COMPLETE : NEXT_ACTION_NEXT_BASE,
      runDiagnostics: false,
      updateEstimate: false,
      adminAlert,
    };
  }

  return {
    action: NEXT_ACTION_REMEDIATION,
    // تست طلایی: تشخیص دقیقاً در لحظهٔ رسیدن به آستانه، یک‌بار
    runDiagnostics: input.consecutiveRemediations === diagnosticAfter,
    updateEstimate: true,
    adminAlert,
  };
}

// ─────────────────────────────────────────────────────────────────────
// ۳. ترکیب چرخهٔ جبرانی
// ─────────────────────────────────────────────────────────────────────

export interface ItemFailure {
  itemId: string;
  /** بزرگ‌تر = بدتر */
  severity: number;
  errorTags?: readonly string[];
}

export interface RemediationPlan {
  itemIds: string[];
  activityFormat: string;
  contextVariantNos: number[];
  targetErrorTags: string[];
}

export interface ComposeRemediationInput {
  failedItems: readonly ItemFailure[];
  /** فرمت‌هایی که در چرخهٔ قبل استفاده شده‌اند (نباید تکرار شوند) */
  previousFormats: readonly string[];
  formatPool: readonly string[];
  /** تعداد دفعات دیده‌شدن هر نسخهٔ زمینه برای هر آیتم */
  variantSeenCounts?: Readonly<Record<string, Readonly<Record<number, number>>>>;
  variantsPerItem?: number;
}

export function composeRemediation(input: ComposeRemediationInput): RemediationPlan {
  const variantsPerItem = input.variantsPerItem ?? 8;
  const ordered = [...input.failedItems].sort(
    (a, b) => b.severity - a.severity || a.itemId.localeCompare(b.itemId)
  );

  const freshFormats = input.formatPool.filter((fmt) => !input.previousFormats.includes(fmt));
  const activityFormat = freshFormats[0];
  if (activityFormat === undefined) {
    throw new Error('remediation requires an activity format unused in the previous cycle');
  }

  const contextVariantNos = ordered.map((failure) => {
    const seen = input.variantSeenCounts?.[failure.itemId] ?? {};
    let best = 1;
    let bestCount = Number.POSITIVE_INFINITY;
    for (let variant = 1; variant <= variantsPerItem; variant += 1) {
      const count = seen[variant] ?? 0;
      if (count < bestCount) {
        best = variant;
        bestCount = count;
      }
    }
    return best;
  });

  const tags: string[] = [];
  for (const failure of ordered) {
    for (const tag of failure.errorTags ?? []) {
      if (!tags.includes(tag)) tags.push(tag);
    }
  }
  tags.sort((a, b) => Number(b === 'l1_transfer') - Number(a === 'l1_transfer'));

  return {
    itemIds: ordered.map((failure) => failure.itemId),
    activityFormat,
    contextVariantNos,
    targetErrorTags: tags,
  };
}

// ─────────────────────────────────────────────────────────────────────
// ۴. تشخیص (بعد از دو چرخهٔ جبرانی پشت‌سرهم)
// ─────────────────────────────────────────────────────────────────────

export const DIAG_SPLIT_LESSONS = 'split_lessons';
export const DIAG_FLAG_CONTENT = 'flag_content_for_review';
export const DIAG_PREREQ_CYCLE = 'insert_prerequisite_cycle';
export const DIAG_RETEST = 'offer_retest';

export interface DiagnosticsInput {
  sessionsPerLessonP95: number;
  maxSessionsBeforeSplitFlag: number;
  itemFailRate: number;
  itemFailRateThreshold: number;
  prerequisiteGapEvidence: boolean;
  startingLevelMismatchEvidence: boolean;
}

/**
 * چهار قاعدهٔ تشخیص، به ترتیب:
 *  ۱. درس‌ها بیش از حد طولانی‌اند → تقسیم
 *  ۲. نرخ شکست آیتم بالاست → محتوا برای بازبینی علامت‌گذاری شود
 *  ۳. شکاف پیش‌نیاز → چرخهٔ پیش‌نیاز درج شود
 *  ۴. ناهم‌خوانی سطح شروع → آزمون دوباره
 */
export function runDiagnostics(input: DiagnosticsInput): string[] {
  const actions: string[] = [];
  if (input.sessionsPerLessonP95 > input.maxSessionsBeforeSplitFlag) {
    actions.push(DIAG_SPLIT_LESSONS);
  }
  if (input.itemFailRate >= input.itemFailRateThreshold) {
    actions.push(DIAG_FLAG_CONTENT);
  }
  if (input.prerequisiteGapEvidence) {
    actions.push(DIAG_PREREQ_CYCLE);
  }
  if (input.startingLevelMismatchEvidence) {
    actions.push(DIAG_RETEST);
  }
  return actions;
}
