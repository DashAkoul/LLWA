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
| فهرست اکشن‌ها (۷۲ مورد) | ✅ از `index.ts` استخراج شد |
| §۱ احراز هویت | ✅ بازنویسی شد (گوگل، نه `initData`) |
| §۲ خانه و دروس، §۳ تلمتری، §۴ پروفایل | ⚠️ بدنه‌ها تأیید نشده؛ schema در کد |
| §۵ فروشگاه و پرداخت | ✅ اسکلت کافهبازار/مایکت؛ credential و SDK بومی باقی است |
| §۶ ادمین | ✅ اصلاح شد — شناسایی کاربر فقط با `userId` (UUID) |
| §۷ ربات‌ها | 🪦 **منسوخ** — ربات تلگرام وجود ندارد |
| §۸ رمزنگاری payload | 🪦 غیرفعال و بی‌مصرف |

### ✅ هویت ادمین: `userId` (UUID)

بعد از `0018_deprecate_telegram.sql` و `0020_drop_telegram_leftovers.sql`
هیچ مسیر ادمینی با `telegram_id` کار نمیکند. تمام اکشنها کاربر را با
`userId` (همان claim موجود در JWT) پیدا میکنند. نقش SUPER_ADMIN از
`ADMIN_EMAILS` یا `users.admin_role` تعیین میشود.

## قواعد عمومی

| مورد | مقدار |
|---|---|
| احراز هویت | `Authorization: Bearer <JWT>` — به‌جز action های عمومی |
| عمر JWT | **۳۰ روز** (`SECURITY.jwtTtlSeconds = 30 * 24 * 60 * 60`) — نشست موبایل؛ کوتاه‌تر بودنش باعث می‌شد کاربر هر بار باز کردن اپ به صفحهٔ ورود برگردد |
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
| `CONTENT_INVALID` | 400 | نسخهٔ محتوا قواعد قطعی `validateItemContent` را رد کرد (بازبینی فاز ۱) |
| `VALIDATION_ERROR` | 400 | اسکیمای ورودی معتبر نیست |
| `NOT_FOUND` | 404 | اکشن یا منبع وجود ندارد |
| `AI_UNAVAILABLE` | 502 | همه ارائه‌دهنده‌های هوش مصنوعی شکست خوردند |
| `SERVER_MISCONFIGURED` | 500 | env لازم ست نشده (مثلاً `GOOGLE_CLIENT_IDS`) |
| `INTERNAL_ERROR` | 500 | خطای غیرمنتظره |

> کدهای `INVALID_INIT_DATA` و `LESSON_LOCKED` که در نسخهٔ قبلی این سند بودند
> در کد **وجود ندارند** و حذف شدند.

## فهرست اکشن‌ها (۷۲ مورد، استخراج‌شده از `workers/edge/src/index.ts`)

| گروه | اکشن‌ها |
|---|---|
| ورود | `auth-google`، `auth-demo`، `auth-admin` |
| درس و چرخه | `home`، `get-today-lesson`، `complete-lesson`، `due-reviews`، `review-submit`، `retry-cycle`، `gen-status`، `preview-discount` |
| تمرین | `roleplay-start`، `roleplay-turn`، `roleplay-finish`، `evaluate-free-write`، `delayed-check`، `delayed-submit`، `calibration-test`، `calibration-submit`، `mark-part`، `debug-delta` |
| پروفایل | `me`، `onboarding`، `update-profile`، `delete-account`، `progress`، `telemetry` |
| فروشگاه | `plans`، `create-invoice`، `confirm-store-purchase`، `set-coin-rate` |
| پشتیبانی | `support-create`، `support-list`، `support-thread`، `support-reply`، `support-close`، `messages-list`، `messages-read` |
| ادمین | `admin-users`، `admin-user-detail`، `admin-gift`، `admin-revoke`، `admin-stats`، `admin-list-admins`، `admin-set-role`، `admin-map`، `admin-flags`، `admin-flag-set`، `admin-plans`، `admin-plan-create`، `admin-plan-update`، `admin-plan-delete`، `admin-prompts`، `admin-prompt-save`، `admin-prompt-activate`، `admin-support-list`، `admin-support-thread`، `admin-support-reply`، `admin-messages-list`، `admin-message-send` |
| ادمین AI | `admin-ai-providers`، `admin-ai-provider-create`، `admin-ai-provider-update`، `admin-ai-provider-delete`، `admin-ai-provider-reorder`، `admin-ai-provider-test`، `admin-ai-provider-models` |
| ادمین — کتابخانهٔ محتوا | `content-import`، `content-items`، `content-variants`، `content-review` |
| سلامت | `health` |

