# معماری LLWA — وضعیت موجود

> **این سند AS-IS است.** فقط چیزی را توصیف می‌کند که امروز در کد وجود دارد و
> می‌شود آن را اجرا کرد. آنچه *می‌خواهیم بسازیم* در `docs/spec/` است و فاصلهٔ
> بین این دو در `docs/PLAN.md` ثبت می‌شود. اگر این سند و کد اختلاف داشتند،
> **کد حاکم است** و این سند باید اصلاح شود.
>
> آخرین بازنویسی: 2026-12-08 — نسخهٔ قبلی معماری یک **Telegram Mini App**
> را توصیف می‌کرد که دیگر وجود ندارد؛ تصمیم‌های منسوخ در §۹ آرشیو شده‌اند.

## ۱. تصویر کلی

```
┌─────────────────────┐   ┌──────────────────┐   ┌────────────────────┐
│ mobile/             │   │ apps/admin       │   │ apps/site          │
│ Expo / React Native │   │ Vite + React     │   │ HTML استاتیک       │
│ اندروید + iOS       │   │ کنسول مدیریت     │   │ سایت/حریم/قوانین   │
└──────────┬──────────┘   └────────┬─────────┘   └─────────┬──────────┘
           │  HTTPS + Bearer JWT   │                       │
           └───────────┬───────────┘                       │ (workers/site)
                       ▼                                   ▼
          ┌────────────────────────────┐          ┌──────────────────┐
          │ workers/edge               │          │ Cloudflare       │
          │ Cloudflare Worker          │          │ (استاتیک)        │
          │ ۱۰ ماژول روت، ۷۲ هندلر     │          └──────────────────┘
          │ rate limit + فیلتر prompt  │
          └───┬────────────┬───────────┘
              │            │
              ▼            ▼
      ┌──────────────┐  ┌──────────────────────────────┐
      │ Supabase     │  │ ارائه‌دهندگان AI (چندتایی،   │
      │ Postgres+RLS │  │ با fallback) + QStash (async)│
      └──────────────┘  └──────────────────────────────┘
```

نکتهٔ مهم: **کلاینت هیچ‌وقت مستقیم با دیتابیس یا ارائه‌دهندهٔ AI حرف نمی‌زند.**
همهٔ دسترسی‌ها از Worker می‌گذرد و Worker با service-role به Postgres وصل
می‌شود. کلید AI هم فقط روی سرور است.

## ۲. اجزای مخزن

| مسیر | چیست | چطور اجرا می‌شود |
|---|---|---|
| `mobile/` | اپ Expo (expo-router)، اندروید + iOS. **workspace نیست** | `npm run dev:mobile` |
| `workers/edge/` | تنها API محصول. Hono-less، dispatch دستی در `src/index.ts` | `npm run dev:edge` |
| `apps/admin/` | کنسول مدیریت (Vite + React + TS) | `npm run dev:admin` |
| `apps/site/` | سایت استاتیک: `index`، `privacy`، `terms`، `styles`، `_headers` | استاتیک، build ندارد |
| `workers/site/` | فقط `wrangler.toml` برای سرو همان استاتیک | `wrangler deploy` |
| `packages/shared/` | تایپ‌ها، schemaهای Zod، موتور مرور، **موتور برنامه** | `npm run build:shared` |
| `supabase/migrations/` | ۲۴ مهاجرت SQL (شمارهٔ ۰۰۰۰ تا ۰۰۲۳) | `docs/DATABASE-SETUP.md` |
| `config/` | `parameters.yaml` + `config/path_templates/` — **داده، فعلاً خوانده نمی‌شود** | — |
| `content/seed/` | آیتم‌های نمونه و درس‌های JSON | — |
| `scripts/` | `deploy-edge.sh`، `deploy-admin.sh` | `npm run deploy:all` |

workspaceهای npm: `apps/*`، `workers/*`، `packages/*`. پوشهٔ `mobile/` عمداً
بیرون است و با `--prefix` اجرا می‌شود (وابستگی‌های Expo با hoisting سازگار نیست).

