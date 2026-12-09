import {
  transitionItemContent,
  validateItemContent,
  type ItemContentDraft,
  type ItemContentStatus,
} from '@llwa/shared/curriculum';
import type { RequestContext } from '../types';
import { jsonError, jsonSuccess, readJson } from '../lib/response';
import { ContentRepository } from '../services/repository';
import { SupabaseClient } from '../services/supabase';

/**
 * Content library (فاز ۱) — فقط ادمین.
 * هیچ محتوایی توسط این روتها ساخته نمیشود؛ یا از lexicon وارد میشود یا توسط
 * لایهٔ تولید AI در صف `draft` میماند تا بازبینی انسانی شود.
 */

function repo(env: RequestContext['env']): ContentRepository {
  return new ContentRepository(new SupabaseClient(env), env);
}

const STATUSES: ItemContentStatus[] = [
  'draft',
  'validating',
  'approved',
  'published',
  'deprecated',
  'blocked',
];

export async function handleContentImport(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const body = await readJson<{ limit?: number }>(request);
  const limit = Math.min(1000, Math.max(1, Number(body?.limit) || 100));
  const r = repo(env);
  const imported = await r.importContentLibrary(limit);
  return jsonSuccess({ imported }, requestId, env);
}

export async function handleContentItems(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const url = new URL(request.url);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100));
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  const r = repo(env);
  const items = await r.listContentItems(limit, offset);
  const published = await r.listContentVariants(1000, 'published');
  return jsonSuccess({ items, publishedVariants: published.length }, requestId, env);
}

export async function handleContentVariants(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const url = new URL(request.url);
  const rawStatus = url.searchParams.get('status');
  const status = STATUSES.find((s) => s === rawStatus);
  const r = repo(env);
  const variants = await r.listContentVariants(200, status);
  return jsonSuccess({ variants }, requestId, env);
}

/**
 * تصمیم بازبینی → وضعیت بعدی. خالص و قابل تست است تا بتوان قفل کرد که
 * هیچ مسیری نسخهٔ `published` را دوباره به حالت قبل برنمیگرداند.
 *
 * `null` یعنی تصمیم برای این وضعیت معتبر نیست.
 */
export function nextContentStatus(
  from: ItemContentStatus,
  decision: 'approved' | 'blocked'
): ItemContentStatus | null {
  if (decision === 'blocked') return from === 'blocked' || from === 'deprecated' ? null : 'blocked';
  if (from === 'draft') return 'validating';
  if (from === 'validating') return 'approved';
  if (from === 'approved') return 'published';
  return null;
}

export async function handleContentReview(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId, userId } = context;
  if (!userId) {
    return jsonError('UNAUTHORIZED', 'No identity', requestId, env, 401);
  }

  const body = await readJson<{
    variantId?: string;
    decision?: 'approved' | 'blocked';
    note?: string;
  }>(request);

  if (!body?.variantId || (body.decision !== 'approved' && body.decision !== 'blocked')) {
    return jsonError(
      'VALIDATION_ERROR',
      'variantId and decision are required',
      requestId,
      env,
      400
    );
  }

  const r = repo(env);
  const variant = await r.getContentVariant(body.variantId);
  if (!variant) {
    return jsonError('NOT_FOUND', 'Variant not found', requestId, env, 404);
  }

  const from = String(variant.status) as ItemContentStatus;
  const to = nextContentStatus(from, body.decision);

  if (!to) {
    return jsonError(
      'VALIDATION_ERROR',
      `cannot ${body.decision} a ${from} variant`,
      requestId,
      env,
      400
    );
  }

  // دروازهٔ قطعی قبل از تأیید نهایی — مدل هرگز تعیینکنندهٔ صحت محتوا نیست.
  if (from === 'validating' && to === 'approved') {
    const issues = validateItemContent(variant.payload as ItemContentDraft);
    if (issues.length > 0) {
      return jsonError(
        'CONTENT_INVALID',
        issues.map((i) => i.detail).join('; '),
        requestId,
        env,
        400
      );
    }
  }

  try {
    transitionItemContent(from, to);
  } catch {
    return jsonError('VALIDATION_ERROR', `invalid transition ${from} -> ${to}`, requestId, env, 400);
  }

  await r.setContentVariantStatus(body.variantId, to, userId);

  // پیشبرد `draft → validating` یک اقدام فنی است، نه تصمیم بازبینی؛
  // فقط زمانی که نسخه واقعاً تأیید/مسدود شد، در تاریخچه ثبت میشود.
  if (to === 'approved' || to === 'published' || to === 'blocked') {
    await r.insertContentReview({
      variantId: body.variantId,
      reviewerId: userId,
      decision: to === 'blocked' ? 'blocked' : 'approved',
      note: body.note,
    });
  }

  return jsonSuccess({ ok: true, from, to }, requestId, env);
}
