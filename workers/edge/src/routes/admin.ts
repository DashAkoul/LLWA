import { adminGiftSchema, planUpsertSchema, PLAN_DURATION_DAYS } from '@llwa/shared';
import type { RequestContext } from '../types';
import { jsonError, jsonSuccess, readJson } from '../lib/response';
import { ContentRepository } from '../services/repository';
import { SupabaseClient } from '../services/supabase';

/**
 * Admin console backing endpoints.
 *
 * Scope for phase 1 (per locked decisions):
 *   - manual subscription gifting (all 5 plans)
 *   - revoke / look up users
 *   - dashboard stats
 *
 * NOT in scope yet: receipt review (ZarinPal / OCR) — deferred to phase 2.
 */


function repo(env: RequestContext['env']): ContentRepository {
  return new ContentRepository(new SupabaseClient(env), env);
}

// ═════════════════════════════════════════════════════════════════════
// GET /gate?action=admin-users
// ═════════════════════════════════════════════════════════════════════

export async function handleAdminUsers(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const url = new URL(request.url);

  const limit = clampInt(url.searchParams.get('limit'), 1, 100, 25);
  const offset = clampInt(url.searchParams.get('offset'), 0, 100_000, 0);
  const search = url.searchParams.get('q') ?? undefined;
  // فیلتر مسیر ورود: GOOGLE | EMAIL | TELEGRAM (خالی = همه)
  const providerRaw = (url.searchParams.get('provider') ?? '').trim().toUpperCase();
  const provider = ['GOOGLE', 'EMAIL', 'TELEGRAM'].includes(providerRaw)
    ? providerRaw
    : undefined;

  const r = repo(env);
  const users = await r.listUsersForAdmin(limit, offset, search, provider);

  return jsonSuccess({ users, limit, offset, provider: provider ?? null }, requestId, env);
}

// ═════════════════════════════════════════════════════════════════════
// GET /gate?action=admin-user-detail&userId=...
// ═════════════════════════════════════════════════════════════════════

