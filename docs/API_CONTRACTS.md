# قراردادهای API — دروازه واحد

> همه مسیرها از یک دروازه واحد عبور می‌کنند (مبهم‌سازی مسیر):
> `POST {API_BASE}/llwa74/9xkr2mqv/v1/gate?action=<NAME>`

## ⚠️ وضعیت این سند (بازبینی 2026-12-08)

این سند در دوران **Telegram Mini App** نوشته شده و بخشی از آن با کد امروز
نمی‌خواند. جدول زیر می‌گوید کدام بخش با کد **تأیید** شده و کدام **منسوخ** است.
جایی که شک دارید، `workers/edge/src/index.ts` و schemaهای
`packages/shared/src/schemas/` حاکم‌اند.

| بخش | وضعیت |
|---|---|
| قواعد عمومی، کدهای خطا | ✅ اصلاح و تأیید شد |
| فهرست اکشن‌ها (۶۷ مورد) | ✅ از `index.ts` استخراج شد |
| §۱ احراز هویت | ✅ بازنویسی شد (گوگل، نه `initData`) |
| §۲ خانه و دروس، §۳ تلمتری، §۴ پروفایل | ⚠️ بدنه‌ها تأیید نشده؛ schema در کد |
| §۵ فروشگاه و پرداخت | 🪦 **منسوخ** — Stars حذف شد (`0018`)، پرداخت واقعی ندارد |
| §۶ ادمین | ⚠️ بخشی **شکسته** — هنوز با `telegramId` کار می‌کند (پایین را ببینید) |
| §۷ ربات‌ها | 🪦 **منسوخ** — ربات تلگرام وجود ندارد |
| §۸ رمزنگاری payload | 🪦 غیرفعال و بی‌مصرف |

### 🔴 نقص شناخته‌شده: اکشن‌های ادمین با `telegramId`

مهاجرت `0018_deprecate_telegram.sql` ستون `users.telegram_id` را **حذف کرده**،
ولی این مسیرها هنوز با آن کوئری می‌زنند و در زمان اجرا خطا می‌دهند:
`admin-user-detail`، `admin-gift`، `admin-revoke`، `admin-message-send`،
و بخشی از `admin-support-*`. علت: `findUserByTelegramId()` در
`services/repository.ts` به ستونی اشاره می‌کند که وجود ندارد.
**اصلاح پیشنهادی:** شناسایی کاربر با `userId` (UUID) — همان چیزی که JWT
همین حالا در claim `userId` حمل می‌کند.

## قواعد عمومی

| مورد | مقدار |
|---|---|
| احراز هویت | `Authorization: Bearer <JWT>` — به‌جز action های عمومی |
| عمر JWT | **۲ ساعت** (`SECURITY.jwtTtlSeconds = 2 * 60 * 60`) |
| پاسخ موفق | `{ "ok": true, "data": {...}, "requestId": "...", "ts": 1234567890 }` |
| پاسخ خطا | `{ "ok": false, "error": { "code": "...", "message": "...", "userMessageKey": "..." }, "requestId": "...", "ts": ... }` |
| محدودیت نرخ | ۶۰ درخواست در دقیقه / ۲۰۰۰ در روز برای هر کاربر |
| رمزنگاری payload | اختیاری — با هدر `X-Payload-Encrypted: 1` و `ENABLE_PAYLOAD_ENCRYPTION=true` |

## کدهای خطا

| کد | HTTP | معنا |
|---|---|---|
| `UNAUTHORIZED` | 401 | توکن نامعتبر یا غایب، یا حساب بلاک شده |
| `INVALID_GOOGLE_TOKEN` | 401 | `idToken` گوگل رد شد (امضا/audience/انقضا) |
| `TOKEN_EXPIRED` | 401 | JWT منقضی شده |
| `SUBSCRIPTION_REQUIRED` | 402 | تست رایگان تمام شده و اشتراکی نیست |
| `CYCLE_NOT_READY` | 409 | چرخه فعال وجود ندارد یا در حال تولید است |
| `RATE_LIMITED` | 429 | عبور از محدودیت نرخ |
| `CONTENT_REJECTED` | 400 | ورودی توسط فیلتر محتوا رد شد |
| `VALIDATION_ERROR` | 400 | اسکیمای ورودی معتبر نیست |
| `NOT_FOUND` | 404 | اکشن یا منبع وجود ندارد |
| `AI_UNAVAILABLE` | 502 | همه ارائه‌دهنده‌های هوش مصنوعی شکست خوردند |
| `SERVER_MISCONFIGURED` | 500 | env لازم ست نشده (مثلاً `GOOGLE_CLIENT_IDS`) |
| `INTERNAL_ERROR` | 500 | خطای غیرمنتظره |

