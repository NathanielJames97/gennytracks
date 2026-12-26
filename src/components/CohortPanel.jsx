import React, { useMemo, useState } from 'react';
import { Download, Users } from 'lucide-react';
import { canonicalPartyName } from '../lib/parties.mjs';
import { regionName } from '../lib/comparison';
import { readJsonResponse } from '../lib/account-api';
import { num, pct, pp } from '../lib/analysis';
import './CohortPanel.css';
import ExperimentShelf from './ExperimentShelf';

const list = values => [...new Set(values.filter(Boolean))].sort();
const codes = text => text.split(/[\s,;]+/).filter(Boolean);
const initial = (name, outcome) => ({ name, outcome, regions: [], countries: [], winners: [],
  baselineWinners: [], codeText: '', minTurnout: '', maxTurnout: '', maxMargin: '' });
function MultiChoice({ label, choices, selected, update }) {
  const [query, setQuery] = useState('');
  const visible = choices.filter(item => item.toLowerCase().includes(query.trim().toLowerCase()));
  return <details className="cohort-choices">
    <summary>{label}: {selected.length ? selected.length + ' selected' : 'Any'}</summary>
    {choices.length > 15 && <input type="search" aria-label={'Search ' + label} value={query} onChange={e => setQuery(e.target.value)} />}
    <div className="cohort-choice-list">
      {visible.map(item => <label key={item}><input type="checkbox" aria-label={label + ": " + item} checked={selected.includes(item)}
        onChange={() => update(selected.includes(item) ? selected.filter(v => v !== item) : [...selected, item])} /> {item}</label>)}
      {!visible.length && <p className="hint">No matching options.</p>}
    </div>
    {!!selected.length && <button type="button" className="link" onClick={() => update([])}>Clear selection</button>}
  </details>;
}
const numeric = (value, scale = 1) => value === '' ? null : Number(value) / scale;
const toDefinition = ({ codeText, minTurnout, maxTurnout, maxMargin, ...rest }) =>
  ({ ...rest, ids: codes(codeText), minTurnout: numeric(minTurnout, 100), maxTurnout: numeric(maxTurnout, 100), maxMargin: numeric(maxMargin) });