## ۳. جریان یک درخواست

```
اپ موبایل
  │  Authorization: Bearer <JWT گوگل>
  ▼
workers/edge/src/index.ts
  ├─ ۱. rate limit
  ├─ ۲. فیلتر prompt injection (روی ورودی متنی)
  ├─ ۳. مسیر‌یابی به یکی از ۱۰ ماژول routes/
  └─ ۴. اعتبارسنجی بدنه با Zod (packages/shared/schemas)
        ▼
   Supabase Postgres  ──  پاسخ JSON
   یا QStash           ──  کار سنگین async (تولید چرخه/درس)
   یا ارائه‌دهندهٔ AI   ──  فقط از سمت سرور
```

ماژول‌های روت: `auth`، `learn`، `media`، `store`، `support`، `messages`،
`admin`، `admin-ai`، `admin-console`، `content`.

## ۴. مدل داده (۲۴ مهاجرت)

| حوزه | جداول شاخص |
|---|---|
| هویت | `users` (هویت = `users.id`؛ گوگل با `provider_sub`)، `0015_google_auth.sql` |
| اشتراک و پول | `subscriptions`، پلن‌ها، سکه/دفتر تراکنش |
| یادگیری | `cycles`، `lessons` (`part_1_data`/`part_2_data` به‌صورت jsonb)، `lexical_boxes` |
| محتوا | `lexicon_words`/`entries`/`senses`، `term_cards`، `media_files` |
| AI | `ai_providers`، `ai_prompts` (prompt registry در DB)، vault رمزنگاری‌شده |
| عملیات | `telemetry`، `feature_flags`، `audit_log`، پشتیبانی و پیام‌ها |
| **کتابخانهٔ محتوا (فاز ۱)** | `content_items`، `content_variants`، `content_reviews` + `import_lexicon_to_content()` — `0022_content_library.sql` |
| **اتصال موتور (فاز ۳)** | `cycles.plan_node_id` / `kind` / `skeleton` + ایندکس یکتا — `0023_plan_link.sql` |
| **موتور برنامه (جدید)** | `roadmaps`، `plan_nodes`، `roadmap_amendments` — `0019_curriculum.sql` |

**RLS:** از `0002_rls.sql` فعال است. Worker با service-role کار می‌کند، پس RLS
دروازهٔ اصلی محافظت از دادهٔ کاربر در برابر دسترسی مستقیم کلاینت است، نه
جایگزین بررسی دسترسی در هندلرها.

## ۵. احراز هویت و امنیت

- **ورود:** فقط گوگل. `idToken` در سرور با JWKS گوگل بررسی می‌شود
  (`workers/edge/src/lib/google-auth.ts`)، `GOOGLE_CLIENT_IDS` از env.
  هویت پایدار `provider_sub` است، نه ایمیل.
- **ورود دمو:** مسیر توسعه، در prod خاموش.
- **کنسول ادمین:** رمز `ADMIN_PANEL_PASSWORD` با مقایسهٔ زمان‌ثابت
  (`auth-admin`)، و در صورت نبودِ تنظیم **fail closed**. نقش `SUPER_ADMIN`
  از `ADMIN_EMAILS` هم قابل اعطاست.
- **پول:** هیچ مبلغی از کلاینت پذیرفته نمی‌شود؛ قیمت و آنتایتلمنت سمت سرور
  محاسبه می‌شود.

## ۶. چرخهٔ ۷ روزه و تولید محتوا (وضعیت امروز)

- چرخه = ۵ روز آموزش + روز ۶ (آزمون) + روز ۷ (تثبیت).
- **کل درس با AI تولید می‌شود**: `services/ai-planner.ts` تصمیم برنامه را هم
  می‌گیرد و `services/ai-engine.ts` محتوا را می‌سازد؛ خروجی در
  `lessons.part_1_data`/`part_2_data` ذخیره می‌شود.
- مرور: Leitner ۵ خانه با بازه‌های زمانی واقعی (`packages/shared/src/engine`).
- نقشه: مراحل قطعی از قالب با معیار سنجه‌ای (`StageCriteria`).
- رسانه: TTS + S3 (`routes/media.ts`).

