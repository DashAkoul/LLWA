/**
 * برآورد اندازهٔ مسیر (sizing): «چند چرخه؟» به‌صورت **بازه** + فرض‌ها.
 *
 * قاعده: هرگز یک عدد قطعی به کاربر نشان نده. بازه بعد از هر چرخه بازتنظیم
 * می‌شود و فرض‌هایش همیشه همراه آن است.
 */
import type { CycleRulesConfig, LessonRulesConfig } from './types.js';

export interface EndpointEstimate {
  cyclesMin: number;
  cyclesMax: number;
  newItemsPerCycle: number;
  assumptions: string[];
}

export interface EstimateCyclesInput {
  endpointItems: number;
  dailyMinutes: number;
  lesson: Pick<LessonRulesConfig, 'allowedMinutes' | 'newItemsPerLesson'>;
  cycle?: Pick<CycleRulesConfig, 'teachingDays' | 'remediationEstimateFactor'>;
}

/**
 * cyclesMin = ceil(items / (آیتم تازه در درس × روزهای آموزشی))
 * cyclesMax = ceil(cyclesMin × ضریب remediation)
 */
export function estimateCycles(input: EstimateCyclesInput): EndpointEstimate {
  if (input.endpointItems <= 0) {
    throw new Error('endpointItems must be positive');
  }
  if (!input.lesson.allowedMinutes.includes(input.dailyMinutes)) {
    throw new Error(
      `lesson length ${input.dailyMinutes} not in allowedMinutes ${input.lesson.allowedMinutes.join(',')}`
    );
  }
  const newPerLesson = input.lesson.newItemsPerLesson[input.dailyMinutes];
  if (newPerLesson === undefined) {
    throw new Error(`no newItemsPerLesson entry for ${input.dailyMinutes} minutes`);
  }
  const teachingDays = input.cycle?.teachingDays ?? 5;
  const estimateFactor = input.cycle?.remediationEstimateFactor ?? 1.5;

  const newPerCycle = newPerLesson * teachingDays;
  const cyclesMin = Math.ceil(input.endpointItems / newPerCycle);
  const cyclesMax = Math.ceil(cyclesMin * estimateFactor);

  return {
    cyclesMin,
    cyclesMax,
    newItemsPerCycle: newPerCycle,
    assumptions: [
      `daily_minutes=${input.dailyMinutes}`,
      `new_items_per_lesson=${newPerLesson}`,
      `teaching_days=${teachingDays}`,
      'estimate is a range, recalibrated after each cycle',
    ],
  };
}
