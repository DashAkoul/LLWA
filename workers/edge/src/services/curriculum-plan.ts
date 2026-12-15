/**
 * تجزیهٔ قطعی نقشه به گام و چرخه — «تولید تنبل» بدون AI.
 *
 * ⚠️ چرا این فایل لازم شد:
 * پیش از این `ensurePlan` هر ایستگاه را به **یک** گام نگاشت می‌کرد
 * («هر مرحلهٔ نقشه → یک ایستگاه + یک گام»). نتیجه این بود که عملاً سطح «گام»
 * وجود نداشت و چرخه‌ها مستقیم زیر ایستگاه ساخته می‌شدند. اما مدل محصول
 * پنج سطح دارد و ایستگاه باید ۳ تا ۶ گام داشته باشد، هر گام ۱ تا ۳ چرخه.
 *
 * ⚠️ مرز قطعیت (docs/CONTRACT.md):
 *   - انتخاب گام و چرخه **قطعی** است؛ هیچ فراخوانی مدلی اینجا نیست (C7، C12).
 *   - محتوا فقط در سطح درس متولد می‌شود (C5) — اینجا فقط معیار و عنوان است.
 *   - معیار خروج هر گام باید معیار ایستگاه را بپوشاند (C4).
 *
 * خروجی این ماژول یک «قالب» است که با نقشهٔ کاربر (ایستگاه‌ها) تراز می‌شود؛
 * عنوان ایستگاه‌ها از `LearningMap.stages` می‌آید، نه از اینجا.
 */

import type { TransferTask } from '@llwa/shared/curriculum';

/** سقف و کف اندازهٔ سطوح (C4: ۳–۶ گام در ایستگاه، ۱–۳ چرخه در گام) */
export const MIN_STEPS_PER_STATION = 3;
export const MAX_STEPS_PER_STATION = 6;
export const MIN_CYCLES_PER_STEP = 1;
export const MAX_CYCLES_PER_STEP = 3;

/** هر چرخه دقیقاً یک بستهٔ ۷ روزه است (۵ آموزش + انتقال + مرور) */
export const LESSONS_PER_CYCLE = 7;

export interface CycleTemplate {
  /** عنوان کوتاه انگلیسی — برای پرامپت و لاگ */
  title: string;
  titleUi: string;
  /** آنچه در ۷ روز این چرخه ساخته می‌شود */
  focus: string;
  focusUi: string;
}

export interface StepTemplate {
  title: string;
  titleUi: string;
  /** شایستگی — «چه کاری را می‌توانم انجام دهم» */
  competency: string;
  competencyUi: string;
  cycles: CycleTemplate[];
}

export interface StepCriteria {
  minAccuracy: number;
  minMasteredTerms: number;
  maxWeakTerms: number;
}

export interface StationCriteriaInput {
  minAccuracy: number;
  minMasteredTerms: number;
  maxWeakTerms: number;
}

/**
 * قالب گام‌های هر ایستگاه — بر اساس **جایگاه ایستگاه** در نقشه، نه عنوانش.
 *
 * ⚠️ چرا بر اساس جایگاه: عنوان ایستگاه از نقشه می‌آید و ممکن است با AI
 * بازنویسی شود (`planStages`). اگر کلید قالب عنوان بود، با هر بازنویسی
 * عنوان، گام‌ها عوض می‌شدند و نقشهٔ نیمه‌کاره می‌شکست.
 */