export async function handleAdminUserDetail(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const url = new URL(request.url);
  const userId = url.searchParams.get('userId');

  if (!userId) {
    return jsonError('VALIDATION_ERROR', 'userId is required', requestId, env, 400);
  }

  const r = repo(env);
  const user = await r.findUserById(userId);
  if (!user) {
    return jsonError('NOT_FOUND', 'User not found', requestId, env, 404);
  }

  const [subscription, latest, cycle, lexical, stats] = await Promise.all([
    r.getActiveSubscription(user.id),
    r.getLatestSubscription(user.id),
    r.getActiveCycle(user.id),
    r.getLexicalItems(user.id, user.target_language),
    r.getTelemetryForCycle('00000000-0000-0000-0000-000000000000'),
  ]);

  return jsonSuccess(
    {
      user: {
        id: user.id,
        email: user.email ?? null,
        authProvider: user.auth_provider ?? 'GOOGLE',
        /** رمز عبور دارد؟ (هش هیچ‌وقت برگردانده نمی‌شود) */
        hasPassword: Boolean(user.password_hash),
        firstName: user.first_name,
        lastName: user.last_name,
        username: user.username,
        uiLanguage: user.ui_language,
        targetLanguage: user.target_language,
        skillLevel: user.skill_level,
        learningGoal: user.learning_goal,
        onboardingDone: user.onboarding_done,
        streakCount: user.streak_count,
        longestStreak: user.longest_streak,
        starsBalance: user.stars_balance,
        isBlocked: user.is_blocked,
        createdAt: user.created_at,
      },
      subscription: subscription
        ? {
            id: subscription.id,
            planType: subscription.plan_type,
            status: subscription.status,
            source: subscription.source,
            startsAt: subscription.starts_at,
            expiresAt: subscription.expires_at,
          }
        : null,
      lastSubscription: latest
        ? { planType: latest.plan_type, status: latest.status, expiresAt: latest.expires_at }
        : null,
      cycle: cycle
        ? { id: cycle.id, cycleNumber: cycle.cycle_number, status: cycle.status, title: cycle.title }
        : null,
      lexical: {
        total: lexical.length,
        mastered: lexical.filter((l) => l.mastered).length,
        boxes: [1, 2, 3, 4, 5].map((b) => lexical.filter((l) => l.box === b).length),
      },
      telemetryCount: stats.length,
    },
    requestId,
    env
  );
}
export async function handleAdminGift(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId, userId: adminUserId } = context;

  const body = await readJson(request);
  const parsed = adminGiftSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid gift payload',
      requestId,
      env,
      400
    );
  }

  const { userId, planType, note, extend } = parsed.data;
  const r = repo(env);
  const target = await r.findUserById(userId);
  if (!target) {
    return jsonError('NOT_FOUND', `No user with id ${userId}`, requestId, env, 404);
  }

  const existing = await r.getActiveSubscription(target.id);
  const subscription = await r.createSubscription({
    userId: target.id,
    planType,
    source: 'ADMIN_GIFT',
    grantedBy: adminUserId ?? null,
    grantNote: note ?? null,
    extend,
  });

  if (adminUserId) {
    await r.logAdminGrant({
      adminUserId,
      targetUserId: target.id,
      subscriptionId: subscription.id,
      action: extend && existing ? 'EXTEND' : 'GIFT',
      planType,
      daysDelta: PLAN_DURATION_DAYS[planType],
      note,
    });
  }

  return jsonSuccess(
    {
      granted: true,
      target: {
        id: target.id,
        email: target.email ?? null,
        name: [target.first_name, target.last_name].filter(Boolean).join(' ') || '—',
      },
      subscription: {
        id: subscription.id,
        planType: subscription.plan_type,
        startsAt: subscription.starts_at,
        expiresAt: subscription.expires_at,
        source: subscription.source,
      },
      replacedActive: Boolean(existing) && !extend,
    },
    requestId,
    env
  );
}
export async function handleAdminRevoke(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId, userId: adminUserId } = context;

  const body = await readJson<{ userId?: string }>(request);
  const targetUserId = body?.userId;
  if (!targetUserId) {
    return jsonError('VALIDATION_ERROR', 'userId is required', requestId, env, 400);
  }

  const r = repo(env);
  const target = await r.findUserById(targetUserId);
  if (!target) {
    return jsonError('NOT_FOUND', 'User not found', requestId, env, 404);
  }

  const active = await r.getActiveSubscription(target.id);
  if (!active) {
    return jsonError('NOT_FOUND', 'No active subscription to revoke', requestId, env, 409);
  }

  await r.expireSubscription(active.id);

  if (adminUserId) {
    await r.logAdminGrant({
      adminUserId,
      targetUserId: target.id,
      subscriptionId: active.id,
      action: 'REVOKE',
      planType: active.plan_type,
      note: 'Revoked by admin console',
    });
  }

  return jsonSuccess({ revoked: true, subscriptionId: active.id }, requestId, env);
}
export async function handleAdminStats(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const r = repo(env);

  const stats = await r.adminStats();
  const plans = await r.getPlans();

  return jsonSuccess({ stats, plans }, requestId, env);
}

// ─────────────────────────────────────────────────────────────────────
// helpers
// ─────────────────────────────────────────────────────────────────────

function clampInt(
  raw: string | null,
  min: number,
  max: number,
  fallback: number
): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}


// ═════════════════════════════════════════════════════════════════════
// Admin — پشتیبانی (تیکت‌ها)
// ═════════════════════════════════════════════════════════════════════

export async function handleAdminSupportList(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const url = new URL(request.url);
  const category = url.searchParams.get('category') ?? undefined;
  const status = url.searchParams.get('status') ?? undefined;

  const r = repo(env);
  const tickets = await r.listAllSupportTickets({ category, status });
  return jsonSuccess({ tickets }, requestId, env);
}

export async function handleAdminSupportThread(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const ticketId = new URL(request.url).searchParams.get('ticketId');
  if (!ticketId) {
    return jsonError('VALIDATION_ERROR', 'ticketId is required', requestId, env, 400);
  }

  const r = repo(env);
  const thread = await r.getSupportThreadAdmin(ticketId);
  if (!thread) return jsonError('NOT_FOUND', 'Ticket not found', requestId, env, 404);

  return jsonSuccess(thread, requestId, env);
}