> کدهای `INVALID_INIT_DATA` و `LESSON_LOCKED` که در نسخهٔ قبلی این سند بودند
> در کد **وجود ندارند** و حذف شدند.

## فهرست اکشن‌ها (۶۷ مورد، استخراج‌شده از `workers/edge/src/index.ts`)

| گروه | اکشن‌ها |
|---|---|
| ورود | `auth-google`، `auth-demo`، `auth-admin` |
| درس و چرخه | `home`، `get-today-lesson`، `complete-lesson`، `due-reviews`، `review-submit`، `retry-cycle`، `gen-status`، `preview-discount` |
| تمرین | `roleplay-start`، `roleplay-turn`، `roleplay-finish`، `evaluate-free-write`، `delayed-check`، `delayed-submit`، `calibration-test`، `calibration-submit`، `mark-part`، `debug-delta` |
| پروفایل | `me`، `onboarding`، `update-profile`، `delete-account`، `progress`، `telemetry` |
| فروشگاه | `plans`، `create-invoice`، `set-coin-rate` |
| پشتیبانی | `support-create`، `support-list`، `support-thread`، `support-reply`، `support-close`، `messages-list`، `messages-read` |
| ادمین | `admin-users`، `admin-user-detail`، `admin-gift`، `admin-revoke`، `admin-stats`، `admin-list-admins`، `admin-set-role`، `admin-map`، `admin-flags`، `admin-flag-set`، `admin-plans`، `admin-plan-create`، `admin-plan-update`، `admin-plan-delete`، `admin-prompts`، `admin-prompt-save`، `admin-prompt-activate`، `admin-support-list`، `admin-support-thread`، `admin-support-reply`، `admin-messages-list`، `admin-message-send` |
| ادمین AI | `admin-ai-providers`، `admin-ai-provider-create`، `admin-ai-provider-update`، `admin-ai-provider-delete`، `admin-ai-provider-reorder`، `admin-ai-provider-test`، `admin-ai-provider-models` |
| سلامت | `health` |

---

## ۱. احراز هویت ✅ (بازنویسی‌شده بر اساس کد)

اکشن `auth` (ورود با `initData` تلگرام) **وجود ندارد**. سه اکشن واقعی:

### `POST ?action=auth-google` — عمومی
اپ موبایل `idToken` گوگل را می‌فرستد؛ سرور آن را با JWKS گوگل بررسی می‌کند
(`lib/google-auth.ts`، با `GOOGLE_CLIENT_IDS`).

```json
{ "idToken": "eyJhbGciOiJSUzI1NiIs..." }
```

پاسخ `data` = `{ token, user }`. توکن JWT با claimهای
`{ googleSub, email, userId, uiLanguage, iat, exp }` امضا می‌شود — **هویت
اصلی `userId` است**، نه ایمیل و نه تلگرام.

`user` خروجی `toUserProfile()` است (`services/repository.ts`):

```json
{
  "id": "uuid",
  "email": "a@b.com",
  "authProvider": "GOOGLE",
  "firstName": "…", "lastName": null, "username": null, "photoUrl": null,
  "uiLanguage": "fa", "languageSource": "MANUAL", "targetLanguage": "en",
  "dialect": null, "dailyMinutes": null,
  "skillLevel": "ZERO", "learningGoal": null, "onboardingDone": false,
  "streakCount": 0, "longestStreak": 0, "starsBalance": 0,
  "isAdmin": false, "adminRole": null,
  "createdAt": "…",
  "subscription": { "planType": "TRIAL", "status": "ACTIVE", "startsAt": "…",
                    "expiresAt": "…", "daysRemaining": 6, "source": "TRIAL" },
  "hasAccess": true
}
```