function CohortEditor({ label, value, update, facets, availableIds }) {
  const patch = (key, next) => update({ ...value, [key]: next });
  const unmatched = codes(value.codeText).filter(id => !availableIds.has(id));
  return <fieldset className="cohort-editor">
    <legend>{label}</legend>
    <label>Group name<input value={value.name} maxLength={100} onChange={e => patch('name', e.target.value)} /></label>
    <label>Election outcome<select value={value.outcome} onChange={e => patch('outcome', e.target.value)}>
      <option value="all">All results</option><option value="changed">Winner changed</option><option value="held">Winner unchanged</option>
    </select></label>
    <MultiChoice label={label + ' countries'} choices={facets.countries} selected={value.countries} update={v => patch('countries', v)} />
    <MultiChoice label={label + ' regions'} choices={facets.regions} selected={value.regions} update={v => patch('regions', v)} />
    <details className="cohort-advanced">
      <summary>More filters</summary>
      <MultiChoice label={label + ' selected winners'} choices={facets.winners} selected={value.winners} update={v => patch('winners', v)} />
      <MultiChoice label={label + ' baseline winners'} choices={facets.baselineWinners} selected={value.baselineWinners} update={v => patch('baselineWinners', v)} />
      <label>Maximum majority (votes)<input type="number" min="0" max="1000000" step="1" placeholder="Any" value={value.maxMargin} onChange={e => patch('maxMargin', e.target.value)} /></label>
      <div className="cohort-range">
        <label>Minimum turnout (%)<input type="number" min="0" max="100" step=".1" placeholder="Any" value={value.minTurnout} onChange={e => patch('minTurnout', e.target.value)} /></label>
        <label>Maximum turnout (%)<input type="number" min="0" max="100" step=".1" placeholder="Any" value={value.maxTurnout} onChange={e => patch('maxTurnout', e.target.value)} /></label>
      </div>
      <label>Specific constituency codes (optional)
        <textarea rows="3" maxLength={12000} value={value.codeText} placeholder="Separate codes with commas or spaces" onChange={e => patch('codeText', e.target.value)} />
      </label>
      {!!unmatched.length && <p role="status" className="hint">{unmatched.length} codes not in this matched election pair: {unmatched.slice(0, 4).join(', ')}{unmatched.length > 4 ? '…' : ''}</p>}
    </details>
    <button type="button" className="link" onClick={() => update(initial(value.name, 'all'))}>Clear group filters</button>
  </fieldset>;
}
const signedNumber = value => Number.isFinite(value) ? (value > 0 ? '+' : '') + num(Math.round(value)) : '—';
function Summary({ summary }) {
  return <dl className="cohort-metrics">
    <div><dt>Matched seats</dt><dd>{num(summary.count)}</dd></div>
    <div><dt>Winner changed</dt><dd>{num(summary.changed)} · {pct(summary.changeRate)}</dd></div>
    <div><dt>Mean turnout change</dt><dd>{pp(summary.turnoutChange.value)}{Number.isFinite(summary.turnoutChange.value) ? ' pp' : ''}</dd><small>{summary.turnoutChange.count} matched measurements</small></div>
    <div><dt>Mean majority change</dt><dd>{signedNumber(summary.majorityChange.value)}</dd><small>{summary.majorityChange.count} matched measurements</small></div>
  </dl>;
}
function PartyRows({ a, b }) {
  const [all, setAll] = useState(false);
  const parties = list([...a.parties.map(p => p.party), ...b.parties.map(p => p.party)]);
  const rows = parties.map(party => ({ party, a: a.parties.find(p => p.party === party), b: b.parties.find(p => p.party === party) }))
    .sort((x, y) => (y.a?.selected || 0) + (y.b?.selected || 0) - (x.a?.selected || 0) - (x.b?.selected || 0) || x.party.localeCompare(y.party));
  const visible = all ? rows : rows.filter(r => (r.a?.selected || r.a?.previous || r.b?.selected || r.b?.previous));
  const stat = (row, summary) => summary.count ? (row ? signedNumber(row.selected - row.previous) : '0') : '—';
  return <section className="cohort-parties">
    <h3>Party changes across groups</h3>
    <p className="hint">Net seats gained/lost and aggregate vote share movement. Vote shares are weighted by recorded valid votes; incomplete totals are omitted.</p>
    <div className="compare-table-wrap"><table><caption className="sr-only">Net seat changes and share changes by cohort</caption>
      <thead><tr><th scope="col">Party</th><th scope="col">Group A seats</th><th scope="col">A share (pp)</th><th scope="col">Group B seats</th><th scope="col">B share (pp)</th></tr></thead>
      <tbody>{visible.map(row => <tr key={row.party}><th scope="row">{row.party}</th>
        <td>{stat(row.a, a)}</td><td>{pp(row.a?.shareDelta)}</td><td>{stat(row.b, b)}</td><td>{pp(row.b?.shareDelta)}</td></tr>)}</tbody>
    </table></div>
    {visible.length !== rows.length && <button type="button" className="link" onClick={() => setAll(true)}>Show all {rows.length} parties</button>}
    {all && <button type="button" className="link" onClick={() => setAll(false)}>Show seat-winning parties</button>}
  </section>;
}