const STATION_STEP_TEMPLATES: readonly (readonly StepTemplate[])[] = [
  // ── ایستگاه ۱: پایه‌های ارتباط ────────────────────────────────────
  [
    {
      title: 'Sounds and word shapes',
      titleUi: 'صداها و شکل واژه',
      competency: 'Recognise and repeat the sounds and stress of common words.',
      competencyUi: 'صدا و تکیهٔ واژه‌های پرکاربرد را می‌شنوم و تکرار می‌کنم',
      cycles: [
        {
          title: 'Word rhythm',
          titleUi: 'آهنگ واژه',
          focus: 'Syllables, stress and short listening discrimination.',
          focusUi: 'هجا، تکیه و تمایز شنیداری کوتاه',
        },
        {
          title: 'Close sounds',
          titleUi: 'صداهای نزدیک',
          focus: 'Hear the difference between similar sounds in minimal pairs.',
          focusUi: 'تفاوت صداهای نزدیک را در جفت‌واژه‌ها می‌شنوم',
        },
      ],
    },
    {
      title: 'Introducing yourself',
      titleUi: 'معرفی خود',
      competency: 'Say who you are, where you are from and what you do.',
      competencyUi: 'می‌گویم کی هستم، اهل کجا هستم و چه کار می‌کنم',
      cycles: [
        {
          title: 'Name and origin',
          titleUi: 'نام و سرزمین',
          focus: 'Name, country and nationality in one clean sentence.',
          focusUi: 'نام، کشور و ملیت در یک جملهٔ روشن',
        },
        {
          title: 'Work and routine',
          titleUi: 'کار و روزمرگی',
          focus: 'Job, study and one habit — present simple only.',
          focusUi: 'شغل، تحصیل و یک عادت — فقط حال ساده',
        },
      ],
    },
    {
      title: 'Greeting and replying',
      titleUi: 'احوال‌پرسی و پاسخ',
      competency: 'Greet someone and answer a short greeting naturally.',
      competencyUi: 'سلام می‌کنم و به احوال‌پرسی کوتاه طبیعی جواب می‌دهم',
      cycles: [
        {
          title: 'Hello and how are you',
          titleUi: 'سلام و حال شما',
          focus: 'Greetings by time of day, plus three natural replies.',
          focusUi: 'سلامِ مناسب هر ساعت روز و سه پاسخ طبیعی',
        },
      ],
    },
    {
      title: 'Asking two simple questions',
      titleUi: 'دو سؤال ساده',
      competency: 'Ask two simple questions back instead of only answering.',
      competencyUi: 'به‌جای فقط جواب دادن، دو سؤال ساده هم می‌پرسم',
      cycles: [
        {
          title: 'Question forms',
          titleUi: 'شکل سؤال',
          focus: 'Yes/no and wh-questions about the other person.',
          focusUi: 'سؤال بله/خیر و سؤال پرسشی دربارهٔ طرف مقابل',
        },
      ],
    },
  ],

  // ── ایستگاه ۲: موقعیت‌های ضروری ───────────────────────────────────
  [
    {
      title: 'Ordering food and drink',
      titleUi: 'سفارش غذا و نوشیدنی',
      competency: 'Order what you want and handle one follow-up question.',
      competencyUi: 'آنچه می‌خواهم سفارش می‌دهم و یک سؤال بعدی را مدیریت می‌کنم',
      cycles: [
        {
          title: 'Menu basics',
          titleUi: 'پایهٔ منو',
          focus: 'Items, quantities and polite requests.',
          focusUi: 'آیتم‌ها، مقدار و درخواست مؤدبانه',
        },
        {
          title: 'Changes and allergies',
          titleUi: 'تغییر سفارش و حساسیت',
          focus: 'Ask for a change and state a restriction.',
          focusUi: 'درخواست تغییر و گفتن محدودیت غذایی',
        },
      ],
    },
    {
      title: 'Price and payment',
      titleUi: 'قیمت و پرداخت',
      competency: 'Ask the price, understand the number and pay.',
      competencyUi: 'قیمت می‌پرسم، عدد را می‌فهمم و پرداخت می‌کنم',
      cycles: [
        {
          title: 'Numbers and prices',
          titleUi: 'عدد و قیمت',
          focus: 'Numbers up to a thousand, spoken fast.',
          focusUi: 'عدد تا هزار، با سرعت گفتار طبیعی',
        },
        {
          title: 'Paying and receipts',
          titleUi: 'پرداخت و رسید',
          focus: 'Card or cash, change, and asking for a receipt.',
          focusUi: 'کارت یا نقد، باقی پول و گرفتن رسید',
        },
      ],
    },
    {
      title: 'Directions and places',
      titleUi: 'مسیر و مکان',
      competency: 'Ask for a place and follow two-step directions.',
      competencyUi: 'آدرس یک مکان را می‌پرسم و مسیر دو مرحله‌ای را دنبال می‌کنم',
      cycles: [
        {
          title: 'Asking the way',
          titleUi: 'پرسیدن مسیر',
          focus: 'Landmarks, distance and polite openings.',
          focusUi: 'نشانه‌های مسیر، فاصله و شروع مؤدبانه',
        },
        {
          title: 'Following directions',
          titleUi: 'دنبال کردن مسیر',
          focus: 'Left/right, straight, next to — heard once.',
          focusUi: 'چپ/راست، مستقیم، کنارِ — فقط یک بار شنیده',
        },
      ],
    },
    {
      title: 'Asking for help',
      titleUi: 'کمک خواستن',
      competency: 'Signal that you did not understand and ask for a repeat.',
      competencyUi: 'می‌گویم نفهمیدم و درخواست تکرار می‌کنم',
      cycles: [
        {
          title: 'Repair phrases',
          titleUi: 'عبارت‌های ترمیم',
          focus: 'Slow down, repeat, spell it, write it.',
          focusUi: 'آهسته‌تر، تکرار کن، هجی کن، بنویس',
        },
      ],
    },
  ],

  // ── ایستگاه ۳: گفت‌وگوی دوطرفه ────────────────────────────────────
  [
    {
      title: 'Answering and asking back',
      titleUi: 'پاسخ و سؤال برگشتی',
      competency: 'Keep the exchange alive by returning a question.',
      competencyUi: 'با برگرداندن سؤال، گفت‌وگو را زنده نگه می‌دارم',
      cycles: [
        {
          title: 'Short answers plus one',
          titleUi: 'پاسخ کوتاه به‌علاوهٔ یک',
          focus: 'Answer, then add one sentence of your own.',
          focusUi: 'جواب می‌دهم و یک جملهٔ خودم اضافه می‌کنم',
        },
        {
          title: 'Follow-up questions',
          titleUi: 'سؤال پیگیری',
          focus: 'Ask about the detail the other person just mentioned.',
          focusUi: 'دربارهٔ جزئیاتی که طرف مقابل گفت سؤال می‌کنم',
        },
      ],
    },
    {
      title: 'Fixing misunderstandings',
      titleUi: 'رفع سوءتفاهم',
      competency: 'Notice a misreading and repair it without switching language.',
      competencyUi: 'سوءتفاهم را می‌فهمم و بدون تغییر زبان درستش می‌کنم',
      cycles: [
        {
          title: 'Checking meaning',
          titleUi: 'بررسی معنا',
          focus: 'Do you mean…? So you are saying…?',
          focusUi: 'منظورت این است که…؟ یعنی می‌گویی…؟',
        },
        {
          title: 'Correcting yourself',
          titleUi: 'اصلاح خودم',
          focus: 'Self-repair mid-sentence without freezing.',
          focusUi: 'وسط جمله خودم را اصلاح می‌کنم بدون اینکه بمانم',
        },
      ],
    },
    {
      title: 'Opinions and preferences',
      titleUi: 'نظر و ترجیح',
      competency: 'Say what you like, dislike and why — briefly.',
      competencyUi: 'می‌گویم چه چیزی را دوست دارم و چرا — کوتاه',
      cycles: [
        {
          title: 'Like and prefer',
          titleUi: 'دوست داشتن و ترجیح',
          focus: 'Preference verbs and one reason clause.',
          focusUi: 'فعل‌های ترجیح و یک جملهٔ دلیل',
        },
        {
          title: 'Agreeing and disagreeing',
          titleUi: 'موافقت و مخالفت',
          focus: 'Polite agreement, soft disagreement.',
          focusUi: 'موافقت مؤدبانه و مخالفت نرم',
        },
      ],
    },
    {
      title: 'Opening and closing',
      titleUi: 'شروع و پایان گفت‌وگو',
      competency: 'Start a conversation and end it without awkward silence.',
      competencyUi: 'گفت‌وگو را شروع و بدون سکوت ناخوشایند تمام می‌کنم',
      cycles: [
        {
          title: 'Small talk frame',
          titleUi: 'چارچوب گپ کوتاه',
          focus: 'Openers, transitions and exit lines.',
          focusUi: 'شروع، گذار و جملهٔ خداحافظی',
        },
      ],
    },
  ],

  // ── ایستگاه ۴: موقعیت تازه (انتقال) ───────────────────────────────
  [
    {
      title: 'Describing an unfamiliar situation',
      titleUi: 'توصیف موقعیت ناآشنا',
      competency: 'Describe a situation you have never practised.',
      competencyUi: 'موقعیتی را که تمرین نکرده‌ام توصیف می‌کنم',
      cycles: [
        {
          title: 'Describe what you see',
          titleUi: 'توصیف آنچه می‌بینم',
          focus: 'People, place, problem — three sentences.',
          focusUi: 'افراد، مکان، مشکل — سه جمله',
        },
        {
          title: 'Explain a problem',
          titleUi: 'توضیح یک مشکل',
          focus: 'State the problem and what you need.',
          focusUi: 'مشکل و آنچه لازم دارم را می‌گویم',
        },
      ],
    },
    {
      title: 'Combining what you know',
      titleUi: 'ترکیب آموخته‌ها',
      competency: 'Reuse old language in a new combination.',
      competencyUi: 'زبان آموخته‌شده را در ترکیبی تازه به کار می‌برم',
      cycles: [
        {
          title: 'Two situations, one answer',
          titleUi: 'دو موقعیت، یک پاسخ',
          focus: 'Merge two practised patterns into one reply.',
          focusUi: 'دو الگوی تمرین‌شده را در یک پاسخ ترکیب می‌کنم',
        },
        {
          title: 'Unscripted response',
          titleUi: 'پاسخ بدون متن آماده',
          focus: 'Respond to a prompt you have not seen.',
          focusUi: 'به محرکی که ندیده‌ام پاسخ می‌دهم',
        },
      ],
    },
    {
      title: 'Handling breakdown',
      titleUi: 'مدیریت ناکامی',
      competency: 'Keep going when you do not have the words.',
      competencyUi: 'وقتی واژه‌اش را ندارم، مسیر را ادامه می‌دهم',
      cycles: [
        {
          title: 'Paraphrase instead of stop',
          titleUi: 'بازگویی به‌جای توقف',
          focus: 'Describe the word you are missing.',
          focusUi: 'واژه‌ای را که ندارم توصیف می‌کنم',
        },
      ],
    },
  ],
];