این بخش همان جایی است که با هدف فاصله دارد: در هدف، درس **مونتاژ قطعی** از
کتابخانهٔ محتواست و AI فقط شکاف کتابخانه را پر می‌کند. جزئیات در `docs/PLAN.md`
§۲ و §۳.

## ۷. موتور برنامه (ساخته شده، به محصول وصل نیست)

`packages/shared/src/engine/curriculum/` — بدون I/O، فقط توابع خالص:

| ماژول | مسئولیت |
|---|---|
| `types.ts` | `ExitCriteria`، `ItemStateView`، `DEFAULT_MASTERY`/`CYCLE_RULES`/`LESSON_RULES` |
| `criteria.ts` | `parseExitCriteria`، `isEvaluable` |
| `coverage.ts` | `validateChildren` — پوشش، پیش‌نیاز، سقف اندازه |
| `state-machines.ts` | گذارهای plan_node/cycle/roadmap، `applyAmendment` |
| `mastery.ts` | `evaluateCycle`، `composeRemediation`، `runDiagnostics` |
| `budget.ts` | بودجهٔ مرور، سقف آیتم تازه، `planLessonLoad` |
| `sizing.ts` | تخمین چرخه به‌صورت **بازه** |
| `content.ts` | ماشین حالت نسخهٔ محتوا، dedup، اعتبارسنجی |
| `adapters.ts` | `learningMapToNodeSpecs`، `validateLearningMap` |

۶۶ تست در `packages/shared/src/__tests__/curriculum.test.ts` و `content.test.ts`.
**هیچ روتی این ماژول را صدا نمی‌زند**؛ جداول `0019` هم خالی‌اند. تا فاز ۳،
رفتار محصول تغییر نمی‌کند. مستند طراحی: `docs/CURRICULUM-ENGINE.md`.

## ۸. استقرار

```bash
npm run typecheck   # همهٔ workspaceها + mobile
npm test            # ۹۶ تست edge + ۱۹۲ تست shared
npm run deploy:all  # edge + admin
```

متغیرهای محیطی مهم Worker: `SUPABASE_URL`، `SUPABASE_SERVICE_ROLE`،
`GOOGLE_CLIENT_IDS`، `ADMIN_API_TOKEN`، کلیدهای ارائه‌دهندهٔ AI، تنظیمات QStash.
هیچ‌کدام در مخزن نیستند.

## ۹. آرشیو: تصمیم‌های منسوخ (برای تاریخ، نه برای اجرا)

این جدول نگه داشته می‌شود تا کسی دوباره مسیر طی‌شده را طراحی نکند. **هیچ‌کدام
از این‌ها وضعیت فعلی نیست.**

| تصمیم قدیمی | چرا منسوخ شد |
|---|---|
| Telegram Mini App به‌عنوان کلاینت (`apps/tma`) | با اپ نیتیو Expo جایگزین شد؛ `0018_deprecate_telegram.sql` بقایای DB را پاک کرد |
| احراز هویت با HMAC روی `initData` | با ورود گوگل (JWKS) جایگزین شد |
| پرداخت فقط Telegram Stars | مالک عملیاتی ندارد؛ `routes/store.ts` هنوز به `finalPriceStars` ارجاع می‌دهد — **بدهی فنی شناخته‌شده** (تصمیم باز ۱ در `PLAN.md` §۶) |
| رمزنگاری payload به‌عنوان لایهٔ دوم | غیرفعال و بی‌مصرف؛ TLS + JWT کافی است |
| `n8n` برای orchestration | با QStash + منطق در Worker جایگزین شد |

## ۱۰. این سند چه چیزی نیست

- برنامهٔ کار نیست → `docs/PLAN.md`
- مشخصات محصول نیست → `docs/spec/`
- قرارداد API نیست → `docs/API_CONTRACTS.md`
- رویهٔ عملیاتی نیست → `docs/BACKUP-AND-RECOVERY.md`، `docs/DATABASE-SETUP.md`
