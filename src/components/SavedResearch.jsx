import React, { useContext, useState } from 'react';
import { ArrowRight, Bookmark, Laptop, LockKeyhole, Search, Trash2 } from 'lucide-react';
import { saveKind, validResearch } from '../lib/saved-research.mjs';
import { matchesWords } from '../lib/explorer';
import { ResearchSession } from '../lib/research-session';
import { libraryMessage, saveResearch, saveTeamResearch, teamMessage } from '../lib/account-api';
import { useTeamsEnabled } from './TeamsPage';
import { Dialog } from './Workspace';
import PrivateScenarioLibrary, { LibraryAccess, usePrivateLibrary } from './PrivateScenarioLibrary';

const KEY = 'gennytracks.research.v1';
const LOCAL_ERROR = 'Browser storage is unavailable. Enable storage or use a link to return to this view.';
function read() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(data) ? data.filter((row) => typeof row?.id === 'string' && validResearch(row.state)
      && typeof row.name === 'string' && typeof row.description === 'string' && typeof row.note === 'string') : [];
  } catch { return []; }
}

function summarise({ currentState: state, election, selected, matches, comparison, metric, outcome }) {
  const kind = saveKind(state);
  const label = (value) => value.label.split(' · ')[0];
  const seats = (n) => n + (n === 1 ? ' seat' : ' seats');
  const join = (...parts) => parts.filter(Boolean).join(' · ');
  if (kind === 'brief' || kind === 'comparison') {
    const years = label(election) + ' vs ' + label(comparison);
    if (kind === 'brief') {
      const description = join('Briefing', years, seats(state.compareSeats.length));
      return { description, title: state.researchDraft.headline?.trim() || description,
        includes: 'Includes selected constituencies and all six draft fields. Public links leave out your draft.' };
    }
    const description = join(state.compareView === 'seats' ? 'Matched seats' : 'Comparison', years, state.compareArea);
    return { description, title: description, includes: 'Includes both elections, your filters and selected seats. Save written drafts from Briefing.' };
  }
  if (kind === 'census') {
    const title = join(label(election), metric.label, outcome?.label);
    return { title, description: join(title, seats(matches.length)), includes: 'Includes the election, selected measures and filters.' };
  }
  return { description: join(election.label, selected?.name || seats(matches.length)),
    title: join(election.label, selected?.name || state.q || join(state.region, state.party, seats(matches.length))),
    includes: 'Includes the election, search, filters and selected seats.' };
}

