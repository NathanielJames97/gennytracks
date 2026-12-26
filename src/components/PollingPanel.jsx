import React, { useState } from 'react';
import { ArrowRight, CalendarDays, Download, ExternalLink } from 'lucide-react';
import { averagePolls, buildScenarioFromPoll, canonicalPollParty, isMrpPoll, pollDisplayDate } from '../lib/polling';
import { num } from '../lib/analysis';
import { partyInk } from '../lib/explorer';
import { downloadCsvRows } from '../lib/share';

const AREAS = { GB: 'Great Britain', UK: 'United Kingdom', unverified: 'Unverified geography', all: 'All geographies' };
const WINDOWS = [30, 60, 90, 365, 9999];
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function date(value) {
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) ? dateFormat.format(time) : 'Unknown date';
}

function sourceLink(poll, provider) {
  return poll.sourceUrl || poll.providerUrl || provider.datasetUrl;
}

function share(poll, party) {
  const entry = Object.entries(poll?.shares || {}).find(([name]) => canonicalPollParty(name) === party);
  return Number.isFinite(entry?.[1]) ? entry[1] : null;
}
const percent = (value) => Number.isFinite(value) ? value.toFixed(1) + '%' : '—';
const ink = (party) => partyInk(party, party === 'Restore Britain' ? '#7951a8' : undefined);

function exportPolls(polls, average, asOf, provider) {
  const headers = ['snapshot', 'id', 'pollster', 'fieldwork_start', 'fieldwork_end', 'date', 'published', 'geography',
    'type', 'mode', 'commissioner', 'sample', 'population', 'party', 'reported_pct', 'included_in_average',
    'average_pct', 'polls_reporting', 'source', 'notes', 'dataset', 'licence'];
  const rows = polls.flatMap((p) => Object.entries(p.shares || {}).map(([party, value]) => {
    const mean = average?.shares[canonicalPollParty(party)];
    return [asOf, p.id, p.pollster, p.fieldworkStart, p.fieldworkEnd, p.date, p.publishedDate, p.geography,
      p.type, p.mode, p.commissioner, p.sampleSize, p.population, party, value, average?.includedPolls.includes(p) ? 'yes' : 'no',
      mean?.value, mean?.pollCount, sourceLink(p, provider), p.sourceNote, provider.sourceUrl, provider.license];
  }));
  downloadCsvRows('gennytracks-polling-' + asOf + '.csv', headers, rows);
}

export function PollSource({ poll, provider = {} }) {
  return <div className="poll-source">
    <p><strong>{poll.pollster}</strong> · {poll.geography} · {poll.mode || 'Method unknown'}{poll.commissioner && ' · ' + poll.commissioner}</p>
    <p>{poll.fieldworkStart && poll.fieldworkEnd ? 'Fieldwork ' + date(poll.fieldworkStart) + ' – ' + date(poll.fieldworkEnd)
      : 'Poll date ' + date(poll.date)}{poll.publishedDate && ' · published ' + date(poll.publishedDate)}</p>
    <p>{poll.sampleSize ? num(poll.sampleSize) + ' respondents' : 'Sample unavailable'}{poll.population && ' · ' + poll.population}</p>
    <div className="poll-shares">{Object.entries(poll.shares || {}).map(([name, value]) =>
      <span key={name}><i className="party-dot" style={{ background: ink(canonicalPollParty(name)) }} />{name} <strong>{percent(value)}</strong></span>)}</div>
    {poll.sourceNote && <p className="hint">{poll.sourceNote}</p>}
    <p><a href={sourceLink(poll, provider)} target="_blank" rel="noreferrer">{poll.sourceLevel || 'Series source'} <ExternalLink size={13} /></a>
      {poll.tablesUrl && <> · <a href={poll.tablesUrl} target="_blank" rel="noreferrer">Topline tables</a></>}</p>
  </div>;
}

