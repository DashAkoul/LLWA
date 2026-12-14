import { describe, expect, it } from 'vitest';
import {
  MAX_CYCLES_PER_STEP,
  MAX_STEPS_PER_STATION,
  MIN_CYCLES_PER_STEP,
  MIN_STEPS_PER_STATION,
  LESSONS_PER_CYCLE,
  buildEndpoint,
  buildEstimate,
  stepCriteria,
  stepEstLessons,
  stepsForStation,
} from '../curriculum-plan';
import {
  buildOutline,
  buildRoadmapDto,
  parseOutline,
  type OutlineStation,
} from '../plan-graph';
import { buildLearningMap } from '../learning-map';
import type { PlanNodeRow, RoadmapRow } from '../repository';

const GOALS = ['TRAVEL', 'BUSINESS', 'EXAM', 'DAILY', 'MIGRATION', 'ACADEMIC'];

function mapFor(goal: string) {
  return buildLearningMap({
    id: 'map-test',
    goal,
    targetLanguage: 'en',
    uiLanguage: 'fa',
    now: new Date('2026-12-01T00:00:00Z'),
  });
}

describe('stepsForStation', () => {
  it('gives every station between 3 and 6 steps for every goal', () => {
    for (const goal of GOALS) {
      for (let station = 0; station < 5; station += 1) {
        const steps = stepsForStation(station, goal);
        expect(steps.length).toBeGreaterThanOrEqual(MIN_STEPS_PER_STATION);
        expect(steps.length).toBeLessThanOrEqual(MAX_STEPS_PER_STATION);
      }
    }
  });

  it('gives every step between 1 and 3 cycles', () => {
    for (let station = 0; station < 5; station += 1) {
      for (const step of stepsForStation(station, 'DAILY')) {
        expect(step.cycles.length).toBeGreaterThanOrEqual(MIN_CYCLES_PER_STEP);
        expect(step.cycles.length).toBeLessThanOrEqual(MAX_CYCLES_PER_STEP);
        expect(step.title.length).toBeGreaterThan(0);
        expect(step.titleUi.length).toBeGreaterThan(0);
        expect(step.competencyUi.length).toBeGreaterThan(0);
      }
    }
  });

  it('falls back to a goal template for an unknown goal', () => {
    const steps = stepsForStation(4, 'NOT_A_GOAL');
    expect(steps.length).toBeGreaterThanOrEqual(MIN_STEPS_PER_STATION);
  });
});

describe('stepCriteria', () => {
  const station = { minAccuracy: 80, minMasteredTerms: 40, maxWeakTerms: 4 };

  it('reaches the station criterion on the last step (coverage, C4)', () => {
    const last = stepCriteria(station, 3, 4);
    expect(last.minAccuracy).toBe(station.minAccuracy);
    expect(last.minMasteredTerms).toBe(station.minMasteredTerms);
  });

  it('never asks for less than the first step', () => {
    const steps = [0, 1, 2, 3].map((i) => stepCriteria(station, i, 4));
    for (let i = 1; i < steps.length; i += 1) {
      expect(steps[i]!.minAccuracy).toBeGreaterThanOrEqual(steps[i - 1]!.minAccuracy);
      expect(steps[i]!.minMasteredTerms).toBeGreaterThanOrEqual(
        steps[i - 1]!.minMasteredTerms
      );
    }
  });

  it('is tolerant of a single-step station', () => {
    expect(stepCriteria(station, 0, 1).minAccuracy).toBe(station.minAccuracy);
  });
});

describe('stepEstLessons', () => {
  it('is cycles × 7 — never a single number outside the range', () => {
    const step = stepsForStation(0, 'DAILY')[0]!;
    const est = stepEstLessons(step);
    expect(est.min).toBe(step.cycles.length * LESSONS_PER_CYCLE);
    expect(est.max).toBe(est.min);
  });
});

