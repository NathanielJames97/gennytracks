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
          {message && <p role="status" className="access-feedback">{message}</p>}
        </>
      )}
    </section>
  );
}