نکته‌ها:
- `uiLanguage` از locale گوگل حدس زده می‌شود (`fa-IR` → `fa`، بقیه → `en`)
  ولی فقط تا وقتی کاربر خودش انتخاب نکرده (`languageSource`).
- نقش ادمین از `ADMIN_EMAILS` (env) **اولویت** دارد بر نقش ذخیره‌شده در DB؛
  ایمیلِ env ⇒ `SUPER_ADMIN`.
- `dailyMinutes`/`dialect`/`reminderOn`/`reminderTime` از `app_settings`
  خوانده می‌شوند، نه از جدول `users`.

### `POST ?action=auth-demo` — عمومی، فقط با `DEMO_MODE=true`
ورود آزمایشی بدون گوگل؛ هر `deviceId` یک کاربر جدا می‌گیرد و **ادمین
نمی‌شود**. در prod خاموش.

### `POST ?action=auth-admin` — ورود کنسول ادمین
با رمز `ADMIN_PANEL_PASSWORD` و مقایسهٔ زمان‌ثابت؛ نشست `SUPER_ADMIN` صادر
می‌شود. اگر رمز روی سرور ست نشده باشد، **fail closed**.

---

## ۲. خانه و دروس

### `GET ?action=home`
همه چیز برای تب آموزش در یک رفت‌وبرگشت.

```json
{
  "user": { "...همان UserProfile..." },
  "cycle": {
    "id": "uuid",
    "cycleNumber": 2,
    "title": "Workplace negotiation",
    "titleFa": "مذاکره کاری",
    "focusSummary": "...",
    "status": "ACTIVE",
    "progress": { "completedDays": 2, "totalDays": 7, "currentDay": 3 },
    "days": [
      { "dayNumber": 1, "title": "...", "kind": "TEACHING", "status": "COMPLETED",
        "isCompleted": true, "isActive": false, "isLocked": false }
    ],
    "startedAt": "...", "completedAt": null
  },
  "lesson": {
    "id": "uuid",
    "cycleId": "uuid",
    "dayNumber": 3,
    "title": "Quoting a price",
    "titleFa": "اعلام قیمت",
    "kind": "TEACHING",
    "part1": { "type": "PATTERN_DRILL", "explanation": "...", "items": [...] },
    "part2": { "type": "REAL_APPLICATION", "scenario": "...", "questions": [...] },
    "status": "AVAILABLE",
    "isCompleted": false
  },
  "generating": false,
  "generationStatus": null
}
```

اگر `cycle` برابر `null` و `generating` برابر `true` باشد، UI صفحه «در حال آماده‌سازی» را نشان می‌دهد.

### `GET ?action=get-today-lesson`
درس جاری (اولین درس تکمیل‌نشده). در اولین فراخوانی، `status` را به `IN_PROGRESS` و `started_at` را ثبت می‌کند.

```json
{
  "cycleId": "uuid",
  "dayNumber": 3,
  "lesson": { "...همان شکل درس..." }
}
```

خطاها: `SUBSCRIPTION_REQUIRED` (402)، `CYCLE_NOT_READY` (409).

---

## ۳. تلمتری و تکمیل درس

### `POST ?action=telemetry`
رویدادهای رفتارِ کاربر (مکث، رد کردن، تکرار). بدون پاسخ معنادار — فقط پذیرش.

```json
{
  "lessonId": "uuid",           // اختیاری
  "events": [
    { "eventType": "PAUSE", "itemId": "q101", "pauseMs": 4200 },
    { "eventType": "REPLAY", "itemId": "term-3" }
  ]
}
```

`eventType` ∈ `ANSWER | PAUSE | SKIP | REPLAY | HINT_USED | LESSON_START | LESSON_END | SESSION_START | SESSION_END`

پاسخ: `{ "accepted": 2 }`

### `POST ?action=complete-lesson`
**قلب موتور تطبیقی.** این endpoint:

1. جعبه‌های لایتنر را از پاسخ‌های درس به‌روز می‌کند
2. تلمتری را ثبت می‌کند
3. درس بعدی را آزاد می‌کند (یا چرخه را تمام می‌کند)
4. پاداش استارز و استریک را محاسبه می‌کند
5. **اگر روز ۷ بود:** گزارش Delta می‌سازد و تولید چرخه بعدی را در صف می‌گذارد

ورودی:

