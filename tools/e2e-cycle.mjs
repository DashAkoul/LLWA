#!/usr/bin/env node
/**
 * تست زندهٔ سرتاسری یک چرخهٔ ۷ روزه روی production.
 *
 * چه چیزی را می‌سنجد؟
 *   ۱. ثبت‌نام → چرخهٔ قطعی (کتابخانه) → درس روز ۱
 *   ۲. تکمیل روزهای ۱..۷ با تلمتری پاسخ (≥ ۱۰ پاسخ برای شواهد ارزیابی)
 *   ۳. روز ۵ → پیش‌نویس چرخهٔ بعد (GENERATING/planned) ساخته می‌شود
 *   ۴. روز ۶ → ارزیابی ثبت می‌شود (`cycles.evaluation`، state=evaluated)
 *   ۵. روز ۷ → چرخه بسته می‌شود (closed) و چرخهٔ بعد فعال می‌شود
 *   ۶. نقشهٔ راه بعد از چرخهٔ اول قفل می‌شود (locked)
 *
 * ⚠️ «یک درس در روز»: درس بعدی فقط ساعت ۰۵:۰۰ محلیِ بعد از تکمیل درس قبل
 * باز می‌شود. برای تست، `completed_at` همان درس را در DB به ۳۶ ساعت قبل
 * برمی‌گردانیم (فقط روی کاربر دمو، فقط همین اسکریپت).
 *
 * استفاده:
 *   node tools/e2e-cycle.mjs
 */
import { readFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const env = Object.fromEntries(
  readFileSync(`${ROOT}/.env`, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()])
);
const SUPABASE_URL = env.SUPABASE_URL;
const SUPABASE_KEY = env.SUPABASE_SECRET_KEY;

const API = 'https://api.infolange.ir';
const GATE = '/llwa74/9xkr2mqv/v1/gate';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function api(action, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${API}${GATE}?action=${action}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => null);
  if (!json || !json.ok) {
    throw new Error(`${action} failed: ${JSON.stringify(json?.error ?? json).slice(0, 300)}`);
  }
  return json.data;
}

