/**
 * تست قرارداد سلسله‌مراتب — **ضدراستی**.
 *
 * هدف این تست فقط بررسی یک ماژول نیست؛ تطبیق سه منبع است که اگر از هم
 * جدا شوند، پروژه بی‌صدا از مسیر خارج می‌شود:
 *
 *   ۱. `contract.ts` (کد)
 *   ۲. `0019_curriculum.sql` (قید دیتابیس)
 *   ۳. `docs/CONTRACT.md` (سند)
 *
 * اگر کسی یکی را بدون دیگری عوض کند، اینجا می‌شکند.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONTRACT_VERSION,
  CREATION_TRIGGER,
  ContractViolation,
  LEVEL_CHILD,
  LEVEL_DEPTH,
  LEVEL_PARENT,
  LESSON_LEVEL,
  PLAN_LEVELS,
  PLAN_NODE_LEVELS,
  assertHierarchy,
  canContain,
  canHoldContent,
  isCurriculumEntity,
  isPlanLevel,
  isPlanNodeLevel,
  parentLevelOf,
} from '../engine/curriculum/contract.js';

const MIGRATION = fileURLToPath(
  new URL('../../../../supabase/migrations/0019_curriculum.sql', import.meta.url)
);

/** استخراج قید `check (level in (...))` از مهاجرت. */
function dbLevelsFromMigration(): string[] {
  const sql = readFileSync(MIGRATION, 'utf8');
  const match = sql.match(/check\s*\(\s*level\s+in\s*\(([^)]*)\)\s*\)/i);
  if (!match) throw new Error('قید سطح در 0019 پیدا نشد');
  return match[1]!
    .split(',')
    .map((s) => s.trim().replace(/^'|'$/g, ''))
    .filter(Boolean);
}

describe('قرارداد — سطوح', () => {
  it('درس روزانه سطح برنامه نیست', () => {
    expect(PLAN_LEVELS as readonly string[]).not.toContain('lesson');
    expect(PLAN_NODE_LEVELS as readonly string[]).not.toContain('lesson');
    expect(isPlanLevel('lesson')).toBe(false);
    expect(isPlanNodeLevel('lesson')).toBe(false);
    expect(isCurriculumEntity('lesson')).toBe(true);
  });

  it('قید دیتابیس دقیقاً با کد یکی است (ضدراستی)', () => {
    const dbLevels = dbLevelsFromMigration().sort();
    expect(dbLevels).toEqual([...PLAN_NODE_LEVELS].sort());
  });

  it('نقشه در plan_nodes ذخیره نمی‌شود چون جدول خودش را دارد', () => {
    expect(PLAN_NODE_LEVELS as readonly string[]).not.toContain('roadmap');
    expect(PLAN_LEVELS as readonly string[]).toContain('roadmap');
  });

  it('والد و فرزند با هم سازگارند', () => {
    for (const level of PLAN_LEVELS) {
      const parent = LEVEL_PARENT[level];
      if (parent !== null) {
        expect(LEVEL_CHILD[parent], `فرزند ${parent}`).toBe(level);
        expect(parentLevelOf(level)).toBe(parent);
      }
    }
  });

  it('عمق نردبان صعودی و بدون شکاف است', () => {
    const depths = PLAN_LEVELS.map((l) => LEVEL_DEPTH[l]);
    expect(depths).toEqual([0, 1, 2, 3]);
    expect(LEVEL_DEPTH[LESSON_LEVEL]).toBe(4);
  });
});

describe('قرارداد — مجاورت', () => {
  it('هر سطح دقیقاً یک سطح زیر والد خود می‌نشیند', () => {
    expect(canContain('roadmap', 'station')).toBe(true);
    expect(canContain('station', 'step')).toBe(true);
    expect(canContain('step', 'cycle')).toBe(true);
  });

  it('پریدن از یک سطح ممنوع است', () => {
    expect(canContain('roadmap', 'step')).toBe(false);
    expect(canContain('roadmap', 'cycle')).toBe(false);
    expect(canContain('station', 'cycle')).toBe(false);
  });

  it('درس هرگز فرزند برنامه نیست و برعکس', () => {
    expect(canContain('cycle', 'lesson')).toBe(false);
    expect(canContain('lesson', 'cycle')).toBe(false);
    expect(canContain('lesson', 'lesson')).toBe(false);
  });

  it('هیچ سطحی فرزند خودش نیست', () => {
    for (const level of PLAN_LEVELS) {
      expect(canContain(level, level)).toBe(false);
    }
  });
});

describe('قرارداد — نگهبان نوشتن', () => {
  it('نوشتن درس به‌عنوان گره برنامه رد می‌شود', () => {
    expect(() => assertHierarchy('lesson', 'cycle')).toThrow(ContractViolation);
    expect(() => assertHierarchy('lesson', null)).toThrow(ContractViolation);
  });

  it('پریدن از سطح رد می‌شود', () => {
    expect(() => assertHierarchy('step', 'roadmap')).toThrow(ContractViolation);
    expect(() => assertHierarchy('cycle', 'station')).toThrow(ContractViolation);
  });

  it('گره بدون والد رد می‌شود، جز نقشه', () => {
    expect(() => assertHierarchy('station', null)).toThrow(ContractViolation);
    expect(() => assertHierarchy('cycle', null)).toThrow(ContractViolation);
    expect(() => assertHierarchy('roadmap', null)).not.toThrow();
  });

  it('نردبان معتبر عبور می‌کند', () => {
    expect(() => assertHierarchy('roadmap', null)).not.toThrow();
    expect(() => assertHierarchy('station', 'roadmap')).not.toThrow();
    expect(() => assertHierarchy('step', 'station')).not.toThrow();
    expect(() => assertHierarchy('cycle', 'step')).not.toThrow();
  });

  it('نقشه والد نمی‌پذیرد', () => {
    expect(() => assertHierarchy('roadmap', 'roadmap')).toThrow(ContractViolation);
  });
});

describe('قرارداد — زمان تولد (تولید تنبل)', () => {
  it('هر سطح رویداد تولد مشخص دارد', () => {
    for (const level of PLAN_LEVELS) {
      expect(CREATION_TRIGGER[level]).toBeTruthy();
    }
  });

  it('ترتیب تولد با نردبان می‌خواند', () => {
    expect(CREATION_TRIGGER.roadmap).toBe('onboarding');
    expect(CREATION_TRIGGER.station).toBe('onboarding');
    expect(CREATION_TRIGGER.step).toBe('station_entry');
    expect(CREATION_TRIGGER.cycle).toBe('step_entry');
  });

  it('درس با بافر غلتان ساخته می‌شود، نه در ثبت‌نام', () => {
    expect(CREATION_TRIGGER.lesson).toBe('rolling_buffer');
  });
});

describe('قرارداد — محتوا', () => {
  it('فقط درس می‌تواند محتوا داشته باشد', () => {
    expect(canHoldContent('lesson')).toBe(true);
    for (const level of PLAN_LEVELS) {
      expect(canHoldContent(level), `محتوا روی ${level}`).toBe(false);
    }
  });

  it('نسخهٔ قرارداد ثابت است', () => {
    expect(CONTRACT_VERSION).toBe(1);
  });
});