```json
{
  "lessonId": "uuid",
  "durationSeconds": 340,
  "answers": [
    { "itemId": "term-0", "isCorrect": true, "responseMs": 3200, "linkedTerm": "Offer a discount" },
    { "itemId": "q101", "isCorrect": false, "responseMs": 7800, "linkedTerm": "Is there any flexibility", "usedHint": true }
  ]
}
```

پاسخ:

```json
{
  "dayNumber": 3,
  "score": { "score": 82, "accuracy": 78, "speedBonus": 60, "isPerfect": false },
  "reward": 10,
  "streak": 6,
  "cycleCompleted": false,
  "nextCycleTriggered": false,
  "generationDeferred": null,
  "appLocked": false
}
```

مقادیر `generationDeferred`:

| مقدار | معنا |
|---|---|
| `null` | نیازی به تولید نبود، یا QStash با موفقیت صف‌بندی کرد |
| `"inline"` | QStash تنظیم نشده؛ تولید در همان isolate اجرا می‌شود |
| `"queue_unavailable"` | صف‌بندی شکست خورد (خطای ارسال به QStash) |
| `"calendar_paused"` | **قاعده توقف تقویم**: کاربر بیش از ۱۲ روز در چرخه مانده و روز ۷ را تمام نکرده → هیچ فراخوانی AI انجام نشد |

> **نکته پیاده‌سازی idempotency:** اگر درسی قبلاً تکمیل شده باشد، پاسخ `{ "alreadyCompleted": true }` برمی‌گردد و هیچ پاداشی دوباره داده نمی‌شود.

---

## ۴. پروفایل و تنظیمات

### `POST ?action=onboarding`
اولین چرخه را می‌سازد.

```json
{ "uiLanguage": "fa", "targetLanguage": "en", "skillLevel": "A2", "learningGoal": "BUSINESS" }
```

پاسخ: `{ "onboardingComplete": true, "firstCycleId": "uuid", "generating": true }`

### `POST ?action=update-profile`
```json
{ "uiLanguage": "en", "targetLanguage": "de", "learningGoal": "TRAVEL", "timezone": "Asia/Tehran" }
```
همه فیلدها اختیاری. هر بار که `uiLanguage` فرستاده شود، `language_source` به `MANUAL` تغییر می‌کند.

### `POST ?action=delete-account`
تمام داده‌ها را با cascade حذف می‌کند. پاسخ: `{ "deleted": true }`

### `GET ?action=progress`
داشبورد با `accuracyPct`، `masteredWords`، `qualitativeSkills` (مثل «الان می‌تونی در هتل صحبت کنی») و نمودار فعالیت هفتگی.

---

## ۵. فروشگاه و پرداخت 🪦 منسوخ

> این بخش جریان **Telegram Stars** را توصیف می‌کند. مهاجرت `0018` جدول
> `star_transactions` و ستون‌های `price_stars` را حذف کرد، ولی
> `routes/store.ts` هنوز به `finalPriceStars` و `create-invoice` (لینک
> `t.me/$…`) اشاره می‌کند. یعنی این مسیر **کار نمی‌کند و مالک محصولی ندارد**.
> پرداخت واقعی (زرین‌پال/کافه‌بازار/مایکت) تصمیم باز ۱ در `docs/PLAN.md` §۶
> است و در فاز ۵ ساخته می‌شود.

### `GET ?action=plans` — عمومی
```json
{
  "plans": [
    { "id": "1_month", "planType": "1_MONTH", "titleFa": "۱ ماهه", "durationDays": 30,
      "priceIrr": 750000, "priceStars": 175, "discountPercent": 20,
      "finalPriceIrr": 600000, "finalPriceStars": 140, "badge": "POPULAR", "isActive": true }
  ],
  "paymentMethods": { "telegramStars": true, "zarinpal": false, "adminReceipt": false },
  "starsOnly": true
}
```

### `POST ?action=create-invoice`
```json
{ "planId": "1_month" }
```
پاسخ: `{ "invoiceLink": "https://t.me/$...", "planId": "1_month", "amountStars": 140, "planTitle": "۱ ماهه" }`

سپس کلاینت `openInvoice(invoiceLink)` را صدا می‌زند. تلگرام بعد از پرداخت، `successful_payment` را به وب‌هوک ربات می‌فرستد و اشتراک آنجا شارژ می‌شود.