/**
 * قالب گام‌های ایستگاه پایانی (مخصوص هدف کاربر) — ایستگاه پنجم.
 */
const GOAL_STEP_TEMPLATES: Record<string, readonly StepTemplate[]> = {
  TRAVEL: [
    {
      title: 'Airport and border',
      titleUi: 'فرودگاه و مرز',
      competency: 'Check in, answer border questions and find your gate.',
      competencyUi: 'چک‌این می‌کنم، به سؤال مرز جواب می‌دهم و گیت را پیدا می‌کنم',
      cycles: [
        { title: 'Check-in', titleUi: 'چک‌این', focus: 'Documents, luggage, seat.', focusUi: 'مدارک، بار، صندلی' },
        { title: 'Border questions', titleUi: 'سؤال‌های مرز', focus: 'Purpose, duration, address.', focusUi: 'هدف، مدت، آدرس' },
      ],
    },
    {
      title: 'Hotel and restaurant',
      titleUi: 'هتل و رستوران',
      competency: 'Check in, ask for what is missing and resolve a complaint.',
      competencyUi: 'اتاق می‌گیرم، چیز کم را می‌خواهم و یک شکایت را حل می‌کنم',
      cycles: [
        { title: 'Hotel check-in', titleUi: 'پذیرش هتل', focus: 'Reservation, room, key.', focusUi: 'رزرو، اتاق، کلید' },
        { title: 'Complaint', titleUi: 'شکایت', focus: 'State the problem, ask for a fix.', focusUi: 'مشکل را می‌گویم و راه‌حل می‌خواهم' },
      ],
    },
    {
      title: 'Moving around alone',
      titleUi: 'جابه‌جایی تنها',
      competency: 'Buy a ticket, change a plan and ask for the way.',
      competencyUi: 'بلیت می‌خرم، برنامه را عوض می‌کنم و مسیر می‌پرسم',
      cycles: [
        { title: 'Transport tickets', titleUi: 'بلیت سفر', focus: 'Times, platforms, one-way.', focusUi: 'زمان، سکو، یک‌طرفه' },
      ],
    },
  ],
  BUSINESS: [
    {
      title: 'Introducing your work',
      titleUi: 'معرفی کار',
      competency: 'Explain your role, team and product in ninety seconds.',
      competencyUi: 'نقش، تیم و محصولم را در نود ثانیه توضیح می‌دهم',
      cycles: [
        { title: 'Role and company', titleUi: 'نقش و شرکت', focus: 'What you do, who you serve.', focusUi: 'چه می‌کنم، به چه کسی خدمت می‌دهم' },
        { title: 'Product pitch', titleUi: 'ارائهٔ محصول', focus: 'Problem, solution, value.', focusUi: 'مشکل، راه‌حل، ارزش' },
      ],
    },
    {
      title: 'Meetings and interviews',
      titleUi: 'جلسه و مصاحبه',
      competency: 'Answer an interview question and take a turn in a meeting.',
      competencyUi: 'به سؤال مصاحبه جواب می‌دهم و در جلسه نوبت می‌گیرم',
      cycles: [
        { title: 'Interview answers', titleUi: 'پاسخ مصاحبه', focus: 'Experience, strength, example.', focusUi: 'تجربه، نقطهٔ قوت، مثال' },
        { title: 'Taking the floor', titleUi: 'گرفتن نوبت', focus: 'Interrupt politely, summarise, propose.', focusUi: 'میان‌آمدن مؤدبانه، جمع‌بندی، پیشنهاد' },
      ],
    },
    {
      title: 'Simple negotiation',
      titleUi: 'مذاکرهٔ ساده',
      competency: 'State a price, hold a position and close a small deal.',
      competencyUi: 'قیمت می‌گویم، روی موضع می‌مانم و یک توافق کوچک می‌بندم',
      cycles: [
        { title: 'Price and terms', titleUi: 'قیمت و شرایط', focus: 'Numbers, conditions, deadlines.', focusUi: 'عدد، شرط، مهلت' },
      ],
    },
  ],
  EXAM: [
    {
      title: 'Reading under time',
      titleUi: 'خواندن زمان‌دار',
      competency: 'Answer reading questions accurately within the time limit.',
      competencyUi: 'سؤال‌های خواندن را در زمان مقرر و درست جواب می‌دهم',
      cycles: [
        { title: 'Skim and scan', titleUi: 'تندخوانی و جست‌وجو', focus: 'Find the answer without reading every word.', focusUi: 'بدون خواندن هر واژه، جواب را پیدا می‌کنم' },
        { title: 'Question types', titleUi: 'انواع سؤال', focus: 'Main idea, detail, inference.', focusUi: 'ایدهٔ اصلی، جزئیات، استنتاج' },
      ],
    },
    {
      title: 'Listening under time',
      titleUi: 'شنیدن زمان‌دار',
      competency: 'Catch key information played only once.',
      competencyUi: 'اطلاعات کلیدی را که فقط یک بار پخش می‌شود می‌گیرم',
      cycles: [
        { title: 'One play only', titleUi: 'یک پخش', focus: 'Predict, listen, note, answer.', focusUi: 'پیش‌بینی، شنیدن، یادداشت، پاسخ' },
        { title: 'Distractor traps', titleUi: 'تله‌های گمراه‌کننده', focus: 'Hear the correction, not the first number.', focusUi: 'اصلاح را می‌شنوم، نه اولین عدد را' },
      ],
    },
    {
      title: 'Timed full section',
      titleUi: 'بخش کامل زمان‌دار',
      competency: 'Complete a full timed section without running out of time.',
      competencyUi: 'یک بخش کامل زمان‌دار را بدون کم آوردن وقت تمام می‌کنم',
      cycles: [
        { title: 'Pacing', titleUi: 'مدیریت زمان', focus: 'Per-question budget and skip rules.', focusUi: 'بودجهٔ هر سؤال و قاعدهٔ رد کردن' },
      ],
    },
  ],
  DAILY: [
    {
      title: 'Talking about your day',
      titleUi: 'گفتن از روز',
      competency: 'Describe your day and yesterday in short natural turns.',
      competencyUi: 'روز امروز و دیروزم را در نوبت‌های کوتاه طبیعی می‌گویم',
      cycles: [
        { title: 'Today', titleUi: 'امروز', focus: 'Present simple and present continuous.', focusUi: 'حال ساده و حال استمراری' },
        { title: 'Yesterday', titleUi: 'دیروز', focus: 'Past simple with time markers.', focusUi: 'گذشتهٔ ساده با قید زمان' },
      ],
    },
    {
      title: 'Plans and opinions',
      titleUi: 'برنامه و نظر',
      competency: 'Talk about a plan and give a short opinion.',
      competencyUi: 'از یک برنامه می‌گویم و نظر کوتاهم را می‌دهم',
      cycles: [
        { title: 'Future plans', titleUi: 'برنامهٔ آینده', focus: 'Going to and will in contrast.', focusUi: 'تقابل going to و will' },
        { title: 'Opinion frames', titleUi: 'چارچوب نظر', focus: 'I think, for me, the thing is.', focusUi: 'به نظرم، برای من، مسئله این است' },
      ],
    },
    {
      title: 'Everyday problems',
      titleUi: 'مشکل‌های روزمره',
      competency: 'Explain a small problem and ask for a solution.',
      competencyUi: 'یک مشکل کوچک را توضیح می‌دهم و راه‌حل می‌خواهم',
      cycles: [
        { title: 'Requesting help', titleUi: 'درخواست کمک', focus: 'Polite requests and follow-ups.', focusUi: 'درخواست مؤدبانه و پیگیری' },
      ],
    },
  ],
  MIGRATION: [
    {
      title: 'Documents and appointments',
      titleUi: 'مدارک و قرار',
      competency: 'Book an appointment and present the right document.',
      competencyUi: 'قرار می‌گیرم و مدرک درست را ارائه می‌دهم',
      cycles: [
        { title: 'Booking', titleUi: 'گرفتن قرار', focus: 'Dates, offices, requirements.', focusUi: 'تاریخ، اداره، مدارک لازم' },
        { title: 'At the counter', titleUi: 'پشت باجه', focus: 'State your case, answer checks.', focusUi: 'موضوع را می‌گویم، به بررسی‌ها جواب می‌دهم' },
      ],
    },
    {
      title: 'Official conversations',
      titleUi: 'گفت‌وگوی رسمی',
      competency: 'Speak formally with an office or a landlord.',
      competencyUi: 'با اداره یا صاحب‌خانه رسمی صحبت می‌کنم',
      cycles: [
        { title: 'Formal register', titleUi: 'لحن رسمی', focus: 'Titles, polite forms, no slang.', focusUi: 'عنوان، شکل مؤدبانه، بدون عامیانه' },
        { title: 'Contracts and rules', titleUi: 'قرارداد و قاعده', focus: 'Ask what a clause means.', focusUi: 'می‌پرسم یک بند چه معنایی دارد' },
      ],
    },
    {
      title: 'Neighbours and services',
      titleUi: 'همسایه و خدمات',
      competency: 'Handle a utility, a repair or a neighbour issue.',
      competencyUi: 'یک خدمات، تعمیر یا مسئلهٔ همسایه را حل می‌کنم',
      cycles: [
        { title: 'Calling a service', titleUi: 'تماس با خدمات', focus: 'Describe the fault, agree a time.', focusUi: 'خرابی را می‌گویم، زمان هماهنگ می‌کنم' },
      ],
    },
  ],
  ACADEMIC: [
    {
      title: 'Following a lecture',
      titleUi: 'دنبال کردن درس',
      competency: 'Follow a lecture outline and note the key claim.',
      competencyUi: 'سرفصل درس را دنبال می‌کنم و ادعای اصلی را یادداشت می‌کنم',
      cycles: [
        { title: 'Signposting', titleUi: 'نشانه‌های ساختار', focus: 'First, however, therefore.', focusUi: 'اول، اما، بنابراین' },
        { title: 'Note-taking', titleUi: 'یادداشت‌برداری', focus: 'Claim, evidence, example.', focusUi: 'ادعا، شاهد، مثال' },
      ],
    },
    {
      title: 'Reading academic text',
      titleUi: 'خواندن متن دانشگاهی',
      competency: 'Extract the argument from a dense paragraph.',
      competencyUi: 'استدلال را از یک پاراگراف متراکم بیرون می‌کشم',
      cycles: [
        { title: 'Argument mapping', titleUi: 'نقشهٔ استدلال', focus: 'Thesis, support, counterpoint.', focusUi: 'مدعا، پشتوانه، نقد' },
        { title: 'Hedging language', titleUi: 'زبان احتیاط', focus: 'May, suggests, tends to.', focusUi: 'ممکن است، نشان می‌دهد، گرایش دارد' },
      ],
    },
    {
      title: 'Speaking in class',
      titleUi: 'سخن در کلاس',
      competency: 'Ask a question and defend a position briefly.',
      competencyUi: 'سؤال می‌پرسم و کوتاه از موضعم دفاع می‌کنم',
      cycles: [
        { title: 'Asking and answering', titleUi: 'پرسش و پاسخ', focus: 'Clarify, challenge, concede.', focusUi: 'روشن کردن، نقد، پذیرش' },
      ],
    },
  ],
};

