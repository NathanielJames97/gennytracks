import React, { useContext, useEffect, useState } from 'react';
import { LockKeyhole, Search, Trash2 } from 'lucide-react';
import { matchesWords } from '../lib/explorer';
import { deleteResearch, libraryMessage, listResearch, readJsonResponse, saveResearch, saveTeamResearch, teamMessage } from '../lib/account-api';

import { ResearchSession } from '../lib/research-session';
const kinds = { census: 'Census', correlate: 'Census comparison', lab: 'Election Lab', scenario: 'Scenario', overview: 'Map',
  list: 'Table', seat: 'Constituency', history: 'History' };

function kind(state) {
  if (state?.view === 'compare') return ['overview', 'seats'].includes(state.compareView) ? 'Comparison' : 'Briefing';
  return kinds[state?.view] || 'Unknown item';
}

export function usePrivateLibrary(loadItems = false) {
  const [status, setStatus] = useState({ phase: 'loading', rows: [] });
  useEffect(() => {
    let active = true;
    const request = loadItems ? listResearch() : fetch('/api/pilot/workspace', {
      credentials: 'same-origin', cache: 'no-store',
    }).then(readJsonResponse).then((result) => {
      if (result.access !== 'granted' || !result.privateScenarioLibrary) throw new Error('unavailable');
      return result;
    });
    request.then((rows) => {
      if (active) setStatus({ phase: 'ready', rows: Array.isArray(rows)?rows:[], organisations: rows.organisations||[] });
    }).catch((error) => {
      if (active) setStatus({ phase: 'unavailable', rows: [], error });
    });
    return () => { active = false; };
  }, [loadItems]);
  return [status, setStatus];
}

export function LibraryAccess({ status }) {
  const { navigate } = useContext(ResearchSession);
  if (status.phase === 'loading') return <p className="hint" role="status">Checking account access…</p>;
  if (status.phase === 'ready') return null;
  return <p className="hint" role="status">{libraryMessage(status.error)}{' '}
    {[401, 403].includes(status.error?.status) && navigate &&
      <button type="button" className="link" onClick={() => navigate('access')}>Account access</button>}
  </p>;
}

