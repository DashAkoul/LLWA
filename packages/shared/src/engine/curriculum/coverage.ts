/**
 * اعتبارسنج پوشش (coverage validator) — قلب «برنامهٔ قابل دفاع».
 *
 * قاعده: اتحاد معیارهای فرزندان باید معیار والد را بپوشاند؛ پیش‌نیازها فقط به
 * خواهر/برادر قبلی اشاره کنند؛ سقف تعداد فرزند و سقف زمان رعایت شود.
 *
 * خروجی، «فهرست خطا» است نه پرتاب استثنا — چون همین خطاها باید به تولیدکننده
 * (مدل یا قالب) برگردند تا خروجی نامعتبر هرگز به‌عنوان نسخهٔ فعال ذخیره نشود.
 */
import { isEvaluable } from './criteria.js';
import type {
  CurriculumIssue,
  CurriculumLevel,
  NodeSpec,
} from './types.js';

export interface CoverageLimits {
  /** شناسهٔ آیتم‌های موجود در کتابخانه */
  knownItems: ReadonlySet<string>;
  /** سقف تعداد فرزند برای هر سطح، مثل { station: [3, 6] } */
  caps?: Partial<Record<CurriculumLevel, readonly [number, number]>>;
}

function prereqOrderViolated(children: readonly NodeSpec[]): boolean {
  const seen = new Set<string>();
  for (const child of children) {
    for (const prereq of child.prerequisites ?? []) {
      if (!seen.has(prereq)) return true;
    }
    seen.add(child.id);
  }
  return false;
}

function coveredItems(children: readonly NodeSpec[]): Set<string> {
  const covered = new Set<string>();
  for (const child of children) {
    if (child.criteria.kind !== 'items') continue;
    for (const item of child.criteria.items) covered.add(item);
  }
  return covered;
}

/**
 * اعتبارسنجی فرزندان یک گره. خروجی خالی = معتبر.
 *
 * ⚠️ معیارهای `metrics` آیتم پوشش نمی‌دهند (چون آیتم مشخصی ندارند)؛ اگر والد
 * معیار آیتمی داشته باشد، فرزند سنجه‌ای چیزی نمی‌پوشاند و MISSING_COVERAGE
 * درست گزارش می‌شود.
 */
export function validateChildren(
  parent: NodeSpec,
  children: readonly NodeSpec[],
  limits: CoverageLimits
): CurriculumIssue[] {
  const issues: CurriculumIssue[] = [];

  if (parent.criteria.kind === 'items') {
    const covered = coveredItems(children);
    const missing = parent.criteria.items.filter((item) => !covered.has(item)).sort();
    if (missing.length > 0) {
      issues.push({ code: 'MISSING_COVERAGE', detail: `missing items: ${missing.join(', ')}` });
    }
  }

  for (const child of children) {
    if (!isEvaluable(child.criteria)) {
      issues.push({ code: 'NOT_EVALUABLE', detail: `node ${child.id} has no evaluable criteria` });
    }
    if (child.criteria.kind === 'items') {
      const unknown = child.criteria.items
        .filter((item) => !limits.knownItems.has(item))
        .sort();
      if (unknown.length > 0) {
        issues.push({
          code: 'UNKNOWN_ITEM',
          detail: `node ${child.id} references unknown items: ${unknown.join(', ')}`,
        });
      }
    }
  }

  if (prereqOrderViolated(children)) {
    issues.push({ code: 'PREREQ_ORDER', detail: 'a prerequisite references a later sibling' });
  }

  const cap = limits.caps?.[parent.level];
  if (cap !== undefined && (children.length < cap[0] || children.length > cap[1])) {
    issues.push({
      code: 'SIZE_CAP',
      detail: `${children.length} children for ${parent.level} outside cap ${cap[0]}..${cap[1]}`,
    });
  }

  const childrenMax = children.reduce((sum, child) => sum + child.estLessons.max, 0);
  if (childrenMax > parent.estLessons.max) {
    issues.push({
      code: 'TIME_BUDGET',
      detail: `children need ${childrenMax} lessons max, parent allows ${parent.estLessons.max}`,
    });
  }

  return issues;
}

/** آیا گره‌های فرزند، همهٔ آیتم‌های والد را می‌پوشانند؟ (بدون بررسی‌های دیگر) */
export function covers(parent: NodeSpec, children: readonly NodeSpec[]): boolean {
  if (parent.criteria.kind !== 'items') return true;
  const covered = coveredItems(children);
  return parent.criteria.items.every((item) => covered.has(item));
}