export async function handleAdminSupportReply(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const body = await readJson<{ ticketId?: string; body?: string }>(request);
  const ticketId = body?.ticketId;
  const message = (body?.body ?? '').trim().slice(0, 2000);

  if (!ticketId || message.length < 1) {
    return jsonError('VALIDATION_ERROR', 'ticketId and body are required', requestId, env, 400);
  }

  const r = repo(env);
  await r.addSupportMessage({
    ticketId,
    userId: '',
    author: 'ADMIN',
    body: message,
  });

  return jsonSuccess({ ok: true }, requestId, env);
}

// ═════════════════════════════════════════════════════════════════════
// Admin — مدیریت نقش‌ها (RBAC)
// ═════════════════════════════════════════════════════════════════════

const ROLES = ['SUPER_ADMIN', 'SUPPORT', 'MARKETING', 'FINANCE'] as const;


/**
 * لیست ادمین‌ها (فقط SUPER_ADMIN).
 *
 * ⚠️ ادمین‌های env ممکن است `admin_role = null` در DB داشته باشند، پس در
 * پرس‌وجوی «admin_role not null» نمی‌آمدند و لیست خالی/ناقص بود. اینجا آن‌ها
 * را با نقش SUPER_ADMIN ادغام می‌کنیم و `is_env: true` می‌گذاریم تا UI
 * اجازهٔ حذف/تغییرشان را ندهد.
 */
export async function handleAdminListAdmins(
  _request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const r = repo(env);

  const dbAdmins = await r.listAdmins();
  const envEmails = (env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const envRows = await r.findUsersByEmails(envEmails);
  const present = new Set(
    [...dbAdmins, ...envRows].map((a) => String((a as { email?: unknown }).email ?? '').toLowerCase())
  );
  const missing = envEmails.filter((email) => !present.has(email));
  const extraRows = await r.findUsersByEmails(missing);

  const envAdmins = [...envRows, ...extraRows].map((row) => ({
    ...row,
    admin_role: 'SUPER_ADMIN',
    is_env: true,
  }));

  const envSet = new Set(envEmails);
  const admins = dbAdmins.map((a) => ({
    ...a,
    is_env: envSet.has(String((a as { email?: unknown }).email ?? '').toLowerCase()),
  }));

  return jsonSuccess({ admins: [...envAdmins, ...admins], roles: ROLES }, requestId, env);
}
export async function handleAdminSetRole(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId, adminRole } = context;
  if (adminRole !== 'SUPER_ADMIN') {
    return jsonError('UNAUTHORIZED', 'Only the main admin can change roles', requestId, env, 403);
  }

  const body = await readJson<{ userId?: string; role?: string | null; title?: string | null }>(
    request
  );
  const userId = body?.userId;
  const role = body?.role ?? null;
  const title =
    body?.title === undefined ? undefined : (body.title ?? '').trim().slice(0, 60) || null;

  if (!userId || (role !== null && !ROLES.includes(role as never))) {
    return jsonError('VALIDATION_ERROR', 'userId and a valid role are required', requestId, env, 400);
  }

  const r = repo(env);
  const ok = await r.setAdminRoleById(userId, role, title);
  if (!ok) {
    return jsonError('NOT_FOUND', 'User not found', requestId, env, 404);
  }

  return jsonSuccess({ ok: true, userId, role, title }, requestId, env);
}
export async function handleAdminMessageSend(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId, userId: senderUserId } = context;
  const body = await readJson<{
    userId?: string;
    broadcast?: boolean;
    title?: string;
    body?: string;
    kind?: string;
  }>(request);

  const text = (body?.body ?? '').trim().slice(0, 3000);
  const title = (body?.title ?? '').trim().slice(0, 150) || null;
  const kind = ['INFO', 'PROMO', 'UPDATE', 'WARNING'].includes(body?.kind ?? '')
    ? body!.kind!
    : 'INFO';

  if (text.length < 2) {
    return jsonError('VALIDATION_ERROR', 'body is required', requestId, env, 400);
  }

  const r = repo(env);

  let senderName: string | null = null;
  if (senderUserId) {
    const me = await r.findUserById(senderUserId);
    const base =
      [me?.first_name, me?.last_name].filter(Boolean).join(' ') ||
      me?.email ||
      me?.username ||
      senderUserId;
    const senderTitle = (me as { admin_title?: string | null } | null)?.admin_title;
    senderName = senderTitle ? `${base} (${senderTitle})` : base;
  }

  if (body?.broadcast) {
    const users = await r.listAllUserIds();
    let sent = 0;
    for (const u of users) {
      try {
        await r.createAdminMessage({
          userId: u.id,
          title,
          body: text,
          kind,
          senderName,
        });
        sent++;
      } catch {
        /* ادامه بده */
      }
    }
    return jsonSuccess({ ok: true, broadcast: true, sent }, requestId, env);
  }

  const targetUserId = body?.userId;
  if (!targetUserId) {
    return jsonError('VALIDATION_ERROR', 'userId or broadcast is required', requestId, env, 400);
  }

  const target = await r.findUserById(targetUserId);
  if (!target) {
    return jsonError('NOT_FOUND', 'User not found', requestId, env, 404);
  }

  await r.createAdminMessage({
    userId: target.id,
    title,
    body: text,
    kind,
    senderName,
  });

  return jsonSuccess({ ok: true, sent: 1 }, requestId, env);
}
export async function handleAdminMessagesList(
  _request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const r = repo(env);
  const messages = await r.listAllAdminMessages(150);
  return jsonSuccess({ messages }, requestId, env);
}