/** قالب پیش‌فرض ایستگاه پایانی اگر هدف ناشناخته بود */
const DEFAULT_GOAL_STEPS: readonly StepTemplate[] = GOAL_STEP_TEMPLATES.DAILY!;

/**
 * گام‌های یک ایستگاه از روی **جایگاه** آن در نقشه.
 *
 * @param stationIndex ایندکس صفر-مبنا؛ ۰..۳ ایستگاه‌های مشترک، ۴ ایستگاه هدف
 * @param goal هدف کاربر (کلید `GOAL_STAGES`)
 */
export function stepsForStation(
  stationIndex: number,
  goal: string | null
): readonly StepTemplate[] {
  if (stationIndex >= 0 && stationIndex < STATION_STEP_TEMPLATES.length) {
    return STATION_STEP_TEMPLATES[stationIndex]!;
  }
  return GOAL_STEP_TEMPLATES[(goal ?? 'DAILY').toUpperCase()] ?? DEFAULT_GOAL_STEPS;
}

/**
 * معیار خروج یک گام.
 *
 * ⚠️ قاعدهٔ پوشش (C4): گام آخر یک ایستگاه باید **دقیقاً** به معیار ایستگاه
 * برسد، و گام‌های قبلی کمی پایین‌تر بایستند. اگر همه یک عدد بگیرند،
 * «پوشش» بی‌معنا می‌شود و کاربر با اولین گام از ایستگاه بیرون می‌زند.
 */
