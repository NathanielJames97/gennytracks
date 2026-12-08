import { describe, expect, it, vi } from 'vitest';

vi.mock('../_lib/access.js', () => ({
  json: (value, status = 200) => new Response(JSON.stringify(value), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
  }),
  sha256Hex: async (value) => `hashed:${value}`,
}));

import { onRequestGet } from './review.js';

const token = 'T'.repeat(43);
const id = 'R'.repeat(24);
const snapshot = {
  view: 'compare', election: '2024', compare: '2019-notional-2024', compareSeats: ['E0001', 'S14000001'],
  dataRelease: 'gtr-release-v1', dataHash: 'a'.repeat(64), methodVersion: 'same-boundary-comparison-v1',
  newsroomMethodVersion: 'sourced-newsroom-pack-v2', researchDraft: {},
};

function fixtureDb({ revoked = false, expiresAt = Math.floor(Date.now() / 1000) + 3600 } = {}) {
  const row = { id, title: 'Cross-nation study', stateJson: JSON.stringify(snapshot), includesEditorialDraft: 0,
    createdAt: 100, expiresAt, revoked_at: revoked ? 123 : null };
  return {
    prepare(sql) {
      return { bind(...values) { return { async first() {
        if (!sql.includes('FROM private_newsroom_reviews') || values[0] !== id || values[1] !== `hashed:${token}`) return null;
        if (row.revoked_at || row.expiresAt <= values[2]) return null;
        return row;
      } }; } };
    },
  };
}

function context({ bearer = token, db = fixtureDb() } = {}) {
  return {
    request: new Request(`https://gennytracks.example/api/review?id=${id}`, { headers: { Authorization: `Bearer ${bearer}` } }),
    env: { DB: db },
  };
}

describe('public newsroom review reads', () => {
  it('serves a no-store frozen snapshot to the correct bearer only', async () => {
    const response = await onRequestGet(context());
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    const body = await response.json();
    expect(body.review.state).toEqual(snapshot);
    expect(JSON.stringify(body)).not.toContain(token);
  });

  it('returns the same unavailable response for wrong, expired, and revoked links', async () => {
    const wrong = await onRequestGet(context({ bearer: 'X'.repeat(43) }));
    const expired = await onRequestGet(context({ db: fixtureDb({ expiresAt: 1 }) }));
    const revoked = await onRequestGet(context({ db: fixtureDb({ revoked: true }) }));
    expect([wrong.status, expired.status, revoked.status]).toEqual([404, 404, 404]);
  });
});