function PrivateList({ rows, onOpen, onRemove }) {
  const [query, setQuery] = useState('');
  const [remove, setRemove] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const visible = rows.filter((row) => matchesWords([row.name, kind(row.state), row.state?.note,
    ...Object.values(row.state?.researchDraft || {})].join(' '), query));
  async function confirmDelete(id) {
    setBusy(true);
    try {
      await deleteResearch(id);
      onRemove(id);
      setRemove('');
      setMessage('Private item deleted.');
    } catch (error) {
      setMessage('Could not delete this item. ' + libraryMessage(error));
    } finally { setBusy(false); }
  }
  return <>
    {rows.length > 0 && <label className="search-box"><Search /><input placeholder="Search private work"
      aria-label="Search private work" value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
    <p role="status">{message}</p>
    {!rows.length ? <p>No private items yet. Choose Save in Explore, or save a briefing or model to your account.</p>
      : !visible.length ? <p role="status">No private work matches this search.</p>
        : <ul>{visible.map((row) => <li key={row.id}>
          <div>
            <button className="link" disabled={!row.state || busy} onClick={() => onOpen(row)}>{row.name}</button>
            <small>{kind(row.state)} · {new Date(row.updatedAt * 1000).toLocaleDateString('en-GB')}</small>
            {row.state?.note && <p>{row.state.note}</p>}
            <details><summary>Data version</summary><code>{row.releasePin}</code></details>
          </div>
          {remove === row.id ? <div className="row">
            <button className="btn" disabled={busy} onClick={() => setRemove('')}>Cancel</button>
            <button className="btn danger" disabled={busy} onClick={() => confirmDelete(row.id)}>Delete permanently</button>
          </div> : <button className="icon-btn" disabled={busy} onClick={() => setRemove(row.id)}
            aria-label={'Delete private item ' + row.name}><Trash2 /></button>}
        </li>)}</ul>}
  </>;
}

export default function PrivateScenarioLibrary({ currentState, onOpen }) {
  const { item, onSaved, onDeleted, navigate, startPrivate, privateMode } = useContext(ResearchSession);
  const [status, setStatus] = usePrivateLibrary(!currentState);
  const editing = currentState && !item?.local && item?.state?.view === currentState.view ? item : null;
  const [name, setName] = useState(editing?.name || '');
  const [teamId,setTeamId]=useState(editing?.orgId||'');
  const teams=(status.organisations||[]).filter(t=>t.active&&t.role!=='viewer');
  const team=teams.find(t=>t.id===teamId);
  const canSave=!teamId||!!team;
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = currentState?.view === 'lab' ? currentState.lab : currentState?.scenario;
  const onRemove = (id) => {
    setStatus({ phase: 'ready', rows: status.rows.filter((row) => row.id !== id) });
    onDeleted?.(id);
  };
  async function save(event) {
    event.preventDefault();
    if (!name.trim() || !ready || busy || !canSave) return;
    const id = event.nativeEvent.submitter?.value === 'copy' ? null : editing?.id;
    setBusy(true);
    setMessage('');
    try {
      const result = teamId?await saveTeamResearch(teamId,name,currentState,id&&editing?.orgId===teamId?editing:null):await saveResearch(name,currentState,editing?.orgId?null:id);
      onSaved?.({ ...result, name: name.trim(), state: currentState });
      setMessage(teamId?'Saved to '+team.name+'.':id ? 'Private work updated.' : 'Saved to your private workspace.');
    } catch (error) {
      setMessage('Changes were not saved. ' + (teamId?teamMessage(error):libraryMessage(error)));
    } finally { setBusy(false); }
  }
  return <section className={'private-scenario-library' + (!currentState ? ' local-saves' : '')} aria-label="Private workspace">
    <div className="between">
      <h2><LockKeyhole size={18} /> Private workspace</h2>
      {currentState && navigate && <button className="link" onClick={() => navigate('saved')}>Saved work</button>}
      {!currentState && status.phase === 'ready' && <small>{status.rows.length} of 50 items</small>}
    </div>
    <p className="private-library-note">{!currentState
      ? 'Find searches, notes, briefings and models saved to your account. Private work requires an active subscription, organisation licence or pilot grant.'
      : 'Keep a private copy of your model inputs and data version.'}</p>
    {!currentState && !privateMode && startPrivate && status.phase === 'ready' &&
      <div className="private-start">
        <button type="button" className="btn primary" onClick={startPrivate}><LockKeyhole />Start private session</button>
        <p className="hint">Keep searches and model inputs out of links from the start. Save to your account before leaving.</p>
      </div>}
    <LibraryAccess status={status} />
    {status.phase === 'ready' && (!currentState
      ? <PrivateList rows={status.rows} onOpen={onOpen} onRemove={onRemove} />
      : <form className="private-save-form" onSubmit={save}>
        {(teams.length>0||editing?.orgId)&&<label>Save to<select value={teamId} disabled={!!editing?.orgId} onChange={e=>setTeamId(e.target.value)}><option value="">Personal workspace</option>{teams.map(t=><option value={t.id} key={t.id}>{t.name}</option>)}{editing?.orgId&&!team&&<option value={editing.orgId}>Read-only team project</option>}</select></label>}
        <label>{kind(currentState)} name
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
        </label>
        <button className="btn primary" type="submit" disabled={busy || !ready || !name.trim() || !canSave}>
          {busy ? 'Saving…' : editing ? 'Update private work' : 'Save privately'}
        </button>
        {editing && <button className="btn" type="submit" value="copy" disabled={busy || !ready || !name.trim() || !canSave}>Save a copy</button>}
        {!ready && <p className="hint">Wait for the model to load.</p>}
        {message && <p role="status">{message}</p>}
      </form>)}
  </section>;
}
