import { describe, expect, it } from 'vitest';
import type { ContentRepository, PlanNodeRow, RoadmapRow } from '../repository';
import { insertPrereqStep, reestimateRoadmap, setStartStation, testOutNode } from '../roadmap-edit';
import type { RoadmapOutline } from '../plan-graph';

type Node = PlanNodeRow;

const criteria = {
  kind: 'items' as const,
  items: ['en:a:1:1'],
  masteryThreshold: 0.8,
  evaluator: 'rule' as const,
  transferTask: { type: 'scenario', rubricId: 'r', passScore: 0.7 },
};

function makeOutline(): RoadmapOutline {
  return {
    totalCycles: 4,
    stations: [
      {
        ordinal: 1,
        key: 'st1',
        title: 'S1',
        titleUi: 'ایستگاه ۱',
        canDo: 'c1',
        canDoUi: 'میتوانم ۱',
        criteria: { minAccuracy: 70, minMasteredTerms: 5, maxWeakTerms: 5 },
        steps: [
          {
            ordinal: 1,
            key: 'st1-s1',
            title: 'Step 1',
            titleUi: 'گام ۱',
            competency: 'comp 1',
            competencyUi: 'شایستگی ۱',
            criteria: { minAccuracy: 70, minMasteredTerms: 5, maxWeakTerms: 5 },
            estLessons: { min: 7, max: 7 },
            cycles: [
              { ordinal: 1, key: 'st1-s1-c1', title: 'C1', titleUi: 'چرخه ۱', focus: 'f', focusUi: 'ف' },
            ],
          },
          {
            ordinal: 2,
            key: 'st1-s2',
            title: 'Step 2',
            titleUi: 'گام ۲',
            competency: 'comp 2',
            competencyUi: 'شایستگی ۲',
            criteria: { minAccuracy: 75, minMasteredTerms: 6, maxWeakTerms: 4 },
            estLessons: { min: 7, max: 7 },
            cycles: [
              { ordinal: 1, key: 'st1-s2-c1', title: 'C2', titleUi: 'چرخه ۲', focus: 'f', focusUi: 'ف' },
            ],
          },
        ],
      },
      {
        ordinal: 2,
        key: 'st2',
        title: 'S2',
        titleUi: 'ایستگاه ۲',
        canDo: 'c2',
        canDoUi: 'میتوانم ۲',
        criteria: { minAccuracy: 80, minMasteredTerms: 8, maxWeakTerms: 3 },
        steps: [
          {
            ordinal: 1,
            key: 'st2-s1',
            title: 'Step 3',
            titleUi: 'گام ۳',
            competency: 'comp 3',
            competencyUi: 'شایستگی ۳',
            criteria: { minAccuracy: 80, minMasteredTerms: 8, maxWeakTerms: 3 },
            estLessons: { min: 7, max: 7 },
            cycles: [
              { ordinal: 1, key: 'st2-s1-c1', title: 'C3', titleUi: 'چرخه ۳', focus: 'f', focusUi: 'ف' },
            ],
          },
        ],
      },
    ],
  };
}

interface FakeRepo {
  repo: ContentRepository;
  nodes: Node[];
  amendments: Record<string, unknown>[];
  roadmap: RoadmapRow;
}