async function db(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SUPABASE_KEY,
      authorization: `Bearer ${SUPABASE_KEY}`,
      'content-type': 'application/json',
      Prefer: 'return=representation',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`db ${path} → HTTP ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForCycleActive(token, timeoutMs = 90_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const home = await api('home', { token });
    if (home.cycle?.status === 'ACTIVE' && home.lesson) return home;
    await sleep(3_000);
  }
  throw new Error('cycle did not become ACTIVE with a ready lesson in time');
}

async function main() {
  const deviceId = `e2e-cycle-${Date.now()}`;
  console.log(`deviceId: ${deviceId}\n`);

  // ── ۱. ثبت‌نام و چرخهٔ اول ────────────────────────────────────────
  const auth = await api('auth-demo', { method: 'POST', body: { deviceId } });
  const token = auth.token ?? auth.accessToken;
  if (!token) throw new Error('no token from auth-demo');

  const onboard = await api('onboarding', {
    method: 'POST',
    token,
    body: {
      uiLanguage: 'fa',
      targetLanguage: 'en',
      skillLevel: 'ZERO',
      learningGoal: 'TRAVEL',
      dialect: 'en-US',
      dailyMinutes: 15,
      ageGroup: 'ADULT',
    },
  });
  const cycle1Id = onboard.firstCycleId;
  check('onboarding creates the first cycle', Boolean(cycle1Id), cycle1Id);

  let home = await waitForCycleActive(token);
  const cycle1 = home.cycle;
  check('cycle 1 is ACTIVE', cycle1.status === 'ACTIVE');
  check('cycle 1 state is active', cycle1.state === 'active', String(cycle1.state));
  check('cycle 1 has a roadmap title', Boolean(cycle1.title && cycle1.title !== 'Curriculum cycle 1'), cycle1.title);
  check('day 1 lesson is ready from the library', Boolean(home.lesson?.part1?.items?.length), `${home.lesson?.part1?.items?.length} items`);

  // ── ۲. تکمیل روزهای ۱..۷ ────────────────────────────────────────
  let sawDraftAfterDay5 = false;
  let sawEvaluationAfterDay6 = null;
  let finalComplete = null;
  /** واژه‌هایی که عمداً غلط می‌زنیم تا مسیر «بازبینی چرخهٔ بعد» را بسنجیم */
  const weakTerms = [];
  const WRONG_PER_DAY = { 4: 2, 5: 2 };

  for (let day = 1; day <= 7; day += 1) {
    home = await api('home', { token });
    const lesson = home.lesson;
    if (!lesson || lesson.dayNumber !== day) {
      // ممکن است قفل ۰۵:۰۰ هنوز باز نشده باشد؛ دوباره چک کن
      await sleep(2_000);
      home = await api('home', { token });
    }
    const cur = home.lesson;
    if (!cur || cur.dayNumber !== day) {
      check(`day ${day} is available`, false, `home.lesson=${cur?.dayNumber ?? 'null'}`);
      break;
    }

    const items = cur.part1?.items ?? [];
    const wrongCount = WRONG_PER_DAY[day] ?? 0;
    const answers = items.map((it, index) => {
      const isCorrect = index >= wrongCount;
      if (!isCorrect) weakTerms.push(it.term);
      return {
        itemId: `en:${it.term}:1:1`,
        isCorrect,
        responseMs: 1200,
        linkedTerm: it.term,
      };
    });
    const done = await api('complete-lesson', {
      method: 'POST',
      token,
      body: { lessonId: cur.id, durationSeconds: 120, answers },
    });

    const lessons = await db(
      `lessons?cycle_id=eq.${cycle1Id}&select=day_number,status,is_completed&order=day_number.asc`
    );
    const row = lessons.find((l) => l.day_number === day);
    check(
      `day ${day} completed`,
      Boolean(row?.is_completed),
      `${answers.length} answers · cycleCompleted=${done.cycleCompleted}`
    );

    // روز ۵: پیش‌نویس چرخهٔ بعد
    if (day === 5) {
      const cycles = await db(
        `cycles?user_id=eq.${home.user.id}&select=cycle_number,status,state&order=cycle_number.asc`
      );
      const draft = cycles.find((c) => c.cycle_number === 2);
      sawDraftAfterDay5 = Boolean(draft && draft.status === 'GENERATING' && draft.state === 'planned');
      check('day 5 drafts the next cycle (GENERATING/planned)', sawDraftAfterDay5, JSON.stringify(draft ?? null));
    }

    // روز ۶: ارزیابی بین روز ۶ و ۷
    if (day === 6) {
      const [c] = await db(
        `cycles?id=eq.${cycle1Id}&select=state,evaluated_at,evaluation`
      );
      sawEvaluationAfterDay6 = c;
      check(
        'day 6 records the evaluation before day 7',
        c.state === 'evaluated' && Boolean(c.evaluation) && Boolean(c.evaluated_at),
        JSON.stringify({ state: c.state, evaluation: c.evaluation })
      );
    }

    if (day === 7) finalComplete = done;

    // درس بعدی را باز کن: completed_at را ۳۶ ساعت به عقب ببر
    if (day < 7) {
      const backdated = new Date(Date.now() - 36 * 3_600_000).toISOString();
      await db(`lessons?cycle_id=eq.${cycle1Id}&day_number=eq.${day}`, {
        method: 'PATCH',
        body: { completed_at: backdated },
      });
    }
  }

  check('day 7 reports the cycle as completed', Boolean(finalComplete?.cycleCompleted));
  check('day 7 triggers the next cycle', Boolean(finalComplete?.nextCycleTriggered), `appLocked=${finalComplete?.appLocked}`);

  // ── ۳. بستن چرخه و فعال شدن چرخهٔ بعد ───────────────────────────
  const [closed] = await db(`cycles?id=eq.${cycle1Id}&select=status,state,evaluation`);
  check('cycle 1 is closed', closed.status === 'COMPLETED' && closed.state === 'closed', JSON.stringify({ status: closed.status, state: closed.state }));

  // چرخهٔ دوم: یا همین حالا ساخته شده یا با waitUntil/صف در پس‌زمینه می‌آید
  let cycle2 = null;
  for (let i = 0; i < 30 && !cycle2; i += 1) {
    const cycles = await db(
      `cycles?user_id=eq.${home.user.id}&select=id,cycle_number,status,state,generation_model,title&order=cycle_number.asc`
    );
    cycle2 = cycles.find((c) => c.cycle_number === 2 && c.status === 'ACTIVE') ?? null;
    if (!cycle2) await sleep(3_000);
  }
  check('cycle 2 becomes ACTIVE', Boolean(cycle2), cycle2 ? `${cycle2.title} · ${cycle2.generation_model}` : 'timeout');

  if (cycle2) {
    const lessons2 = await db(
      `lessons?cycle_id=eq.${cycle2.id}&select=day_number,status,est_seconds&order=day_number.asc`
    );
    const ready = lessons2.filter((l) => l.est_seconds != null).length;
    check('cycle 2 lessons are filled', ready === 7, `${ready}/7 have est_seconds`);
    check(
      'cycle 2 unlocks only day 1',
      lessons2.filter((l) => l.status === 'AVAILABLE').length === 1,
      lessons2.map((l) => l.status[0]).join('')
    );

    // ── ۴. بازبینی درس‌های ۲+ بر پایهٔ ارزیابی روز ۶ ────────────────
    const [c2row] = await db(`cycles?id=eq.${cycle2.id}&select=skeleton`);
    const termOf = (code) => String(code).split(':')[1] ?? '';
    const reviewTerms = (dayNumber) =>
      (c2row.skeleton.days.find((d) => d.dayNumber === dayNumber)?.reviewCodes ?? []).map(termOf);
    const day1Reviews = reviewTerms(1);
    const revisedDays = [2, 3, 4, 5].flatMap(reviewTerms);
    const revisedSet = new Set(revisedDays);
    const uniqueWeak = [...new Set(weakTerms)];
    check('day 1 of cycle 2 is not revised', day1Reviews.length === 0, day1Reviews.join(','));
    check(
      'weak items from cycle 1 are revised in lessons 2..5 of cycle 2',
      uniqueWeak.length > 0 && uniqueWeak.every((t) => revisedSet.has(t)),
      `weak=[${uniqueWeak.join(',')}] revised=[${revisedDays.join(',')}]`
    );
  }

  // ── ۴. قفل شدن نقشهٔ راه بعد از چرخهٔ اول ───────────────────────
  const finalHome = await api('home', { token });
  check('roadmap is locked after the first cycle', finalHome.roadmap?.status === 'locked', String(finalHome.roadmap?.status));

  // ── گزارش ───────────────────────────────────────────────────────
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log('FAILED:');
    for (const f of failed) console.log(`  - ${f.name}: ${f.detail}`);
    process.exit(1);
  }
  console.log(`\nuserId=${home.user.id} cycle1=${cycle1Id} cycle2=${cycle2?.id ?? '—'}`);
}

main().catch((err) => {
  console.error('\nFATAL:', err instanceof Error ? err.message : err);
  process.exit(1);
});
