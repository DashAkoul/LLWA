/**
 * نقطهٔ ورود موتور برنامهٔ درسی.
 *
 * همه‌چیز قطعی و بدون I/O است: هیچ import‌ای از workers/، DB یا provider
 * اینجا وجود ندارد، پس می‌توان آن را در Worker، در موبایل و در تست‌ها
 * بدون هیچ mock اجرا کرد.
 */
export * from './types.js';
export * from './contract.js';
export * from './criteria.js';
export * from './coverage.js';
export * from './state-machines.js';
export * from './mastery.js';
export * from './budget.js';
export * from './sizing.js';
export * from './content.js';
export * from './adapters.js';