function ResearchForm(props) {
  const { currentState, close, onNavigate } = props;
  const { item, privateMode, onSaved } = useContext(ResearchSession);
  const editing = saveKind(item?.state) === saveKind(currentState) ? item : null;
  const { description, title, includes } = summarise(props);
  const [name, setName] = useState(() => editing?.name || title.slice(0, 80));
  const [note, setNote] = useState(editing?.state?.note || editing?.note || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');
  const [status] = usePrivateLibrary();
  const [destination, setDestination] = useState(editing?.orgId?'team:'+editing.orgId:privateMode ? 'account' : editing?.local ? 'device' : '');
  const teamId=destination.startsWith('team:')?destination.slice(5):null;
  const teams=(status.organisations||[]).filter(t=>t.active&&t.role!=='viewer');
  const team=teams.find(t=>t.id===teamId);
  const hasPin = currentState.dataRelease && /^[a-f0-9]{64}$/.test(currentState.dataHash || '');
  const account = !!teamId || destination === 'account' || (!destination && status.phase === 'ready' && hasPin);
  const canUpdate = editing && (teamId?editing.orgId===teamId:!editing.orgId&&Boolean(editing.local)!==account);
  const valid = validResearch(currentState);
  const disabled = (teamId&&!team) || busy || !name.trim() || !valid || (account && (status.phase !== 'ready' || !hasPin))
    || (!destination && status.phase === 'loading');
  const save = async (event) => {
    event.preventDefault();
    if (disabled) return;
    const id = canUpdate && event.nativeEvent.submitter?.value !== 'copy' ? editing.id : null;
    setError('');
    setBusy(true);
    try {
      if (account) {
        const state = { ...currentState, note: note.trim() };
        const result = teamId?await saveTeamResearch(teamId,name,state,id?editing:null):await saveResearch(name,state,id);
        onSaved({ ...result, name: name.trim(), state });
      } else {
        const row = { id: id || crypto.randomUUID(), name: name.trim(), note: note.trim(),
          state: currentState, description, date: new Date().toISOString() };
        localStorage.setItem(KEY, JSON.stringify([row, ...read().filter((entry) => entry.id !== row.id)]));
        onSaved({ ...row, local: true });
      }
      setSaved(teamId?'Saved to '+team.name:account ? 'Saved privately' : 'Saved on this device');
    } catch (exception) {
      setError(teamId?teamMessage(exception):account ? libraryMessage(exception) : LOCAL_ERROR);
    } finally { setBusy(false); }
  };
  return <Dialog title={saved || 'Save research'} onClose={close} className="save-dialog">
    {saved ? <><p>“{name}” is in Saved. {teamId?'Members of '+(team?.name||'this team')+' can open this copy.':account ? 'Only your account can open this copy.' :
      'Anyone using this browser profile can see this copy.'}</p>
      <footer><button className="btn" onClick={() => onNavigate(teamId?'teams':'saved')}>View saved work</button>
        <button className="btn primary" onClick={close}>Done</button></footer></>
      : <form onSubmit={save}>
        {!privateMode && status.phase === 'ready' && hasPin && <div className="choice-row" aria-label="Save to" role="group">
          <button type="button" aria-pressed={account} onClick={() => setDestination('account')}><LockKeyhole /> Private workspace</button>
          <button type="button" aria-pressed={!account} onClick={() => setDestination('device')}><Laptop /> This device</button>
        </div>}
        {(teams.length>0||editing?.orgId)&&<label>Save destination<select value={teamId?'team:'+teamId:account?'account':'device'} disabled={!!editing?.orgId} onChange={e=>setDestination(e.target.value)}><option value="account">Personal workspace</option>{!privateMode&&<option value="device">This device</option>}{teams.map(t=><option key={t.id} value={'team:'+t.id}>{t.name}</option>)}{editing?.orgId&&!team&&<option value={'team:'+editing.orgId}>Read-only team project</option>}</select></label>}
        <label>Name<input required maxLength="80" data-autofocus value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Notes (optional)<textarea rows="4" maxLength="2000" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <p className="note">{includes} Notes stay out of shared links.</p>
        <p className="hint">{teamId?'Members of '+(team?.name||'this team')+' can open this copy.':account ? 'Only your account can open this copy.' :
          'This copy is visible to anyone using your browser profile. Clearing site data will remove it.'}</p>
        {status.phase !== 'ready' && <LibraryAccess status={status} />}
        {!valid && <p role="status">{!hasPin ? 'Waiting for a verified data release.' :
          'This selection cannot be saved. Check the search length, seats and filters.'}</p>}
        {error && <p role="alert">{error}</p>}
        <footer><button className="btn" type="button" onClick={close}>Cancel</button>
          {canUpdate && <button className="btn" disabled={disabled} value="copy" type="submit">Save a copy</button>}
          <button className="btn primary" disabled={disabled} type="submit">
            {account ? <LockKeyhole /> : <Laptop />}{busy ? 'Saving…' : canUpdate ? 'Save changes' :
              account ? 'Save privately' : 'Save on this device'}</button></footer>
      </form>}
  </Dialog>;
}

function Library({ onOpen, onNavigate }) {
  const teamsEnabled=useTeamsEnabled();
  const { onDeleted, privateMode } = useContext(ResearchSession);
  const [items, setItems] = useState(() => privateMode ? [] : read());
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [remove, setRemove] = useState('');
  const erase = (id) => {
    try {
      const next = read().filter((row) => row.id !== id);
      localStorage.setItem(KEY, JSON.stringify(next));
      setItems(next);
      setError('');
      setRemove('');
      onDeleted(id);
    } catch { setError(LOCAL_ERROR); }
  };
  const visible = items.filter((item) => matchesWords([item.name, item.description, item.note, ...Object.values(item.state.researchDraft || {})].join(' '), query));
  if (privateMode) return <div className="saves-body private-only">
    {teamsEnabled&&<button className="btn primary" onClick={()=>onNavigate('teams')}>Team workspaces</button>}
    <PrivateScenarioLibrary onOpen={onOpen} />
  </div>;
  return <div className="saves-body">
    <section className="local-saves">
      <div className="between"><h2><Laptop size={19} /> On this device</h2>
        {items.length > 0 && <label className="search-box"><Search /><input placeholder="Search saved research"
          aria-label="Search saved research" value={query} onChange={(e) => setQuery(e.target.value)} /></label>}</div>
      {error && <p role="alert">{error}</p>}
      {!items.length ? <div className="empty-state"><Bookmark size={30} /><h3>Your research starts in Explore</h3>
        <p>Save a map, census chart, comparison or briefing. Return to the same results and your notes in this browser.</p>
        <button className="btn primary" onClick={() => onNavigate('overview')}>Explore elections <ArrowRight /></button></div>
        : !visible.length ? <p role="status">No saved items match this search.</p> :
          <ul>{visible.map((item) => <li key={item.id}>
            <div><button className="link" onClick={() => onOpen({ ...item, local: true })}>{item.name}<ArrowRight /></button>
              <small>{item.description} · Saved {new Date(item.date).toLocaleDateString('en-GB')}</small>
              {item.note && <p>{item.note}</p>}</div>
            {remove === item.id ? <div className="row">
              <button className="btn" onClick={() => setRemove('')}>Cancel</button>
              <button className="btn danger" onClick={() => erase(item.id)}>Delete</button>
            </div> : <button className="icon-btn" aria-label={'Remove ' + item.name} onClick={() => setRemove(item.id)}><Trash2 /></button>}
          </li>)}</ul>}
    </section>
    {teamsEnabled&&<button className="btn primary" onClick={()=>onNavigate('teams')}>Team workspaces</button>}
    <PrivateScenarioLibrary onOpen={onOpen} />
  </div>;
}

export default function SavedResearch(props) {
  return props.currentState ? <ResearchForm {...props} /> : <Library {...props} />;
}