export function stepCriteria(
  station: StationCriteriaInput,
  stepIndex: number,
  stepCount: number
): StepCriteria {
  const total = Math.max(1, stepCount);
  const index = Math.min(Math.max(0, stepIndex), total - 1);

  // دقت: از (ایستگاه − ۵) تا خودِ ایستگاه، خطی
  const accuracyFloor = Math.max(50, station.minAccuracy - 5);
  const accuracySpan = Math.max(0, station.minAccuracy - accuracyFloor);
  const minAccuracy =
    total === 1
      ? station.minAccuracy
      : Math.round(accuracyFloor + (accuracySpan * index) / (total - 1));

  // واژهٔ تثبیت‌شده: سهم متناسب با پیشرفت در ایستگاه (حداقل ۳)
  const minMasteredTerms = Math.max(
    3,
    Math.round((station.minMasteredTerms * (index + 1)) / total)
  );

  // واژهٔ ضعیف: یک واحد سخاوتمندانه‌تر از ایستگاه، هرگز کمتر از ۱
  const maxWeakTerms = Math.max(1, station.maxWeakTerms + 1);

  return { minAccuracy, minMasteredTerms, maxWeakTerms };
}

/** تعداد درس برآوردی یک گام = چرخه‌هایش × ۷ */
export function stepEstLessons(step: StepTemplate): { min: number; max: number } {
  const cycles = Math.min(
    MAX_CYCLES_PER_STEP,
    Math.max(MIN_CYCLES_PER_STEP, step.cycles.length)
  );
  const lessons = cycles * LESSONS_PER_CYCLE;
  return { min: lessons, max: lessons };
}