**اعتبارسنجی سمت سرور:** در `fulfilStarPayment` مبلغ پرداخت‌شده با قیمت پلن مقایسه می‌شود. پرداخت کمتر از مبلغ مورد انتظار رد می‌شود. همچنین `telegram_payment_charge_id` یکتاست، پس تکرار update باعث شارژ دوباره نمی‌شود.

---

## ۶. ادمین

> ⚠️ **بخشی از این بخش شکسته است.** `admin-user-detail`، `admin-gift`،
> `admin-revoke` و `admin-message-send` هنوز کاربر را با `telegramId`
> شناسایی می‌کنند، در حالی که ستون `users.telegram_id` حذف شده است.
> اصلاح: پارامتر `userId` (UUID).

مسیرها نیاز به `TELEGRAM_ADMIN_IDS` دارند (با کاما جدا). در غیر این صورت ۴۰۳.

### `GET ?action=admin-users&limit=25&offset=0&q=علی`
جستجو با `q`: اگر عددی باشد روی `telegram_id`، وگرنه روی `username` و `first_name`.

### `GET ?action=admin-user-detail&telegramId=123456`
اطلاعات کامل: کاربر، اشتراک، چرخه، آمار واژگان در ۵ جعبه.

### `POST ?action=admin-gift` ★
هدیه دستی اشتراک — قابلیت کلیدی فاز اول.

```json
{
  "telegramId": 123456789,
  "planType": "3_MONTHS",
  "extend": true,
  "note": "هدیه تبلیغاتی"
}
```

- `extend: true` → از **انتهای اشتراک فعال فعلی** محاسبه می‌شود (جمع می‌شود)
- `extend: false` → اشتراک جدید جایگزین می‌شود

پاسخ:
```json
{
  "granted": true,
  "target": { "telegramId": 123456789, "name": "علی رضایی" },
  "subscription": { "id": "uuid", "planType": "3_MONTHS", "startsAt": "...", "expiresAt": "...", "source": "ADMIN_GIFT" },
  "replacedActive": false
}
```

هر اهدا در جدول `admin_grants` با شناسه ادمین ثبت می‌شود (audit trail). کاربر هم از طریق ربات مطلع می‌شود.

### `POST ?action=admin-revoke`
```json
{ "telegramId": 123456789 }
```

### `GET ?action=admin-stats`
`{ "stats": { "totalUsers": 120, "activeSubscriptions": 45, ... }, "plans": [...] }`

### `GET ?action=admin-ai-providers`
لیست کامل موتورهای هوش مصنوعی + ترتیب واقعی failover + لاگ تلاش‌های اخیر.

```json
{
  "providers": [
    {
      "id": "uuid",
      "label": "Gemini Flash (اصلی)",
      "protocol": "gemini",
      "vendor": "gemini",
      "model": "gemini-2.5-flash",
      "baseUrl": null,
      "keyHint": "••••4Xk2",
      "fromEnv": false,
      "priority": 1,
      "isActive": true,
      "temperature": 0.8,
      "maxOutputTokens": 32768,
      "supportsJsonSchema": true,
      "healthStatus": "healthy",
      "lastError": null,
      "consecutiveFailures": 0,
      "totalSuccesses": 42,
      "totalFailures": 1,
      "lastSuccessAt": "2026-10-11T00:00:00Z",
      "lastFailureAt": null,
      "note": null,
      "usable": true
    }
  ],
  "attempts": [
    { "id": 1, "provider_label": "DeepSeek", "model": "deepseek-chat",
      "attempt_no": 1, "phase": "initial", "ok": false,
      "latency_ms": 8420, "error": "503 Service Unavailable", "created_at": "..." }
  ],
  "chain": [{ "id": "uuid", "label": "Gemini Flash (اصلی)", "model": "gemini-2.5-flash" }],
  "encryptionReady": true
}
```

> **کلید API هرگز برگردانده نمی‌شود.** فقط `keyHint` (چهار کاراکتر آخر) برای شناسایی.
> `usable: false` یعنی کلید قابل رمزگشایی نیست و موتور از این provider رد می‌شود.

