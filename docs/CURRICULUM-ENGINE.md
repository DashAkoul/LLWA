# موتور برنامهٔ درسی (Curriculum Engine)

این سند ماژول `@llwa/shared/curriculum` را توضیح می‌دهد: موتور قطعیِ برنامه‌ریزی
که از پروژهٔ `ai-lang-app` (پیاده‌سازی Python) به TypeScript پورت شده است.

## چرا

LLWA «نقشه + اجرای تطبیقی» دارد، ولی تا امروز هیچ گره‌ای **معیار خروج
ماشین‌خوان** نداشت و هیچ اعتبارسنجی‌ای بررسی نمی‌کرد که فرزندان یک گره، معیار
والد را می‌پوشانند یا نه. نتیجه: تولیدکنندهٔ محتوا می‌توانست برنامه‌ای بسازد که
«درست به نظر می‌رسد» ولی قابل دفاع نیست.

این ماژول همان چهار قرارداد را اضافه می‌کند:

1. **هر گره از لحظهٔ ساخت `exitCriteria` ارزیابی‌پذیر دارد** — ساختاریافته، نه متن آزاد.
2. **اتحاد معیارهای فرزندان باید معیار والد را بپوشاند** (coverage) و پیش‌نیازها
   فقط به خواهر/برادر قبلی اشاره کنند.
3. **نقشهٔ قفل‌شده فقط با amendment ثبت‌شده تغییر می‌کند**؛ نقشه بعد از بستن
   چرخهٔ اول قفل می‌شود.
4. **شکست مکرر ⇒ تمدید زمان** (چرخهٔ جبرانی با فرمت متفاوت)، هرگز پایین آوردن هدف؛
   تشخیص (diagnostics) دقیقاً یک‌بار در آستانهٔ دو چرخهٔ جبرانی.

## نقشهٔ ماژول

| فایل | مسئولیت |
|---|---|
| `types.ts` | انواع، وضعیت‌ها و پیکربندی پیش‌فرض (برگرفته از `config/parameters.yaml` مبدأ) |
| `criteria.ts` | `isEvaluable` + `parseExitCriteria` (خواندن امن از `jsonb`) |
| `coverage.ts` | `validateChildren` — کدهای `MISSING_COVERAGE`/`NOT_EVALUABLE`/`UNKNOWN_ITEM`/`PREREQ_ORDER`/`SIZE_CAP`/`TIME_BUDGET` |
| `state-machines.ts` | ماشین `plan_node` / `cycle` / `roadmap` + amendment |
| `mastery.ts` | تثبیت آیتم، عبور گره، تصمیم چرخه، ترکیب remediation، تشخیص |
| `budget.ts` | بودجهٔ مرور، انتخاب مرور، سقف آیتم تازه، `planLessonLoad` |
| `sizing.ts` | `estimateCycles` — برآورد بازه‌ای مسیر + فرض‌ها |
| `content.ts` | چرخهٔ عمر نسخهٔ محتوا (`draft→…→published`)، نرمال‌سازی/اثر انگشت، حذف تکراری، دروازهٔ اعتبارسنجی محتوا |
| `adapters.ts` | پل به `LearningMap` فعلی LLWA + `validateLearningMap` |

همه‌چیز **بدون I/O** است: نه DB، نه HTTP، نه provider. بنابراین در Worker، در
موبایل و در تست بدون mock اجرا می‌شود.

## نمونهٔ استفاده

```ts
import {
  validateChildren,
  evaluateCycle,
  planLessonLoad,
  DEFAULT_LESSON_RULES,
} from '@llwa/shared/curriculum';

// ۱. آیا این برنامه قابل دفاع است؟
const issues = validateChildren(parentNode, childNodes, {
  knownItems: new Set(itemCodes),
  caps: { station: [3, 6], step: [1, 3] },
});
if (issues.length > 0) {
  // خروجی مدل را ذخیره نکن؛ خطاها را به تولیدکننده برگردان
}

// ۲. بعد از روز ۷ چه اتفاقی بیفتد؟
const decision = evaluateCycle({
  cyclePassed,
  stepComplete,
  consecutiveRemediations,
  cyclesUsed,
  estimateCyclesMin,
  cfg: DEFAULT_MASTERY,
});
// decision.action: 'step_complete' | 'next_base_cycle' | 'remediation'

// ۳. بار درس امروز (مرور + آیتم تازه، بدون طولانی‌تر شدن درس)
const load = planLessonLoad({ lessonMinutes: 15, due, rules: DEFAULT_LESSON_RULES });
```

برای نقشهٔ فعلی LLWA (که معیارش سنجه‌ای است) از `validateLearningMap(map)` استفاده
کنید؛ همان اعتبارسنج‌ها را روی `stages` اجرا می‌کند و پیش‌نیازِ ناموجود/رو‌به‌جلو،
شناسهٔ تکراری و `currentStageId` ناموجود را می‌گیرد.

## ذخیره‌سازی

`supabase/migrations/0019_curriculum.sql` سه جدول افزایشی اضافه می‌کند:

- `roadmaps` — نقشهٔ هر کاربر با `status` (draft/locked/superseded) و `estimate` بازه‌ای
- `plan_nodes` — ایستگاه → گام → چرخه با `exit_criteria` اجباری
- `roadmap_amendments` — تنها مسیر تغییر نقشهٔ قفل‌شده، با `before`/`after` و دلیل

⚠️ این جداول عمداً **هیچ policy کاربری ندارند** (فقط service role): توکن فعلی
`sub` = شناسهٔ گوگل است، نه `users.id`؛ تا وقتی این نگاشت وجود ندارد، سیاست
«کاربر فقط نقشهٔ خودش» قابل نوشتن نیست و default-deny امن‌ترین انتخاب است.

## چه چیزی هنوز وصل نیست

این پورت، **لایهٔ محاسباتی و ذخیره‌سازی** را می‌دهد؛ مسیرهای API عمداً دست
نخورده‌اند تا رفتار فعلی محصول تغییر نکند. ترتیب دقیق اتصال در
[`docs/PLAN.md`](PLAN.md) فازهای ۱ تا ۳ آمده است.

1. `ai-planner` باید نقشه را با `validateLearningMap` بسنجد و در صورت خطا
   دوباره تولید کند (به‌جای ذخیرهٔ خروجی نامعتبر).
2. ساخت چرخه باید `plan_nodes` را بنویسد (ایستگاه/گام/چرخه) و `evaluateCycle`
   تصمیم بعد از روز ۷ را تعیین کند.
3. مسیر مرور (`handleDueReviews`) می‌تواند `planLessonLoad` را برای بودجه و
   سقف آیتم تازه صدا بزند.
4. کتابخانهٔ محتوا باید `transitionItemContent` و `validateItemContent` را در
   مسیر تولید/بازبینی/انتشار صدا بزند (فاز ۱).

هر سه مورد تغییر رفتار محصول است و نیاز به تأیید صریح دارد.