/** آیا اندازهٔ قالب در سقف قرارداد است؟ (C4) */
export function isStepCountValid(count: number): boolean {
  return count >= MIN_STEPS_PER_STATION && count <= MAX_STEPS_PER_STATION;
}

export function isCycleCountValid(count: number): boolean {
  return count >= MIN_CYCLES_PER_STEP && count <= MAX_CYCLES_PER_STEP;
}

// ─────────────────────────────────────────────────────────────────────
// نقطهٔ پایان (endpoint) و برآورد
// ─────────────────────────────────────────────────────────────────────

/** دامنهٔ موضوعی هر ایستگاه — برای `item_set` نقطهٔ پایان */
const STATION_DOMAINS: readonly string[][] = [
  ['greetings', 'introductions', 'sounds', 'numbers'],
  ['food', 'shopping', 'directions', 'help'],
  ['opinions', 'repair', 'small-talk', 'preferences'],
  ['unfamiliar-situations', 'paraphrase'],
];

const GOAL_DOMAINS: Record<string, string[]> = {
  TRAVEL: ['airport', 'hotel', 'transport', 'sightseeing'],
  BUSINESS: ['meetings', 'negotiation', 'interviews', 'email'],
  EXAM: ['reading', 'listening', 'timed-tasks'],
  DAILY: ['routine', 'plans', 'problems', 'neighbours'],
  MIGRATION: ['documents', 'appointments', 'housing', 'services'],
  ACADEMIC: ['lectures', 'reading', 'seminar', 'writing'],
};

