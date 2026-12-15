import { describe, expect, it } from 'vitest';
import {
  buildContentVersionRefs,
  estimateLessonSeconds,
  lessonItemCodes,
} from '../lesson-metrics';

describe('lesson-metrics — est_seconds و content_version_refs', () => {
  it('زمان تخمینی = آیتم‌های تازه × ثانیهٔ آیتم + پرسش‌ها × ثانیهٔ پرسش', () => {
    const part1 = { items: [{ term: 'run' }, { term: 'walk' }, { term: 'jump' }] };
    const part2 = { questions: [{ id: 'q1' }, { id: 'q2' }] };
    const secs = estimateLessonSeconds(part1, part2);
    // 3 آیتم × 60 + 2 پرسش × ثانیهٔ پیش‌فرض موتور
    expect(secs).toBeGreaterThanOrEqual(180);
    expect(secs).toBeLessThanOrEqual(180 + 120);
  });

  it('ورودی خالی → صفر', () => {
    expect(estimateLessonSeconds({}, {})).toBe(0);
    expect(estimateLessonSeconds(null, null)).toBe(0);
  });

  it('شناسهٔ آیتم‌ها بدون تکرار و با trim', () => {
    expect(
      lessonItemCodes({ items: [{ term: ' run ' }, { term: 'run' }, { term: 'walk' }] })
    ).toEqual(['run', 'walk']);
  });

  it('content_version_refs شامل نسخه و آیتم‌هاست', () => {
    const refs = buildContentVersionRefs({ items: [{ term: 'run' }] }, 12);
    expect(refs).toEqual({ contentVersion: 12, itemCodes: ['run'] });
    expect(buildContentVersionRefs(null, null)).toEqual({ contentVersion: null, itemCodes: [] });
  });
});
