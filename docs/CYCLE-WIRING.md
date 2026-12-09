# طرح اتصال موتور برنامه به مسیر محصول (فاز ۳)

> این سند **طرح** است، نه وضعیت. وضعیت امروز در `docs/PLAN.md` بخش AS-IS و
> قواعد تغییرناپذیر در `docs/CONTRACT.md` است.
> تا وقتی فاز ۳ سبز نشود، هیچ‌کدام از این‌ها در مسیر محصول اجرا نمی‌شود.
>
> **بهروزرسانی 2026-12-09:** شش درز S0..S5 پیاده و پشت فلگ
> `curriculum_plan_nodes` (پیشفرض خاموش) قرار گرفتند. مهاجرت نهایی `0023_plan_link.sql`
> است (۰۰۲۲ اکنون متعلق به کتابخانهٔ محتوا است). اجرای عملی روی دیتابیس واقعی
> باقی است — تا آن زمان FLAG خاموش نگه داشته میشود.

## ۱. مسئله: دو نیمهٔ جدا

```
امروز:
  runCycleGeneration ──► planStages ──► planStageCycles ──► planCycleDays ──► lessons
        (AI)              (AI)             (AI)                (AI)          (کل درس با AI)

  plan_nodes (0019)  ──►  هیچ‌کس. خالی است. به cycles وصل نیست.
```

نتیجه: `exit_criteria` گام وجود دارد ولی هیچ چرخه‌ای از آن **مشتق** نمی‌شود.
یعنی «برنامه» و «اجرا» دو حقیقت موازی‌اند که می‌توانند با هم نخوانند.

```
هدف:
  plan_nodes ──► انتخاب آیتم (قطعی) ──► skeleton ──► مونتاژ از کتابخانه
       ▲                                                      │
       └────────── evaluateCycle ◄── observations ◄───────────┘
```

## ۲. مرز قطعیت — چه کسی چه تصمیمی می‌گیرد

این جدول مهم‌ترین بخش این سند است. اگر روزی کسی خواست تصمیمی را از ستون
راست به چپ ببرد، آن یک **تغییر معماری** است، نه بهینه‌سازی.

| تصمیم | امروز | هدف | چرا |
|---|---|---|---|
| کدام آیتم‌ها در این گام | AI | **قطعی** از `step.exit_criteria` | قابل دفاع بودن مسیر |
| کدام آیتم کدام روز | AI | **قطعی** (پیش‌نیاز، سپس بسامد) | تکرارپذیر و قابل تست |
| تعداد آیتم تازه در روز | AI | **قطعی** (`planLessonLoad`) | فشار مرور نباید درس را بلند کند |
| متن/تمرین/صدا | AI | AI، **فقط برای شکاف کتابخانه** | کیفیت زبانی |
| قبول/رد چرخه | AI/حساب ساده | **قطعی** (`evaluateCycle`) | باید قابل توضیح باشد |
| چرخهٔ بعد: ادامه یا ترمیمی | AI | **قطعی** | قاعدهٔ «زمان بیشتر، نه هدف کمتر» |

## ۳. پیوند داده — مهاجرت `0023_plan_link.sql`

`cycles` امروز نه `plan_node_id` دارد، نه `kind`، نه `skeleton`. سه ستون
افزایشی (هیچ ستونی حذف نمی‌شود):

```sql
alter table public.cycles
  add column if not exists plan_node_id uuid references public.plan_nodes (id) on delete set null,
  add column if not exists kind text not null default 'base'
    check (kind in ('base', 'remediation')),
  add column if not exists skeleton jsonb;   -- نقشهٔ آیتم→روز، خروجی قطعی

create unique index if not exists cycles_plan_node_uidx
  on public.cycles (plan_node_id) where plan_node_id is not null;
```

`unique` روی `plan_node_id` همان چیزی است که **دوباره‌سازی** را غیرممکن
می‌کند: یک گره چرخه نمی‌تواند دو چرخهٔ موازی بسازد.