> فاز ۳ (اتصال موتور برنامه) **هیچ اکشن جدیدی اضافه نکرد**. فقط فلگ سمت
> سرور `curriculum_plan_nodes` (پیشفرض خاموش) منبع تولید چرخه را عوض میکند:
> خاموش ⇒ مسیر AI قدیمی، روشن ⇒ اسکلت قطعی + مونتاژ از کتابخانه. شکل پاسخ
> API و ساختار `part_1_data` تغییری نکردهاند.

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

## ۵. فروشگاه و پرداخت (کافهبازار / مایکت)

تصمیم فاز ۵: پرداخت داخلی کافهبازار / مایکت. Telegram Stars کاملاً حذف شد.
سرور **هیچ** مبلغ یا entitlementای را از کلاینت نمیپذیرد: فقط token خرید
دریافت میکند، آن را نزد فروشگاه تأیید میکند و سپس اشتراک اعطا مینماید.

### `GET ?action=plans` — عمومی
```json
{
  "plans": [
    { "id": "1_month", "planType": "1_MONTH", "titleFa": "۱ ماهه", "durationDays": 30,
      "priceIrr": 750000, "discountPercent": 5, "finalPriceIrr": 712500,
      "badge": "POPULAR", "isActive": true }
  ],
  "paymentMethods": {
    "bazaar": true, "myket": false, "zarinpal": false,
    "adminReceipt": false, "telegramStars": false
  },
  "starsOnly": false
}
```

### `POST ?action=confirm-store-purchase`
```json
{
  "provider": "bazaar",
  "sku": "1_month",
  "purchaseToken": "...",
  "orderId": "..."
}
```
پاسخ موفق: `{ "ok": true, "data": { "granted": true, "subscription": {...} } }`
در صورت تکرار همان token: `{ "alreadyGranted": true, "subscriptionId": "..." }`.

خطاها: `503 PAYMENT_UNAVAILABLE` وقتی endpoint تأیید تنظیم نشده،
`402 PAYMENT_VERIFICATION_FAILED` وقتی فروشگاه token را رد کرد،
`404` برای SKU ناشناخته.

**idempotency:** جدول `store_purchases` با `(provider, purchase_token)` یکتا
مانع اعطای دوباره میشود. `sku` برگشتی از فروشگاه حتماً با `sku` درخواستی مقایسه
میشود. توکنها فقط از env (`BAZAAR_VERIFY_URL`، `BAZAAR_API_TOKEN`،
`MYKET_VERIFY_URL`، `MYKET_API_TOKEN`) خوانده میشوند.

### `POST ?action=create-invoice` — legacy
همیشه `410 PAYMENT_UNAVAILABLE` برمیگرداند تا کلاینت قدیمی پیام روشن ببیند.

> نصب SDK بومی کافهبازار/مایکت و گرفتن credential فروشگاه خارج از مخزن
> باقی است؛ تا آن زمان روتها با پیکربندی غیرواقعی 503 میدهند و هیچ اشتراکی
> اعطا نمیشود.

---

## ۶. ادمین

> مسیرها نیاز به نقش ادمین دارند: ایمیل در `ADMIN_EMAILS` یا `users.admin_role`.
> در غیر این صورت ۴۰۳.

### `GET ?action=admin-users&limit=25&offset=0&q=علی`
جستجو با `q` روی `email`، `username` و `first_name`.


### `GET ?action=admin-user-detail&userId=<uuid>`
اطلاعات کامل: کاربر، اشتراک، چرخه، آمار واژگان در ۵ جعبه.

### `POST ?action=admin-gift` ★
هدیه دستی اشتراک — قابلیت کلیدی فاز اول.

```json
{
  "userId": "8f14e45f-ea0f-4a2b-9c1d-2f7a9b0c3d11",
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
  "target": { "id": "8f14e45f-...", "email": "ali@example.com", "name": "علی رضایی" },
  "subscription": { "id": "uuid", "planType": "3_MONTHS", "startsAt": "...", "expiresAt": "...", "source": "ADMIN_GIFT" },
  "replacedActive": false
}
```

هر اهدا در جدول `admin_grants` با شناسه ادمین ثبت می‌شود (audit trail). کاربر هم از طریق ربات مطلع می‌شود.

