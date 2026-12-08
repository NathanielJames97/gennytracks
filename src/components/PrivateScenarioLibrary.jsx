import React, { useEffect, useState } from 'react';
import { readJsonResponse } from './AccessPortal';

const COLLECTION_URL = '/api/private/scenarios';

export default function PrivateScenarioLibrary({ currentState, onOpen, onMarkPrivate, onMakePublic }) {
  const [phase, setPhase] = useState('loading');
  const [rows, setRows] = useState([]);
  const [name, setName] = useState('');
  const [editingId, setEditingId] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewRows, setReviewRows] = useState([]);
  const [includeEditorialDraft, setIncludeEditorialDraft] = useState(false);
  const [expiryDays, setExpiryDays] = useState(7);
  const [reviewLink, setReviewLink] = useState('');
  const [reviewMessage, setReviewMessage] = useState('');
  const isInvestigation = currentState?.view === 'compare';
  const workLabel = isInvestigation ? 'newsroom brief' : 'scenario';
  const readyToSave = isInvestigation
    ? Array.isArray(currentState.compareSeats) && currentState.compareSeats.length >= 2
      && typeof currentState.dataRelease === 'string' && /^[a-f0-9]{64}$/.test(currentState.dataHash || '')
      && typeof currentState.methodVersion === 'string'
    : Boolean(currentState?.view === 'lab' ? currentState.lab : currentState?.scenario);

  async function refresh() {
    const result = await readJsonResponse(await fetch(COLLECTION_URL, {
      credentials: 'same-origin', cache: 'no-store',
    }));
    setRows(result.scenarios || []);
  }

  useEffect(() => {
    let active = true;
    fetch(COLLECTION_URL, { credentials: 'same-origin', cache: 'no-store' })
      .then(readJsonResponse)
      .then((result) => {
        if (active) {
          setRows(result.scenarios || []);
          setPhase('ready');
        }
      })
      .catch((error) => {
        if (!active) return;
        setPhase(error.status === 401 ? 'signed-out' : error.status === 403 ? 'not-entitled' : 'unavailable');
      });
    return () => { active = false; };
  }, []);

  async function save(event) {
    event.preventDefault();
    if (!name.trim() || !readyToSave) {
      setMessage(!name.trim() ? 'Add a name before saving.' : 'Select at least two matched places and wait for the release pin before saving.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const url = editingId ? `${COLLECTION_URL}/${encodeURIComponent(editingId)}` : COLLECTION_URL;
      await readJsonResponse(await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), state: currentState }),
      }));
      onMarkPrivate?.();
      const wasEditing = Boolean(editingId);
      setEditingId('');
      setName('');
      await refresh();
      setMessage(wasEditing ? 'Private work updated for this account.' : `Saved privately as a ${workLabel}.`);
    } catch (error) {
      setMessage(error.status === 409
        ? 'This account has reached the 50 saved-work limit.'
        : `The ${workLabel} was not saved. The private copy was not published.`);
    } finally {
      setBusy(false);
    }
  }

  async function remove(row) {
    if (!window.confirm('Delete this private saved work? This cannot be undone.')) return;
    setBusy(true);
    setMessage('');
    try {
      await readJsonResponse(await fetch(COLLECTION_URL + '/' + encodeURIComponent(row.id), {
        method: 'DELETE', credentials: 'same-origin',
      }));
      await refresh();
      if (editingId === row.id) {
        setEditingId('');
        setName('');
      }
      setMessage('Private work deleted.');
    } catch {
      setMessage('The private work could not be deleted.');
    } finally {
      setBusy(false);
    }
  }

  async function openReviews(row) {
    setReviewTarget(row);
    setReviewRows([]);
    setReviewLink('');
    setReviewMessage('Loading review links.');
    try {
      const result = await readJsonResponse(await fetch(`/api/private/reviews?scenarioId=${encodeURIComponent(row.id)}`, {
        credentials: 'same-origin', cache: 'no-store',
      }));
      setReviewRows(result.reviews || []);
      setReviewMessage('Review links grant read-only access to a frozen copy.');
    } catch {
      setReviewMessage('The newsroom review service is unavailable. No link was created.');
    }
  }

  async function createReviewLink() {
    if (!reviewTarget) return;
    setBusy(true);
    setReviewLink('');
    setReviewMessage('Creating a read-only review link for the saved version.');
    try {
      const result = await readJsonResponse(await fetch('/api/private/reviews', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenarioId: reviewTarget.id, includeEditorialDraft, expiryDays }),
      }));
      setReviewLink(result.link);
      await openReviews(reviewTarget);
      setReviewLink(result.link);
      setReviewMessage(includeEditorialDraft
        ? 'The frozen review copy includes the editorial draft you selected.'
        : 'The frozen review copy excludes editorial draft text and private notes.');
    } catch (error) {
      setReviewMessage(error.status === 409
        ? 'This investigation already has five active review links. Revoke or wait for one to expire.'
        : 'A review link could not be created. The investigation remains private.');
    } finally {
      setBusy(false);
    }
  }

  async function revokeReview(link) {
    if (!reviewTarget || !window.confirm('Revoke this review link now? Anyone using it will lose access.')) return;
    setBusy(true);
    try {
      await readJsonResponse(await fetch(`/api/private/reviews?scenarioId=${encodeURIComponent(reviewTarget.id)}&reviewId=${encodeURIComponent(link.id)}`, {
        method: 'DELETE', credentials: 'same-origin',
      }));
      await openReviews(reviewTarget);
      setReviewMessage('Review link revoked. It can no longer open the saved copy.');
    } catch {
      setReviewMessage('The review link could not be revoked.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="private-scenario-library" aria-labelledby="private-scenarios-title">
      <div className="private-library-heading">
        <div>
          <p className="eyebrow">Pilot workspace</p>
          <h2 id="private-scenarios-title">{isInvestigation ? 'Private newsroom briefs and investigations' : 'Private saved scenarios'}</h2>
        </div>
        <span className="private-label">Only your account</span>
      </div>
      <p className="private-library-note">
        Save this {isInvestigation ? 'comparison, editorial brief and source checks' : 'Lab or scenario state'} to your signed-in account. Private notes stay out of public replay links.
      </p>

      {phase === 'loading' && <p role="status">Checking private pilot access…</p>}
      {phase === 'signed-out' && <p role="status">Sign in and receive a pilot grant to use private saves. <a href="/?view=access">Account access</a></p>}
      {phase === 'not-entitled' && <p role="status">This account does not have pilot access yet. Public scenarios above remain open.</p>}
      {phase === 'unavailable' && <p role="status">Private saves are not configured on this deployment.</p>}

      {phase === 'ready' && (
        <>
          {onMakePublic && <button className="access-secondary" type="button" onClick={() => { setEditingId(''); setName(''); onMakePublic(); }}>Start a fresh public Lab run</button>}
          <form className="private-save-form" onSubmit={save}>
            <label>
              <span>{editingId ? 'Update private name' : `Name this private ${workLabel}`}</span>
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
            </label>
            <button className="access-primary" type="submit" disabled={busy || !readyToSave}>
              {busy ? 'Saving…' : editingId ? 'Update private work' : 'Save privately'}
            </button>
            {editingId && <button className="access-secondary" type="button" disabled={busy} onClick={() => { setEditingId(''); setName(''); setMessage('Editing stopped. The saved copy is unchanged.'); }}>Cancel edit</button>}
          </form>
          <div className="private-saved-table-wrap" role="region" aria-label={`Your private saved ${isInvestigation ? 'investigations' : 'scenarios'}`} tabIndex="0">
            <table className="private-saved-table">
              <thead><tr><th scope="col">Name</th><th scope="col">Version pin</th><th scope="col">Saved</th><th scope="col">Actions</th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.name}</td>
                    <td>{row.releasePin}</td>
                    <td>{new Date(row.updatedAt * 1000).toLocaleString()}</td>
                    <td>
                      <div className="admin-actions">
                        <button className="access-secondary" type="button" disabled={busy || !row.state}
                          onClick={() => { setName(row.name); setEditingId(row.id); onOpen(row); setMessage(`Opened privately. Save changes to update “${row.name}”.`); }}>Open and edit</button>
                        {row.state?.view === 'compare' && <button className="access-secondary" type="button" disabled={busy}
                          onClick={() => { setIncludeEditorialDraft(false); setExpiryDays(7); void openReviews(row); }}>Newsroom review</button>}
                        <button className="access-secondary" type="button" disabled={busy}
                          onClick={() => remove(row)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan="4">No private work saved yet.</td></tr>}
              </tbody>
            </table>
          </div>
          {reviewTarget && (
            <section className="private-review-panel" aria-labelledby="private-review-title">
              <h3 id="private-review-title">Review links for “{reviewTarget.name}”</h3>
              <p>Each link opens this saved version in read-only mode. It does not publish the investigation. Anyone holding a link can read its selected scope until expiry or revocation.</p>
              <label className="private-review-draft-optin">
                <input type="checkbox" checked={includeEditorialDraft} disabled={busy}
                  onChange={(event) => setIncludeEditorialDraft(event.target.checked)} />
                Include the working headline, question, angle, source checks, caption and alt text. These draft fields stay excluded unless you select this.
              </label>
              <label>Link expiry
                <select value={expiryDays} disabled={busy} onChange={(event) => setExpiryDays(Number(event.target.value))}>
                  <option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option>
                </select>
              </label>
              <div className="admin-actions">
                <button className="access-primary" type="button" disabled={busy} onClick={() => void createReviewLink()}>
                  {busy ? 'Working.' : 'Create read-only link'}
                </button>
                <button className="access-secondary" type="button" disabled={busy} onClick={() => { setReviewTarget(null); setReviewLink(''); setReviewMessage(''); }}>
                  Close
                </button>
              </div>
              {reviewLink && <div className="private-review-link-field">
                <label htmlFor="new-private-review-link">New review link (copy it now; the token cannot be shown again)</label>
                <input id="new-private-review-link" type="url" value={reviewLink} readOnly onFocus={(event) => event.target.select()} />
                <button className="access-secondary" type="button" onClick={() => {
                  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(reviewLink).then(
                    () => setReviewMessage('Review link copied. Share it only with the intended reviewer.'),
                    () => setReviewMessage('Select and copy the review link from the field above.'),
                  );
                  else setReviewMessage('Select and copy the review link from the field above.');
                }}>Copy link</button>
              </div>}
              <p role="status" aria-live="polite" className="access-feedback">{reviewMessage}</p>
              <h4>Existing links</h4>
              <ul className="private-review-links">
                {reviewRows.map((link) => {
                  const inactive = link.revokedAt || link.expiresAt <= Math.floor(Date.now() / 1000);
                  return <li key={link.id}>
                    <span>{link.includesEditorialDraft ? 'Editorial draft included' : 'Evidence only'} · {inactive ? (link.revokedAt ? 'Revoked' : 'Expired') : `Expires ${new Date(link.expiresAt * 1000).toLocaleString()}`}</span>
                    {!inactive && <button className="access-secondary" type="button" disabled={busy} onClick={() => void revokeReview(link)}>Revoke</button>}
                  </li>;
                })}
                {!reviewRows.length && <li>No review links created for this investigation.</li>}
              </ul>
            </section>
          )}
          {message && <p role="status" className="access-feedback">{message}</p>}
        </>
      )}
    </section>
  );
}