### `POST ?action=admin-ai-provider-create`
```json
{
  "label": "DeepSeek (جایگزین)",
  "protocol": "openai_compatible",
  "vendor": "deepseek",
  "model": "deepseek-chat",
  "baseUrl": null,
  "apiKey": "sk-...",
  "priority": 2,
  "isActive": true,
  "temperature": 0.8,
  "maxOutputTokens": 8192,
  "supportsJsonSchema": false,
  "note": null
}
```
- `priority` پیش‌فرض ۱۰۰ · `isActive` پیش‌فرض `true`
- برای `openai_compatible` غیر از deepseek، فیلد `baseUrl` **الزامی** است.

### `POST ?action=admin-ai-provider-update&id=<uuid>`
همه فیلدها اختیاری‌اند. **نبودِ `apiKey` یعنی کلید فعلی حفظ شود** (برای ویرایش نام بدون وارد کردن مجدد کلید).

### `POST ?action=admin-ai-provider-delete&id=<uuid>`

### `POST ?action=admin-ai-provider-reorder`
```json
{ "order": ["uuid-1", "uuid-2", "uuid-3"] }
```
اولویت‌ها به‌صورت ۱..n بازنویسی می‌شوند. ترتیب آرایه = ترتیب واقعی failover.

### `POST ?action=admin-ai-provider-test&id=<uuid>`
یک فراخوانی واقعی و ارزان انجام می‌دهد تا کلید پیش از اعتماد تست شود.
```json
{ "ok": true, "ms": 640, "sample": "OK" }
```

---

## ۷. وب‌هوک‌ها و مسیرهای داخلی 🪦 منسوخ

> ربات تلگرام (کاربر و ادمین) دیگر وجود ندارد. اکشن‌های `*-bot` در
> `index.ts` ثبت نشده‌اند. `TELEGRAM_BOT_TOKEN` در env بی‌مصرف است.

| مسیر | محافظت |
|---|---|
| `POST /telegram/webhook` | هدر `X-Telegram-Bot-Api-Secret-Token` |
| `POST /telegram/admin-webhook` | شناسه ادمین در بدنه چک می‌شود |
| `POST /internal/queue?internal=generate-cycle` | امضای QStash (`Upstash-Signature`) با SHA-256 |

### دستورات ربات کاربر
`/start` · `/app` · `/store` · `/buy` · `/help`

### دستورات ربات ادمین
```
/gift <telegram_id> <plan> [روزهای اضافه]
/user <telegram_id>
/revoke <telegram_id>
/stats
/plans
/help
```
پلن‌های معتبر: `TRIAL` · `2_WEEKS` · `1_MONTH` · `3_MONTHS` · `6_MONTHS` · `1_YEAR`
(نام‌های کوتاه هم پذیرفته می‌شود: `2W`, `1M`, `3M`, `6M`, `1Y`)

---

## ۸. لایه رمزنگاری payload 🪦 غیرفعال

> با `ENABLE_PAYLOAD_ENCRYPTION=true` قابل فعال‌شدن است، ولی هیچ‌جا روشن
> نیست و کلیدش باید در باندل کلاینت باشد، پس محرمانگی اضافه نمی‌کند.
> TLS + JWT کافی است. این لایه را به‌عنوان بخشی از معماری فعلی در نظر نگیرید.

وقتی `ENABLE_PAYLOAD_ENCRYPTION=true` باشد، بدنه پاسخ رمز می‌شود:

```json
{ "alg": "A256GCM", "iv": "base64...", "ct": "base64..." }
```

و هدر `X-Payload-Encrypted: 1` تنظیم می‌شود. کلید از `PAYLOAD_ENCRYPTION_KEY` مشتق می‌شود.

> ⚠️ **هشدار صادقانه:** در یک Telegram Mini App کلید باید داخل باندل جاوااسکریپت باشد، پس هر کاربری با DevTools به آن دسترسی دارد. این لایه فقط در برابر شنود ساده محافظت می‌کند — **محرمانگی واقعی اضافه نمی‌کند**. پیش‌فرض آن `false` است.
>
> اگر به محرمانگی واقعی نیاز دارید، مسیر درست `initData HMAC` + `TLS` است که پیاده‌سازی شده، یا در فاز ۲ برای اپ نیتیو با کلید در Secure Enclave.