export default function CohortPanel({ election, baseline, pairs, release }) {
  const [a, setA] = useState(() => initial('Changed seats', 'changed'));
  const [b, setB] = useState(() => initial('Seats held', 'held'));
  const facets = useMemo(() => ({
    countries: list(pairs.map(p => p.current.country)), regions: list(pairs.map(p => regionName(p.current))),
    winners: list(pairs.map(p => canonicalPartyName(p.current.partyGroup))),
    baselineWinners: list(pairs.map(p => canonicalPartyName(p.previous.partyGroup))),
  }), [pairs]);
  const ids = useMemo(() => new Set(pairs.map(p => p.current.id)), [pairs]);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const payload = useMemo(() => ({ electionId: election.id, baselineId: baseline.id,
    releaseId: release?.releaseId, hash: release?.contentHash, a: toDefinition(a), b: toDefinition(b) }),
    [election, baseline, release, a, b]);
  const requestKey = JSON.stringify(payload);
  const report = result?.key === requestKey ? result.report : null;
  const validRelease = Boolean(release?.releaseId && release?.contentHash);
  const post = (format) => fetch('/api/research/cohorts', { method: 'POST', credentials: 'same-origin',
    cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, format }) });
  const failure = (err) => err.status === 401 ? 'Sign in to run professional cohort analysis.' :
    err.status === 403 ? 'Custom cohort analysis requires Research Pro, an institutional licence or a pilot grant.' :
      err.status === 400 ? 'Check the group names, numeric ranges and that the elections use the same boundaries.' :
        'Cohort analysis is not available on this deployment.';
  async function run() {
    setError(''); setBusy('run'); setResult(null);
    try { const body = await readJsonResponse(await post('summary')); setResult({ key: requestKey, report: body.report }); }
    catch (err) { setError(failure(err)); } finally { setBusy(''); }
  }
  async function exportRows() {
    setError(''); setBusy('export');
    try {
      const response = await post('csv');
      if (!response.ok) await readJsonResponse(response);
      if (!response.headers.get('content-type')?.startsWith('text/csv')) throw new Error('unexpected_export');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = 'gennytracks-cohort-membership.csv';
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    } catch (err) { setError(failure(err)); } finally { setBusy(''); }
  }
  const save=async(title,id)=>{
    const r=await readJsonResponse(await fetch('/api/research/cohorts',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,format:'summary',saveName:title,...(id?{saveId:id}:{})})}));setResult({key:requestKey,report:r.report});return r.saved;
  };
  const restoreDefinition=({ids,minTurnout,maxTurnout,maxMargin,...rest})=>({...rest,codeText:ids.join(', '),minTurnout:minTurnout==null?'':String(minTurnout*100),maxTurnout:maxTurnout==null?'':String(maxTurnout*100),maxMargin:maxMargin==null?'':String(maxMargin)});
  const restore=item=>{setA(restoreDefinition(item.inputs.a));setB(restoreDefinition(item.inputs.b));setResult(null);};
  return <section className="cohort-panel" aria-label="Custom cohort comparison">
    <div className="between"><h2><Users size={19} /> Compare custom seat groups</h2>
      <button type="button" className="btn" disabled={!report || !!busy} onClick={exportRows}><Download />Export cohort CSV</button></div>
    <p className="hint">Compare independently defined sets of constituencies across {pairs.length} matched seats throughout the UK, not just the area selected above. Filters combine within each group; missing values do not qualify for a numeric filter.</p>
    <div className="cohort-grid">
      <CohortEditor label="Group A" value={a} update={setA} facets={facets} availableIds={ids} />
      <CohortEditor label="Group B" value={b} update={setB} facets={facets} availableIds={ids} />
    </div>
    <button type="button" className="btn primary" disabled={!validRelease || !!busy} onClick={run}>{busy === 'run' ? 'Calculating…' : 'Run comparison'}</button>
    <ExperimentShelf kind="cohort" reportReady={!!report&&!busy} save={save} onLoad={restore} compatible={item=>item.inputs.electionId===election.id&&item.inputs.baselineId===baseline.id} releaseId={release?.releaseId} hash={release?.contentHash}/>
    {!report && result && <p className="hint">Group definitions changed. Run the comparison to update results and export.</p>}
    {error && <p role="alert" className="boundary-warning">{error} <a href="?view=access">Account and access</a></p>}
    {report && <>
      {report.overlap > 0 && <p className="boundary-warning" role="status">{report.overlap} seats belong to both groups. These comparisons are descriptive, not mutually exclusive.</p>}
      <div className="cohort-grid">
        <section className="cohort-result"><h3>{report.a.definition.name}</h3><Summary summary={report.a.summary} /></section>
        <section className="cohort-result"><h3>{report.b.definition.name}</h3><Summary summary={report.b.summary} /></section>
      </div>
      <PartyRows a={report.a.summary} b={report.b.summary} />
      <p className="hint">Matched boundaries: {election.boundaryLabel || election.boundarySetId}. {baseline.isNotional || election.isNotional ? 'Notional results estimate past votes by party; they are not declared outcomes.' : 'Both snapshots contain declared outcomes.'} {release?.releaseId ? 'Release ' + release.releaseId : 'No verified release.'} Export contains the exact group definitions, seat memberships and source references.</p>
    </>}
  </section>;
}