> `lessons` هیچ ستون برنامه‌ای نمی‌گیرد. طبق قرارداد C1، درس `plan_node`
> نیست و فقط با `cycle_id` به برنامه آویزان است.

## ۴. شش درز (seam) — تنها جاهایی که نوشته می‌شود

همه در سرویس جدید `workers/edge/src/services/plan-graph.ts`، بدون AI:

### S0 — `ensurePlan(userId)`
| | |
|---|---|
| **کجا** | `handleOnboarding`، بعد از ذخیرهٔ پروفایل |
| **ورودی** | `goal_text`, `preset_id`, `daily_minutes`, `self_level` |
| **کار** | `planStages` (AI) → `validateLearningMap` → درج `roadmaps` + ایستگاه‌ها + گام‌ها |
| **خروجی** | `roadmap` با `status='draft'` |
| **idempotency** | ایندکس یکتای «یک نقشهٔ جاری per user» در `0019`؛ اگر هست، همان برگردانده می‌شود |
| **خطا** | اعتبارسنج رد کرد ⇒ حداکثر N بار بازتولید، بعد قالب آماده |

### S1 — `ensureActiveStep(userId)`
| | |
|---|---|
| **ورودی** | `roadmap_id` |
| **کار** | اولین `plan_nodes` با `level='step'` و `status in ('planned','active')` به ترتیب `(station.ordinal, step.ordinal)` |
| **اگر نبود** | ایستگاه جاری `completed`؛ ایستگاه بعد `active`؛ گام‌هایش **همین حالا** ساخته می‌شوند (`station_entry`) |
| **خروجی** | `stepNode` با `exit_criteria` |

### S2 — `ensureCycleNode(userId, stepNode)`
| | |
|---|---|
| **کار** | اگر گره چرخه با `status in ('planned','active','remediation')` زیر این گام و بدون ردیف `cycles` هست ⇒ همان. وگرنه بساز. |
| **`exit_criteria`** | **کپی از گام.** هرگز توسط AI ساخته نمی‌شود. |
| **`kind`** | `base`، مگر تصمیم `evaluateCycle` قبلی `remediation` داده باشد |
| **سقف** | چرخه‌های `base` ≤ `cycles_per_step.max` (۳). عبور از سقف فقط با amendment نوع `remediation` |
| **خروجی** | `cycleNode` |

### S3 — `buildSkeleton(cycleNode, learnerState, minutes)` ← **قلب تغییر**
| | |
|---|---|
| **ورودی** | `cycleNode.exit_criteria.items`، وضعیت آیتم‌های زبان‌آموز، دقیقهٔ روزانه |
| **۱** | آیتم‌های **تثبیت‌نشده** را جدا کن (`itemMastered` از `mastery.ts`) |
| **۲** | ترتیب: پیش‌نیاز (توپولوژیک داخل مجموعه)، سپس `frequency_rank` |
| **۳** | سقف روزانه از `planLessonLoad` → ۵ روز × سقف |
| **۴** | روز ۶ = `exit_criteria.transfer_task`، بدون آیتم تازه |
| **۵** | روز ۷ = مرور سبک، بدون آیتم تازه و بدون نمره |
| **خروجی** | `skeleton` در `cycles.skeleton` — **بدون هیچ فراخوانی مدل** |

### S4 — `assembleLessons(cycle)` 
مونتاژ قطعی از کتابخانه (`LEARNING_ENGINE_SPEC §8`): برای هر آیتم
کمترین‌نسخهٔ دیده‌شدهٔ `published`. اگر نسخهٔ published نیست ⇒ job محتوا
در صف (در سطح **آیتم**، نه درس). خروجی در `lessons.part_1_data/part_2_data`
می‌نشیند — و از این پس این ستون‌ها **خروجی مونتاژ** هستند، نه خروجی مدل.