function fakeRepo(status: RoadmapRow['status']): FakeRepo {
  const outline = makeOutline();
  const roadmap: RoadmapRow = {
    id: 'rm1',
    user_id: 'u1',
    version: 1,
    status,
    endpoint: { canDo: [], outline },
    estimate: { cyclesMin: 4, cyclesMax: 6, assumptions: ['map:template'] },
    template_id: null,
    locked_at: status === 'locked' ? '2026-12-01T00:00:00Z' : null,
    created_at: '',
    updated_at: '',
  } as unknown as RoadmapRow;

  let seq = 0;
  const nodes: Node[] = [];
  const amendments: Record<string, unknown>[] = [];
  const add = (n: Partial<Node> & Pick<Node, 'id' | 'level' | 'ordinal'>) => {
    const row: Node = {
      roadmap_id: 'rm1',
      parent_id: null,
      status: 'planned',
      exit_criteria: criteria as unknown as Record<string, unknown>,
      est_lessons: { min: 7, max: 7 },
      version: 1,
      ...n,
    } as Node;
    nodes.push(row);
    return row;
  };

  // stations
  add({ id: 'st1', level: 'station', ordinal: 1, status: 'active' });
  add({ id: 'st2', level: 'station', ordinal: 2, status: 'planned' });
  // steps
  add({ id: 'step1', level: 'step', ordinal: 1, parent_id: 'st1', status: 'active' });
  add({ id: 'step2', level: 'step', ordinal: 2, parent_id: 'st1', status: 'planned' });
  add({ id: 'step3', level: 'step', ordinal: 1, parent_id: 'st2', status: 'planned' });
  // cycles for step1 so ensureStepCycles is a no-op in setStartStation
  add({ id: 'cyc1', level: 'cycle', ordinal: 1, parent_id: 'step1', status: 'active' });

  const repo = {
    async getCurrentRoadmapById(id: string) {
      return id === 'rm1' ? roadmap : null;
    },
    async getPlanNode(id: string) {
      return nodes.find((n) => n.id === id) ?? null;
    },
    async getPlanNodes(_roadmapId: string, level?: Node['level']) {
      return level ? nodes.filter((n) => n.level === level) : nodes;
    },
    async insertPlanNode(input: {
      roadmapId: string;
      parentId: string | null;
      level: Node['level'];
      ordinal: number;
      exitCriteria: Record<string, unknown>;
      estLessons: { min: number; max: number };
      status?: Node['status'];
      generatedBy?: Record<string, unknown>;
    }) {
      seq += 1;
      return add({
        id: `new${seq}`,
        level: input.level,
        ordinal: input.ordinal,
        parent_id: input.parentId,
        status: input.status ?? 'planned',
        exit_criteria: input.exitCriteria,
        est_lessons: input.estLessons,
      });
    },
    async updatePlanNodeStatus(id: string, s: Node['status']) {
      const n = nodes.find((x) => x.id === id);
      if (n) n.status = s;
    },
    async updatePlanNodeOrdinal(id: string, ordinal: number) {
      const n = nodes.find((x) => x.id === id);
      if (n) n.ordinal = ordinal;
    },
    async bumpPlanNodeVersion(id: string, v: number) {
      const n = nodes.find((x) => x.id === id);
      if (n) n.version = v + 1;
    },
    async insertAmendment(input: Record<string, unknown>) {
      if (String(input['reason'] ?? '').trim().length === 0) throw new Error('reason required');
      amendments.push(input);
    },
    async updateRoadmapEndpoint(_id: string, endpoint: Record<string, unknown>, estimate?: Record<string, unknown>) {
      roadmap.endpoint = endpoint;
      if (estimate) roadmap.estimate = estimate as RoadmapRow['estimate'];
    },
  } as unknown as ContentRepository;

  return { repo, nodes, amendments, roadmap };
}