describe('buildOutline', () => {
  it('is deterministic for the same map', () => {
    const map = mapFor('TRAVEL');
    expect(JSON.stringify(buildOutline(map))).toBe(JSON.stringify(buildOutline(map)));
  });

  it('keeps station titles and criteria from the learning map', () => {
    const map = mapFor('TRAVEL');
    const outline = buildOutline(map);
    expect(outline.stations).toHaveLength(map.stages.length);
    outline.stations.forEach((station, index) => {
      const stage = map.stages[index]!;
      expect(station.title).toBe(stage.title);
      expect(station.titleUi).toBe(stage.titleUi);
      expect(station.criteria.minAccuracy).toBe(stage.criteria.minAccuracy);
      expect(station.criteria.minMasteredTerms).toBe(stage.criteria.minMasteredTerms);
    });
  });

  it('counts every cycle once', () => {
    const outline = buildOutline(mapFor('BUSINESS'));
    const manual = outline.stations.reduce(
      (sum, s) => sum + s.steps.reduce((n, st) => n + st.cycles.length, 0),
      0
    );
    expect(outline.totalCycles).toBe(manual);
    expect(outline.totalCycles).toBeGreaterThan(0);
  });

  it('gives every cycle a unique key', () => {
    const outline = buildOutline(mapFor('EXAM'));
    const keys = outline.stations.flatMap((s) => s.steps.flatMap((st) => st.cycles.map((c) => c.key)));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('round-trips through the stored endpoint JSON', () => {
    const outline = buildOutline(mapFor('MIGRATION'));
    const parsed = parseOutline({ outline: JSON.parse(JSON.stringify(outline)) });
    expect(parsed?.stations.map((s) => s.title)).toEqual(outline.stations.map((s) => s.title));
    expect(parsed?.totalCycles).toBe(outline.totalCycles);
  });

  it('rejects a malformed outline instead of throwing', () => {
    expect(parseOutline(null)).toBeNull();
    expect(parseOutline({})).toBeNull();
    expect(parseOutline({ outline: { stations: [] } })).toBeNull();
    expect(parseOutline({ outline: { stations: [{ ordinal: 1, steps: [] }] } })).toBeNull();
  });
});

describe('buildEndpoint', () => {
  it('describes a destination before the path starts', () => {
    const map = mapFor('TRAVEL');
    const outline = buildOutline(map);
    const endpoint = buildEndpoint({
      goal: 'TRAVEL',
      stations: outline.stations.map((s) => ({ id: s.key, objective: s.canDo, title: s.title })),
      totalCycles: outline.totalCycles,
      dailyMinutes: 20,
    });

    expect(endpoint.canDo).toHaveLength(outline.stations.length);
    expect(endpoint.canDo.every((line) => line.length > 0)).toBe(true);
    expect(endpoint.itemSet.length).toBeGreaterThan(0);
    expect(endpoint.taskBattery).toHaveLength(outline.stations.length);
    expect(endpoint.taskBattery.every((t) => t.rubricId.length > 0)).toBe(true);
  });

  it('never returns a single-point estimate', () => {
    const est = buildEstimate({ totalCycles: 30, dailyMinutes: 15, level: 'A2' });
    expect(est.cyclesMin).toBe(30);
    expect(est.cyclesMax).toBeGreaterThan(est.cyclesMin);
    expect(est.assumptions.some((a) => a.includes('entryLevel:A2'))).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────
// DTO
// ─────────────────────────────────────────────────────────────────────

function stationNode(id: string, ordinal: number, status: PlanNodeRow['status']): PlanNodeRow {
  return {
    id,
    roadmap_id: 'rm',
    parent_id: null,
    level: 'station',
    ordinal,
    status,
    exit_criteria: { kind: 'metrics', minAccuracy: 70, minMasteredTerms: 10, maxWeakTerms: 5 },
    est_lessons: { min: 14, max: 14 },
    version: 1,
    created_at: '2026-12-01T00:00:00Z',
  };
}

function childNode(
  id: string,
  parentId: string,
  level: 'step' | 'cycle',
  ordinal: number,
  status: PlanNodeRow['status']
): PlanNodeRow {
  return {
    id,
    roadmap_id: 'rm',
    parent_id: parentId,
    level,
    ordinal,
    status,
    exit_criteria: { kind: 'metrics', minAccuracy: 70, minMasteredTerms: 10, maxWeakTerms: 5 },
    est_lessons: { min: 7, max: 7 },
    version: 1,
    created_at: '2026-12-01T00:00:00Z',
  };
}

function roadmapRow(outline: ReturnType<typeof buildOutline>): RoadmapRow {
  return {
    id: 'rm',
    user_id: 'u1',
    version: 1,
    status: 'draft',
    endpoint: {
      outcome: 'سفر بدون راهنما',
      canDo: ['a', 'b'],
      itemSet: ['food'],
      taskBattery: [{ type: 'scenario', rubricId: 'r1', passScore: 0.7 }],
      outline,
    },
    estimate: { cyclesMin: 30, cyclesMax: 45, assumptions: ['map:template'] },
    locked_at: null,
    created_at: '2026-12-01T00:00:00Z',
  };
}

describe('buildRoadmapDto', () => {
  const map = mapFor('TRAVEL');
  const outline = buildOutline(map);

  it('returns null when the endpoint has no outline', () => {
    const row = { ...roadmapRow(outline), endpoint: {} } as RoadmapRow;
    expect(buildRoadmapDto({ roadmap: row, nodes: [] })).toBeNull();
  });

  it('shows every station even before its nodes exist', () => {
    const dto = buildRoadmapDto({ roadmap: roadmapRow(outline), nodes: [] });
    expect(dto).not.toBeNull();
    expect(dto!.stations).toHaveLength(outline.stations.length);
    expect(dto!.stations.every((s) => s.status === 'planned')).toBe(true);
    expect(dto!.progressPct).toBe(0);
    expect(dto!.totalCycles).toBe(outline.totalCycles);
  });

  it('marks the active station, step and cycle as current', () => {
    const first: OutlineStation = outline.stations[0]!;
    const nodes: PlanNodeRow[] = [
      stationNode('st1', 1, 'active'),
      childNode('sp1', 'st1', 'step', 1, 'active'),
      childNode('cy1', 'sp1', 'cycle', 1, 'completed'),
      childNode('cy2', 'sp1', 'cycle', 2, 'active'),
    ];

    const dto = buildRoadmapDto({
      roadmap: roadmapRow(outline),
      nodes,
      dayNumber: 3,
    })!;

    expect(dto.stations[0]!.isCurrent).toBe(true);
    expect(dto.stations[0]!.steps[0]!.isCurrent).toBe(true);
    expect(dto.stations[0]!.steps[0]!.cycles[0]!.status).toBe('completed');
    expect(dto.stations[0]!.steps[0]!.cycles[1]!.isCurrent).toBe(true);
    expect(dto.completedCycles).toBe(1);
    expect(dto.current).not.toBeNull();
    expect(dto.current!.stationOrdinal).toBe(1);
    expect(dto.current!.stepOrdinal).toBe(1);
    expect(dto.current!.cycleOrdinal).toBe(2);
    expect(dto.current!.dayNumber).toBe(3);
    expect(dto.current!.stepTitle).toBe(first.steps[0]!.titleUi);
  });

  it('advances the current station when the first one is completed', () => {
    const nodes: PlanNodeRow[] = [
      stationNode('st1', 1, 'completed'),
      stationNode('st2', 2, 'active'),
      childNode('sp2', 'st2', 'step', 1, 'active'),
    ];
    const dto = buildRoadmapDto({ roadmap: roadmapRow(outline), nodes })!;
    expect(dto.current?.stationOrdinal).toBe(2);
    expect(dto.stations[0]!.completedSteps).toBe(0);
  });

  it('reports progress as completed cycles over total cycles', () => {
    const dto = buildRoadmapDto({ roadmap: roadmapRow(outline), nodes: [] })!;
    expect(dto.progressPct).toBe(0);
    expect(dto.completedCycles).toBe(0);
  });
});