function AverageTable({ average }) {
  const parties = Object.entries(average.shares).sort(([, a], [, b]) => b.value - a.value);
  const max = Math.max(1, ...parties.map(([, row]) => row.value));
  return <div className="table-wrap">
    <table className="poll-means">
      <caption className="sr-only">Average reported vote share and the polling figures behind it</caption>
      <thead><tr><th scope="col">Party</th><th scope="col" className="num">Mean</th>
        {average.includedPolls.map((p) => <th key={p.id} scope="col" className="num">{p.pollster}<small>{date(pollDisplayDate(p))}</small></th>)}
        <th scope="col" className="num">Polls</th>
      </tr></thead>
      <tbody>{parties.map(([party, row]) => <tr key={party}>
        <th scope="row"><div className="party-label"><i className="party-dot" style={{ background: ink(party) }} />{party}</div></th>
        <td className="num"><div className="poll-bar"><i style={{ width: (100 * row.value / max) + '%', background: ink(party) }} /></div>
          <strong>{percent(row.value)}</strong></td>
        {average.includedPolls.map((p) => <td key={p.id} data-pollster={p.pollster} className="num">{percent(share(p, party))}</td>)}
        <td className="num">{row.pollCount}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export default function PollingPanel({ data, scenarioBaseline, onUseScenario, options = {}, update }) {
  const [status, setStatus] = useState('');
  const { polls, updatedAt: asOf, provider = {} } = data;
  const area = Object.hasOwn(AREAS, options.pollArea) ? options.pollArea : 'GB';
  const days = WINDOWS.includes(Number(options.pollDays)) ? Number(options.pollDays) : 30;
  const end = Date.parse(asOf + 'T23:59:59Z');
  const start = days < 9999 ? end - days * 86400000 : -Infinity;
  const records = polls.filter((p) => {
    const time = Date.parse(pollDisplayDate(p));
    return (area === 'all' || area === p.geography) && time > start && time <= end;
  }).sort((a, b) => pollDisplayDate(b).localeCompare(pollDisplayDate(a)));
  const names = [...new Set(records.map((p) => p.pollster))].sort();
  const pollster = names.includes(options.pollster) ? options.pollster : '';
  const visible = records.filter((p) => !pollster || p.pollster === pollster);
  const parties = [...new Set(visible.flatMap((p) => Object.keys(p.shares || {}).map(canonicalPollParty)))].sort();
  const focus = parties.includes(options.pollParty) ? options.pollParty : parties.includes('Labour') ? 'Labour' : parties[0];
  const verified = ['UK', 'GB'].includes(area);
  const average = verified ? averagePolls(polls.filter((p) => !pollster || p.pollster === pollster),
    { geography: area, asOf, windowDays: days }) : null;
  const change = (value) => { update(value); setStatus(''); };
  const usePoll = (poll) => {
    try {
      onUseScenario(buildScenarioFromPoll(poll, scenarioBaseline, { geography: 'GB' }));
    } catch (error) { setStatus(error.message); }
  };
  const useAverage = () => usePoll({
    id: 'average-gb-' + asOf + '-' + days + (pollster ? '-' + pollster : ''),
    pollster: pollster || 'Equal-weight GB descriptive average',
    label: 'latest per pollster · ' + (days === 9999 ? 'all dates' : days + '-day window'),
    date: asOf, geography: 'GB', type: 'voting-intention',
    shares: Object.fromEntries(Object.entries(average.shares).filter(([, r]) => Number.isFinite(r.value)).map(([p, r]) => [p, r.value])),
    sourceUrl: provider.sourceUrl, providerUrl: provider.datasetUrl,
  });
  return <div className="analysis-stack">
    <div className="paper analysis-options">
      <label>Geography<select value={area} onChange={(e) => change({ pollArea: e.target.value, pollster: '' })}>
        {Object.entries(AREAS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select></label>
      <label>Window ending {date(asOf)}<select value={days} onChange={(e) => change({ pollDays: Number(e.target.value), pollster: '' })}>
        {WINDOWS.map((d) => <option key={d} value={d}>{d === 9999 ? 'All dates' : d + ' days'}</option>)}
      </select></label>
      <label>Pollster<select value={pollster} onChange={(e) => change({ pollster: e.target.value })}>
        <option value="">All pollsters</option>{names.map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <button className="btn" disabled={!visible.length} onClick={() => exportPolls(visible, average, asOf, provider)}><Download />Export {visible.length} {visible.length === 1 ? 'poll' : 'polls'}</button>
    </div>
    {status && <p role="alert" className="boundary-warning">{status}</p>}
    {average?.pollsterCount > 0 ? <div className="paper analysis-split">
      <section>
        <div className="section-line"><h2>{area} voting intention</h2><span role="status" className="hint">{average.pollsterCount} of {visible.length} polls included</span></div>
        <AverageTable average={average} />
        <p className="hint">A dash means the poll did not report a figure. The means sum to {percent(average.reportedAverageTotal)}. Rounding and omitted parties can move the total away from 100%.</p>
      </section>
      <aside>
        <h3 className="row"><CalendarDays size={19} />Snapshot of {date(asOf)}</h3>
        <p>Each pollster’s latest voting-intention poll has equal weight. A party’s mean only uses polls that reported it.</p>
        <p>{area === 'GB' ? 'Great Britain excludes Northern Ireland.' : 'The UK includes Northern Ireland.'} MRP models and unverified geographies are excluded from averages.</p>
        <p className="hint">These figures describe a selected sample of published polls. They cannot predict an election result.</p>
        {area === 'GB' ? <button type="button" className="btn primary" disabled={!scenarioBaseline} onClick={useAverage}>Model these shares <ArrowRight /></button>
          : <p className="hint">Choose Great Britain to model a scenario with GB figures.</p>}
        <details className="poll-reasons"><summary>Exclusions across dates and regions ({average.exclusions.length})</summary>
          <ul>{average.exclusions.map(({ poll, reason }) => <li key={poll.id}><b>{poll.pollster}</b> · {date(pollDisplayDate(poll))}<br />{reason}</li>)}</ul>
        </details>
      </aside>
    </div> : <div role="status" className="paper">
      <h2>{verified ? 'No eligible voting-intention polls' : 'Viewing individual observations'}</h2>
      <p>{verified ? 'Select another date window or pollster to calculate a mean.' : 'Averages require a single verified geography. Choose Great Britain or the United Kingdom above.'}</p>
    </div>}
    <section className="paper poll-records">
      <div className="section-line"><div><h2>Polls and sources</h2>
        <p className="hint">Open a poll to check all shares, fieldwork and original source details.</p></div>
        {focus && <label>Track party<select value={focus} onChange={(e) => change({ pollParty: e.target.value })}>
          {parties.map((party) => <option key={party}>{party}</option>)}</select></label>}
      </div>
      {visible.length ? <ul>{visible.map((p) => <li key={p.id}>
        <details>
          <summary><span className="poll-summary"><strong>{p.pollster}</strong>
            <span>{date(pollDisplayDate(p))}</span><span>{p.geography === 'unverified' ? 'Unverified' : p.geography} · {isMrpPoll(p) ? 'MRP' : 'Voting intention'}</span>
            <span>{p.sampleSize ? 'n = ' + num(p.sampleSize) : 'Sample unknown'}</span>
            <span className="poll-value">
              <span className="poll-bar"><i style={{ background: ink(focus), width: (share(p, focus) ?? 0) + '%' }} /></span>
              {percent(share(p, focus))}</span></span></summary>
          <PollSource poll={p} provider={provider} />
          {p.geography === 'GB' && !isMrpPoll(p) && <button type="button" className="btn" disabled={!scenarioBaseline}
            onClick={() => usePoll(p)}>Use this poll in a 2024 scenario <ArrowRight /></button>}
        </details>
      </li>)}</ul> : <p>No polls in this selection.</p>}
      <p className="hint">Adapted from <a href={provider.sourceUrl} target="_blank" rel="noreferrer">{provider.name || 'BritPolls'}</a> ({provider.license}) and linked publishers.
        Dated by fieldwork end where available. <a href="https://www.britishpollingcouncil.org/rules-of-disclosure/" target="_blank" rel="noreferrer">Disclosure rules</a></p>
    </section>
  </div>;
}