export interface EndpointInput {
  goal: string | null;
  stations: readonly { id: string; objective: string; title: string }[];
  /** تعداد کل چرخه‌های برنامه — برای برآورد */
  totalCycles: number;
  dailyMinutes: number;
}

export interface RoadmapEndpoint {
  /** توانایی‌های نهایی که کاربر در پایان مسیر دارد */
  canDo: string[];
  /** دامنهٔ واژگانی/موضوعی مسیر */
  itemSet: string[];
  /** باتری تکلیف انتقال — برای سنجش پایانی هر ایستگاه */
  taskBattery: TransferTask[];
}

/**
 * نقطهٔ پایان نقشه — «به کجا می‌روم».
 *
 * ⚠️ این تابع خالص است و هیچ AI ندارد: مقصد باید **قبل** از شروع قابل
 * خواندن باشد، وگرنه کاربر نمی‌داند برای چه تلاش می‌کند.
 */
export function buildEndpoint(input: EndpointInput): RoadmapEndpoint {
  const goal = (input.goal ?? 'DAILY').toUpperCase();
  const canDo = input.stations
    .map((s) => s.objective.trim())
    .filter((s) => s.length > 0);

  const itemSet = [
    ...new Set([
      ...STATION_DOMAINS.slice(0, input.stations.length).flat(),
      ...(GOAL_DOMAINS[goal] ?? GOAL_DOMAINS.DAILY!),
    ]),
  ];

  const taskBattery: TransferTask[] = input.stations.map((station, index) => ({
    type: 'scenario',
    rubricId: `${station.id || `station-${index + 1}`}-transfer`,
    passScore: 0.7,
  }));

  return { canDo, itemSet, taskBattery };
}

export interface RoadmapEstimate {
  cyclesMin: number;
  cyclesMax: number;
  assumptions: string[];
}

/**
 * برآورد مسیر — همیشه **بازه**، هرگز یک عدد قطعی.
 * سقف = سقف کف × ۱٫۵ (همان ضریب remediation در `DEFAULT_CYCLE_RULES`).
 */
export function buildEstimate(input: {
  totalCycles: number;
  dailyMinutes: number;
  level: string | null;
  /** فرض‌های اضافه (گروه سنی، قالب مسیر، ...) */
  extras?: (string | null | undefined)[];
}): RoadmapEstimate {
  const min = Math.max(1, Math.round(input.totalCycles));
  const max = Math.max(min, Math.ceil(min * 1.5));
  return {
    cyclesMin: min,
    cyclesMax: max,
    assumptions: [
      'map:template',
      'cycle:7-days',
      `dailyMinutes:${Math.max(1, Math.round(input.dailyMinutes))}`,
      `entryLevel:${(input.level ?? 'ZERO').toUpperCase()}`,
      'remediation:time-not-goal',
      ...(input.extras ?? []).filter((x): x is string => typeof x === 'string' && x.length > 0),
    ],
  };
}