// ═════════════════════════════════════════════════════════════════════
// Admin — CRUD اشتراک‌ها (SUPER_ADMIN / FINANCE)
// ═════════════════════════════════════════════════════════════════════

/** لیست همهٔ پلن‌ها (شامل غیرفعال) برای پنل مدیر */
export async function handleAdminPlans(
  _request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const r = repo(env);
  const plans = await r.listAllPlans();
  return jsonSuccess({ plans }, requestId, env);
}

/** ساخت پلن جدید */
export async function handleAdminPlanCreate(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const body = await readJson(request);
  const parsed = planUpsertSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid plan payload',
      requestId,
      env,
      400
    );
  }

  const r = repo(env);
  try {
    const plan = await r.createPlan(parsed.data);
    return jsonSuccess({ plan }, requestId, env);
  } catch (err) {
    return jsonError(
      'VALIDATION_ERROR',
      err instanceof Error ? err.message : 'Could not create plan',
      requestId,
      env,
      409
    );
  }
}

/** ویرایش پلن (قیمت، تخفیف، عنوان، فعال/غیرفعال …) */
export async function handleAdminPlanUpdate(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const body = await readJson<Record<string, unknown>>(request);
  const parsed = planUpsertSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid plan payload',
      requestId,
      env,
      400
    );
  }

  const id =
    (typeof body?.id === 'string' ? body.id : undefined) ??
    new URL(request.url).searchParams.get('id') ??
    '';
  if (!id) {
    return jsonError('VALIDATION_ERROR', 'id is required', requestId, env, 400);
  }

  const r = repo(env);
  try {
    const plan = await r.updatePlan(id, parsed.data);
    return jsonSuccess({ plan }, requestId, env);
  } catch (err) {
    return jsonError(
      'NOT_FOUND',
      err instanceof Error ? err.message : 'Could not update plan',
      requestId,
      env,
      404
    );
  }
}

/** حذف پلن */
export async function handleAdminPlanDelete(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const body = await readJson<{ id?: string }>(request).catch(() => null);
  const id =
    body?.id ?? new URL(request.url).searchParams.get('id') ?? '';
  if (!id) {
    return jsonError('VALIDATION_ERROR', 'id is required', requestId, env, 400);
  }

  const r = repo(env);
  await r.deletePlan(id);
  return jsonSuccess({ deleted: true, id }, requestId, env);
}