### `POST ?action=admin-revoke`
```json
{ "userId": "8f14e45f-ea0f-4a2b-9c1d-2f7a9b0c3d11" }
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

### ۶.۱ کتابخانهٔ محتوا (فاز ۱)

چهار اکشن فقط ادمین. محتوا در این مسیرها **ساخته/ویرایش نمیشود**؛ نسخهها
فقط یک مرحله در ماشین حالت جلو میروند (`draft → validating → approved →
published`). نسخهٔ `published` تغییرناپذیر است.

| اکشن | متد | ورودی | پاسخ `data` |
|---|---|---|---|
| `content-import` | POST | `{ limit?: number }` (۱..۱۰۰۰) | `{ imported: { items, variants } }` |
| `content-items` | GET | `limit`، `offset` | `{ items, publishedVariants }` |
| `content-variants` | GET | `status?` | `{ variants }` |
| `content-review` | POST | `{ variantId, decision: 'approved' \| 'blocked', note? }` | `{ ok, from, to }` |

`content-review` قبل از `validating → approved`، `validateItemContent` را با
قواعد قطعی (`@llwa/shared/curriculum`) اجرا میکند؛ در صورت نقص، پاسخ
`CONTENT_INVALID` با جزئیات مشکلات برگردانده میشود. پیشبرد `draft → validating`
یک اقدام فنی است و در تاریخچهٔ بازبینی ثبت نمیشود.

---

### ۶.۲ روش‌های ورود و درگاه‌های پرداخت

تنظیمات در `app_settings` نگه‌داری می‌شوند (`auth_methods` و
`store_providers`) تا تغییرشان **بدون دیپلوی** ممکن باشد. دو قاعدهٔ سخت:

1. **هیچ رازی برنمی‌گردد.** توکن فروشگاه با `PROVIDER_ENCRYPTION_KEY` رمز
   می‌شود و پاسخ‌ها فقط `hasToken` و یک ماسک (`••••••••`) می‌دهند.
2. **env پشتیبان است، نه منبع اصلی.** اگر ردیفی در DB نباشد، مقدار env
   استفاده می‌شود (نصب‌های فعلی نمی‌شکنند).

| اکشن | کلاس | ورودی | پاسخ `data` |
|---|---|---|---|
| `auth-config` | PUBLIC | — | `{ methods: [{ key, label }], demoMode }` |
| `admin-auth-methods` | ADMIN (SUPER_ADMIN) | — | `{ methods: [{ key, label, description, implemented, available, enabled, settings, fields, activeInApp }] }` |
| `admin-auth-method-set` | ADMIN (SUPER_ADMIN) | `{ method, enabled, settings? }` | `{ ok, method, enabled, updatedBy }` |
| `admin-store-settings` | ADMIN (SUPER_ADMIN, FINANCE) | — | `{ providers: [{ key, label, enabled, ready, hasToken, tokenHint, packageName, verifyUrl, merchantId, note, fields }] }` |
| `admin-store-setting-set` | ADMIN (SUPER_ADMIN, FINANCE) | `{ provider, enabled?, packageName?, verifyUrl?, merchantId?, note?, apiToken?, clearToken? }` | `{ ok, provider }` |

**تفکیک «روشن» از «در اپ دیده می‌شود»:** `enabled` تصمیم ادمین است و
`available` وضعیت زیرساخت (کلید گوگل، سرویس پیامک، …). اپ فقط روش‌هایی را
می‌گیرد که `enabled && available` باشند؛ `activeInApp` همین ترکیب را برای
پنل گزارش می‌کند تا ادمین بداند چرا دکمه‌اش در اپ نیست.

`method` ∈ `google | apple | email | phone | demo`؛ `provider` ∈
`bazaar | myket | zarinpal | manualReceipt`. `verifyUrl` باید `https://`
باشد (وگرنه ۴۲۲). `apiToken` فقط-نوشتنی است؛ برای حذف `clearToken: true`.
فیلد `apiToken` در `fields` برنمی‌گردد — پنل یک ورودی `type="password"`
اختصاصی رندر می‌کند.

`plans.paymentMethods` از همین تنظیمات ساخته می‌شود: درگاهی که خاموش یا ناقص
باشد `false` برمی‌گردد و در اپ نمایش داده نمی‌شود.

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
/gift <userId> <plan> [روزهای اضافه]
/user <userId>
/revoke <userId>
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