describe('ویرایش نقشه — C6 (draft مستقیم، locked فقط با amendment)', () => {
  it('testOutNode در draft: گره و زیرمجموعه‌اش skipped می‌شوند + amendment ثبت می‌شود', async () => {
    const { repo, nodes, amendments } = fakeRepo('draft');
    const res = await testOutNode(repo, {
      roadmapId: 'rm1',
      nodeId: 'st1',
      reason: 'تسلط قبلی تأیید شد',
    });
    expect(res.skipped).toEqual(expect.arrayContaining(['st1', 'step1', 'step2', 'cyc1']));
    expect(nodes.find((n) => n.id === 'st1')!.status).toBe('skipped');
    expect(nodes.find((n) => n.id === 'step1')!.status).toBe('skipped');
    expect(nodes.find((n) => n.id === 'st1')!.version).toBe(2);
    expect(amendments).toHaveLength(1);
    expect(amendments[0]!['type']).toBe('test_out');
  });

  it('testOutNode در locked با دلیل مجاز است', async () => {
    const { repo } = fakeRepo('locked');
    const res = await testOutNode(repo, { roadmapId: 'rm1', nodeId: 'step3', reason: 'mastered' });
    expect(res.skipped).toContain('step3');
  });

  it('testOutNode بدون دلیل رد می‌شود', async () => {
    const { repo } = fakeRepo('draft');
    await expect(testOutNode(repo, { roadmapId: 'rm1', nodeId: 'st1', reason: '   ' })).rejects.toThrow();
  });

  it('setStartStation در draft: ایستگاه‌های قبل skipped و هدف active', async () => {
    const { repo, nodes } = fakeRepo('draft');
    await setStartStation(repo, { roadmapId: 'rm1', stationId: 'st2' });
    expect(nodes.find((n) => n.id === 'st1')!.status).toBe('skipped');
    expect(nodes.find((n) => n.id === 'st2')!.status).toBe('active');
  });

  it('setStartStation در locked ممنوع است (باید amendment باشد)', async () => {
    const { repo } = fakeRepo('locked');
    await expect(setStartStation(repo, { roadmapId: 'rm1', stationId: 'st2' })).rejects.toThrow();
  });

  it('reestimate در draft برآورد بازه‌ای را به‌روز می‌کند و در locked رد می‌شود', async () => {
    const draft = fakeRepo('draft');
    await reestimateRoadmap(draft.repo, { roadmapId: 'rm1', cyclesMin: 30, cyclesMax: 45 });
    expect(draft.roadmap.estimate.cyclesMin).toBe(30);
    expect(draft.roadmap.estimate.cyclesMax).toBe(45);
    expect(draft.roadmap.estimate.assumptions).toEqual(['map:template']);

    const locked = fakeRepo('locked');
    await expect(
      reestimateRoadmap(locked.repo, { roadmapId: 'rm1', cyclesMin: 10, cyclesMax: 12 })
    ).rejects.toThrow();
  });

  it('reestimate بازهٔ نامعتبر (max < min) را رد می‌کند', async () => {
    const { repo } = fakeRepo('draft');
    await expect(
      reestimateRoadmap(repo, { roadmapId: 'rm1', cyclesMin: 10, cyclesMax: 5 })
    ).rejects.toThrow();
  });

  it('insertPrereqStep: گام‌ها جابه‌جا می‌شوند، outline هم‌تراز می‌شود و amendment ثبت می‌شود', async () => {
    const { repo, nodes, amendments, roadmap } = fakeRepo('locked');
    const created = await insertPrereqStep(repo, {
      roadmapId: 'rm1',
      beforeStepId: 'step2',
      reason: 'gap in prerequisite',
    });
    expect(created.ordinal).toBe(2);
    expect(nodes.find((n) => n.id === 'step2')!.ordinal).toBe(3);

    const outline = (roadmap.endpoint as { outline: RoadmapOutline }).outline;
    const st1 = outline.stations.find((s) => s.ordinal === 1)!;
    expect(st1.steps.map((s) => s.ordinal)).toEqual([1, 2, 3]);
    expect(st1.steps[1]!.titleUi).toContain('پیش‌نیاز');
    expect(outline.totalCycles).toBe(4); // parseOutline از روی چرخه‌ها بازمحاسبه می‌کند (۳ + ۱ پیش‌نیاز)
    expect(amendments.some((a) => a['type'] === 'prereq_insert')).toBe(true);
  });

  it('insertPrereqStep بدون دلیل رد می‌شود', async () => {
    const { repo } = fakeRepo('draft');
    await expect(
      insertPrereqStep(repo, { roadmapId: 'rm1', beforeStepId: 'step2', reason: '' })
    ).rejects.toThrow();
  });
});
