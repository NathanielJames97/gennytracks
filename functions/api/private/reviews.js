import {
  isSameOriginWrite, json, randomToken, readJson, requirePilotAccess, sha256Hex,
} from '../../_lib/access.js';
import { makeNewsroomReviewSnapshot } from '../../_lib/private-newsroom-review.js';

const MAX_ACTIVE_REVIEWS = 5;
const ALLOWED_EXPIRY_DAYS = new Set([1, 7, 30]);
const safeId = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);

export async function onRequestGet({ request, env }) {
  const auth = await requirePilotAccess(request, env);
  if (auth.response) return auth.response;
  const scenarioId = new URL(request.url).searchParams.get('scenarioId') || '';
  if (!safeId(scenarioId)) return json({ error: 'private_scenario_not_found' }, 404);
  const now = Math.floor(Date.now() / 1000);
  try {
    const rows = await env.DB.prepare(`
      SELECT id, review_title AS title, includes_editorial_draft AS includesEditorialDraft,
        created_at AS createdAt, expires_at AS expiresAt, revoked_at AS revokedAt
      FROM private_newsroom_reviews
      WHERE scenario_id = ?1 AND owner_subject = ?2
      ORDER BY CASE WHEN revoked_at IS NULL AND expires_at > ?3 THEN 0 ELSE 1 END, created_at DESC
      LIMIT 20
    `).bind(scenarioId, auth.session.subject, now).all();
    return json({ reviews: (rows.results || []).map((row) => ({
      ...row,
      includesEditorialDraft: Boolean(row.includesEditorialDraft),
    })) });
  } catch {
    return json({ error: 'newsroom_review_unavailable' }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const auth = await requirePilotAccess(request, env);
  if (auth.response) return auth.response;
  const parsed = await readJson(request, 1024);
  if (parsed.error) return parsed.error;
  const scenarioId = typeof parsed.body.scenarioId === 'string' ? parsed.body.scenarioId : '';
  if (!safeId(scenarioId)) return json({ error: 'private_scenario_not_found' }, 404);
  const includeEditorialDraft = parsed.body.includeEditorialDraft === true;
  const expiryDays = Number(parsed.body.expiryDays ?? 7);
  if (!ALLOWED_EXPIRY_DAYS.has(expiryDays)) return json({ error: 'invalid_review_expiry' }, 400);

  try {
    const scenario = await env.DB.prepare(`
      SELECT name, state_json FROM private_scenarios WHERE id = ?1 AND subject = ?2 LIMIT 1
    `).bind(scenarioId, auth.session.subject).first();
    if (!scenario) return json({ error: 'private_scenario_not_found' }, 404);
    let savedState;
    try { savedState = JSON.parse(scenario.state_json); } catch { return json({ error: 'invalid_private_scenario' }, 409); }
    const snapshot = makeNewsroomReviewSnapshot(savedState, { includeEditorialDraft });
    if (!snapshot) return json({ error: 'newsroom_investigation_required' }, 400);

    const now = Math.floor(Date.now() / 1000);
    const active = await env.DB.prepare(`
      SELECT COUNT(*) AS count FROM private_newsroom_reviews
      WHERE scenario_id = ?1 AND owner_subject = ?2 AND revoked_at IS NULL AND expires_at > ?3
    `).bind(scenarioId, auth.session.subject, now).first();
    if ((active?.count || 0) >= MAX_ACTIVE_REVIEWS) return json({ error: 'review_link_limit_reached' }, 409);

    const reviewId = randomToken(18);
    const token = randomToken(32);
    const expiresAt = now + expiryDays * 86400;
    const tokenHash = await sha256Hex(token);
    const title = typeof scenario.name === 'string' ? scenario.name.trim().slice(0, 80) : '';
    if (!title) return json({ error: 'invalid_private_scenario' }, 409);
    await env.DB.prepare(`
      INSERT INTO private_newsroom_reviews
        (id, scenario_id, owner_subject, review_title, review_state_json, token_hash,
         includes_editorial_draft, created_at, expires_at, revoked_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL)
    `).bind(reviewId, scenarioId, auth.session.subject, title, JSON.stringify(snapshot.state), tokenHash,
      snapshot.includesEditorialDraft ? 1 : 0, now, expiresAt).run();

    const link = new URL('/', request.url);
    link.searchParams.set('view', 'review');
    link.searchParams.set('review', reviewId);
    // The bearer token stays in the fragment, so it is not sent in the page request or referrer.
    link.hash = token;
    return json({ ok: true, id: reviewId, link: link.toString(), title,
      includesEditorialDraft: snapshot.includesEditorialDraft, createdAt: now, expiresAt }, 201);
  } catch {
    return json({ error: 'newsroom_review_unavailable' }, 503);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const auth = await requirePilotAccess(request, env);
  if (auth.response) return auth.response;
  const params = new URL(request.url).searchParams;
  const scenarioId = params.get('scenarioId') || '';
  const reviewId = params.get('reviewId') || '';
  if (!safeId(scenarioId) || !safeId(reviewId)) return json({ error: 'newsroom_review_not_found' }, 404);
  try {
    const now = Math.floor(Date.now() / 1000);
    const result = await env.DB.prepare(`
      UPDATE private_newsroom_reviews SET revoked_at = ?1
      WHERE id = ?2 AND scenario_id = ?3 AND owner_subject = ?4 AND revoked_at IS NULL
    `).bind(now, reviewId, scenarioId, auth.session.subject).run();
    if (!result.meta?.changes) return json({ error: 'newsroom_review_not_found' }, 404);
    return json({ ok: true, revoked: true });
  } catch {
    return json({ error: 'newsroom_review_unavailable' }, 503);
  }
}
