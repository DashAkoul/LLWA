/**
 * انتخاب قطعی آیتم‌های چرخه از کتابخانهٔ محتوا.
 *
 * چرا؟
 * ─────
 * گره‌های گام/چرخه در `plan_nodes` فقط معیار سنجه‌ای دارند
 * (`{kind:'metrics', minAccuracy, ...}`) — چون نقشه از روی نقشهٔ یادگیری
 * ساخته می‌شود که آیتم مشخصی ندارد. ولی اسکلت قطعی چرخه (`buildSkeleton`)
 * برای پر کردن روزها به فهرست کد آیتم نیاز دارد (`{kind:'items', items}`).
 * بدون این تبدیل، اسکلت همیشه خالی می‌شد و مسیر قطعی هیچ‌وقت کار نمی‌کرد.
 *
 * همه‌چیز اینجا **تابع خالص** است: همان ورودی → همان خروجی، بدون Date،
 * بدون تصادف، بدون فراخوانی مدل (C13/C10).
 */
import type {
  ExitCriteria,
  ItemExitCriteria,
  MetricExitCriteria,
} from '@llwa/shared/curriculum';

/**
 * حداکثر آیتم تازه‌ای که یک چرخه از کتابخانه برمی‌دارد.
 * سقف واقعی از `planLessonLoad` می‌آید: روزهای آموزشی × آیتم‌های هر درس.
 * با `newItemsPerLesson = {15:5, 30:9}` و ۵ روز آموزشی ⇒ حداکثر ۴۵.
 */
export const CYCLE_ITEM_WINDOW = 45;

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/**
 * پنجرهٔ چرخه‌ای از کتابخانه: هر چرخه یک برش تازه می‌گیرد و با رسیدن به
 * انتهای کتابخانه به ابتدای آن برمی‌گردد (چرخه).
 */
export function pickCycleItems(
  pool: readonly string[],
  cycleNumber: number,
  window: number = CYCLE_ITEM_WINDOW
): string[] {
  if (pool.length === 0) return [];
  const size = Math.max(1, Math.min(window, pool.length));
  const cycle = Math.max(1, Math.floor(cycleNumber) || 1);
  const offset = ((cycle - 1) * size) % pool.length;
  const out: string[] = [];
  for (let i = 0; i < size; i += 1) {
    out.push(pool[(offset + i) % pool.length]!);
  }
  return out;
}

/** معیار سنجه‌ای گام + آیتم‌های انتخاب‌شده → معیار آیتمی قابل ارزیابی (C3) */
export function toItemCriteria(
  metric: MetricExitCriteria,
  items: readonly string[]
): ItemExitCriteria {
  const threshold = clamp01(metric.minAccuracy / 100);
  return {
    kind: 'items',
    items: [...items],
    masteryThreshold: threshold,
    evaluator: 'rule',
    transferTask: { type: 'scenario', rubricId: 'transfer', passScore: threshold },
  };
}

/**
 * خروجی `null` یعنی کتابخانه برای این چرخه آیتم منتشرشده ندارد → فراخوان
 * باید به مسیر AI برگردد (نه اینکه چرخهٔ خالی منتشر کند).
 */
export function resolveCycleCriteria(
  nodeCriteria: ExitCriteria,
  pool: readonly string[],
  cycleNumber: number,
  window: number = CYCLE_ITEM_WINDOW
): ExitCriteria | null {
  if (nodeCriteria.kind === 'items') {
    return nodeCriteria.items.length > 0 ? nodeCriteria : null;
  }
  const items = pickCycleItems(pool, cycleNumber, window);
  if (items.length === 0) return null;
  return toItemCriteria(nodeCriteria, items);
}
