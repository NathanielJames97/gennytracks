import React, { useEffect, useState } from 'react';

function pinnedComparisonUrl(state) {
  const url = new URL('/', window.location.origin);
  const values = {
    view: 'compare', election: state.election, compare: state.compare,
    compareSeats: state.compareSeats.join(','), dataRelease: state.dataRelease, dataHash: state.dataHash,
  };
  Object.entries(values).forEach(([key, value]) => url.searchParams.set(key, value));
  return url.toString();
}

const DRAFT_FIELDS = [
  ['headline', 'Working headline'], ['question', 'Reporting question'], ['angle', 'Story angle'],
  ['verificationNotes', 'Figures and source checks'], ['caption', 'Chart caption'], ['altText', 'Chart alternative text'],
];

export default function NewsroomReviewPortal() {
  const [phase, setPhase] = useState('loading');
  const [review, setReview] = useState(null);
  const [message, setMessage] = useState('Loading this private review copy.');
  const params = new URLSearchParams(window.location.search);
  const id = params.get('review') || '';
  const token = window.location.hash.slice(1);

  useEffect(() => {
    let active = true;
    if (!/^[A-Za-z0-9_-]{24}$/.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      setPhase('unavailable');
      setMessage('This review link is unavailable, expired, or has been revoked. Ask the owner for a current link.');
      return () => { active = false; };
    }
    fetch(`/api/review?id=${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error('review_unavailable');
      return body.review;
    }).then((value) => {
      if (active) { setReview(value); setPhase('ready'); setMessage('Read-only review copy loaded.'); }
    }).catch(() => {
      if (active) { setPhase('unavailable'); setMessage('This review link is unavailable, expired, or has been revoked. Ask the owner for a current link.'); }
    });
    return () => { active = false; };
  }, [id, token]);

  const state = review?.state;
  const draft = state?.researchDraft || {};
  const expiry = review?.expiresAt ? new Date(review.expiresAt * 1000).toLocaleString() : '';
  return (
    <main className="newsroom-review-page" aria-labelledby="newsroom-review-title" style={{ maxWidth: 820, margin: '0 auto', padding: '2rem 1rem' }}>
      <div className="newsroom-review-card">
        <p className="eyebrow">Genny Tracks · newsroom review</p>
        <h1 id="newsroom-review-title">{phase === 'ready' ? review.title : 'Private investigation review'}</h1>
        <p role="status" aria-live="polite">{message}</p>
        {phase === 'ready' && state && (
          <>
            <p className="review-readonly-label">Read-only, private link. It is not a public story page. The owner can revoke access at any time.</p>
            <h2>Pinned evidence</h2>
            <dl>
              <dt>Election pair</dt><dd>{state.election} compared with {state.compare}</dd>
              <dt>Places</dt><dd>{state.compareSeats.join(', ')}</dd>
              <dt>Data release</dt><dd>{state.dataRelease}</dd>
              <dt>Release SHA-256</dt><dd><code>{state.dataHash}</code></dd>
              <dt>Comparison method</dt><dd>{state.methodVersion}</dd>
              <dt>Review link expires</dt><dd>{expiry}</dd>
            </dl>
            {review.includesEditorialDraft ? (
              <section aria-labelledby="review-draft-title">
                <h2 id="review-draft-title">Editorial draft shared for review</h2>
                {DRAFT_FIELDS.map(([key, label]) => draft[key] ? (
                  <div key={key} className="newsroom-review-draft-field">
                    <h3>{label}</h3><p style={{ whiteSpace: 'pre-wrap' }}>{draft[key]}</p>
                  </div>
                ) : null)}
              </section>
            ) : <p>The saved editorial draft and private notes were excluded from this link.</p>}
            <p>Open the pinned comparison to inspect the released figures, source notes, table and map. If this release is unavailable, the app will say so instead of substituting newer data.</p>
            <a className="access-primary newsroom-review-open" href={pinnedComparisonUrl(state)}>Open pinned comparison</a>
          </>
        )}
      </div>
    </main>
  );
}