### S5 — `closeCycleAndDecide(cycleId)`
بعد از تکمیل روز ۷ (و فقط اگر روز ۶ و ۷ هر دو تکمیل باشند — قرارداد C9):

```
evaluateCycle(...) → 'step_complete' | 'next_base_cycle' | 'remediation'
```

- `step_complete` ⇒ گام `completed`، `ensureActiveStep` بعدی
- `next_base_cycle` ⇒ `ensureCycleNode` بعدی با `kind='base'`
- `remediation` ⇒ `kind='remediation'` + شمارندهٔ متوالی؛ در آستانهٔ ۲ ⇒ `runDiagnostics` **دقیقاً یک‌بار**

## ۵. نگاشت روزها به نوع درس موجود

جدول `lessons` از قبل `kind` دارد؛ نیازی به ستون جدید نیست:

| روز | `lessons.kind` موجود | معنای هدف |
|---|---|---|
| ۱–۵ | `TEACHING` | آموزش + تمرین هدایت‌شده |
| ۶ | `HIDDEN_ASSESSMENT` | انتقال، بدون برچسب «آزمون» |
| ۷ | `CONSOLIDATION` | سبک، بی‌نمره |

## ۶. شکست و عقب‌نشینی

| شکست | رفتار |
|---|---|
| اعتبارسنج گام رد کرد | بازتولید (حداکثر N)، بعد قالب آماده، بعد تعویق کنترل‌شده |
| مدل محتوا در دسترس نبود | درس از کتابخانه مونتاژ می‌شود؛ آیتم بدون نسخه ⇒ از اسکلت حذف و به job سپرده می‌شود |
| `skeleton` خالی شد | چرخه `planned` می‌ماند و به کاربر «در حال آماده‌سازی» نشان داده می‌شود — هرگز درس ناقص منتشر نمی‌شود |
| دو چرخه همزمان | ایندکس یکتای `plan_node_id` مانع می‌شود |

## ۷. فلگ و dual-read

- فلگ `curriculum_plan_nodes` (پیش‌فرض **خاموش**، سمت سرور).
- خاموش ⇒ مسیر امروز دست‌نخورده (`planStageCycles`).
- روشن ⇒ S0..S5.
- هیچ‌گاه هر دو نیمه برای یک چرخه اجرا نمی‌شوند؛ انتخاب در **یک نقطه**
  (`ensureCycleNode`) انجام می‌شود تا دو منبع حقیقت نسازیم.
- بازگشت: خاموش‌کردن فلگ، چرخه‌های موجود را نمی‌شکند چون `plan_node_id`
  فقط متادیتاست.

## ۸. پذیرش فاز ۳ (تست‌پذیر)

1. نقشهٔ نامعتبر ذخیره نمی‌شود (`validateLearningMap` قبل از insert).
2. چرخهٔ شکست‌خورده `kind='remediation'` می‌سازد و **معیار گام عوض نمی‌شود**.
3. روز ۷ بدون روز ۶ بسته نمی‌شود.
4. `skeleton` با همان ورودی، همیشه همان خروجی را می‌دهد (بدون AI، بدون تصادف).
5. باز کردن درس **صفر** فراخوانی مدل (provider تقلبی که هر فراخوانی را می‌شمارد).
6. یک گره چرخه دو ردیف `cycles` نمی‌سازد (ایندکس یکتا).
7. amendment بدون دلیل رد می‌شود.

## ۹. چیزهایی که این طرح عوض نمی‌کند

- احراز هویت، پرداخت، ادمین، پشتیبانی.
- مسیر `handleDueReviews` (فقط بعداً `planLessonLoad` را صدا می‌زند).
- ساختار `lessons.part_1_data` برای کلاینت — شکل پاسخ API عوض نمی‌شود،
  فقط **منبع** محتوا عوض می‌شود. این تفکیک باعث می‌شود موبایل هم‌زمان
  نیازی به انتشار جدید نداشته باشد.
