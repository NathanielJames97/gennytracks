import { json, sha256Hex } from '../_lib/access.js';
import { validSavedState } from '../_lib/private-scenario-state.js';

export async function onRequestGet({ request, env }) {
  const id = new URL(request.url).searchParams.get('id') || '';
  const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') || '');
  if (!/^[A-Za-z0-9_-]{24}$/.test(id) || !bearer || !env?.DB) {
    return json({ error: 'review_link_unavailable' }, 404);
  }
  try {
    const tokenHash = await sha256Hex(bearer[1]);
    const now = Math.floor(Date.now() / 1000);
    const row = await env.DB.prepare(`
      SELECT id, review_title AS title, review_state_json AS stateJson,
        includes_editorial_draft AS includesEditorialDraft, created_at AS createdAt, expires_at AS expiresAt
      FROM private_newsroom_reviews
      WHERE id = ?1 AND token_hash = ?2 AND revoked_at IS NULL AND expires_at > ?3
      LIMIT 1
    `).bind(id, tokenHash, now).first();
    if (!row) return json({ error: 'review_link_unavailable' }, 404);
    let state;
    try { state = JSON.parse(row.stateJson); } catch { return json({ error: 'review_link_unavailable' }, 404); }
    if (!validSavedState(state) || state.view !== 'compare') return json({ error: 'review_link_unavailable' }, 404);
    return json({ review: {
      id: row.id, title: row.title, state,
      includesEditorialDraft: Boolean(row.includesEditorialDraft),
      createdAt: row.createdAt, expiresAt: row.expiresAt,
    } });
  } catch {
    return json({ error: 'review_link_unavailable' }, 503);
  }
}
