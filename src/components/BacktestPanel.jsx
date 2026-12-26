import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { resultRows } from '../hooks/useData';
import { backtestAllocation, backtestCarryForward, backtestPollToSeats } from '../lib/backtest';
import { PARTY_SCENARIO_METHODS } from '../lib/multi-party-scenario';
import { downloadCsvRows } from '../lib/share';
import { matchesWords, partyInk } from '../lib/explorer';
import { num, pct, pctAdaptive } from '../lib/analysis';
import { PollSource } from './PollingPanel';

const PAIRS = [
  { baseline: '2010', target: '2015', label: '2010 → 2015' },
  { baseline: '2015', target: '2017', label: '2015 → 2017' },
  { baseline: '2017', target: '2019', label: '2017 → 2019' },
  { baseline: '2019-notional-2024', target: '2024', label: '2019 notional → 2024' },
];
const METHODS = [
  ...PARTY_SCENARIO_METHODS.map((m, i) => ({ ...m, name: i === 0 ? 'Uniform change' : 'Calibrated' })),
  { id: 'unchanged', name: 'No change', description: 'Keeps constituency support at the earlier result. Use this as a benchmark for the two allocation methods.' },
];

function runTests(pair, base, target, files, poll, fromPoll) {
  const earlier = resultRows(files?.[pair.baseline]);
  const later = resultRows(files?.[pair.target]);
  if (!earlier || !later || !base || !target) return [];
  return METHODS.map((method) => {
    const config = { geography: 'GB', baselineElection: base, targetElection: target, method: method.id };
    try {
      if (method.id === 'unchanged') return { method, result: backtestCarryForward(earlier, later, { ...config, method: METHODS[0].id }) };
      if (fromPoll && !poll) return { method, error: 'No matching final poll is available.' };
      return { method, result: fromPoll ? backtestPollToSeats(earlier, later, poll, config) : backtestAllocation(earlier, later, config) };
    } catch (e) { return { method, error: e.message }; }
  });
}

function ResultsTable({ runs, chosen, choose }) {
  return <div className="table-wrap">
    <table className="test-runs">
      <caption className="sr-only">GB backtest scores for each projection method</caption>
      <thead><tr><th scope="col">Method</th><th scope="col" className="num">Agreed winner</th>
        <th scope="col" className="num">Close seats</th><th scope="col" className="num">Local share error</th>
        <th scope="col" className="num">Seat error per party</th></tr></thead>
      <tbody>{runs.map(({ method, result, error }) => {
        const s = result?.metrics;
        return <tr key={method.id} className={chosen === method.id ? 'chosen-method' : ''}>
          <th scope="row"><button className="link" onClick={() => choose(method.id)} aria-pressed={chosen === method.id}>{method.name}</button></th>
          {error || !s ? <td colSpan="4">{error || 'No result'}</td> : <>
            <td className="num" data-label="Agreed winner"><b>{pct(s.winnerAccuracy)}</b><small>{s.winnerCorrect} of {s.matchedSeats}</small></td>
            <td className="num" data-label="Close seats"><b>{s.closeSeats ? pct(s.closeWinnerAccuracy) : '—'}</b>
              <small>{s.closeWinnerCorrect} of {s.closeSeats}</small></td>
            <td className="num" data-label="Local share error">{Number.isFinite(s.meanAbsoluteLocalPartyShareError)
              ? (s.meanAbsoluteLocalPartyShareError * 100).toFixed(2) + ' pp' : '—'}</td>
            <td className="num" data-label="Seat error per party">{s.meanAbsolutePartySeatError?.toFixed(2) ?? '—'}</td>
          </>}
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function PartyErrors({ metrics, method }) {
  const [all, setAll] = useState(false);
  const rows = metrics.seatCounts.filter((r) => all || r.projected || r.actual);
  const max = Math.max(1, ...metrics.seatCounts.map((r) => Math.abs(r.error)));
  return <section className="paper party-errors">
    <div className="section-line"><h2>Seat totals by party</h2><span>{method.name}</span></div>
    <table>
      <thead><tr><th scope="col">Party</th><th className="num" scope="col">Model</th>
        <th className="num" scope="col">Actual</th><th className="num" scope="col">Error</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.party}>
        <th scope="row"><div className="party-label"><i className="party-dot" style={{ background: partyInk(r.party) }} />{r.party}</div></th>
        <td className="num">{r.projected}</td><td className="num">{r.actual}</td>
        <td className="num">
          <span className="party-error-track"><i style={{ width: (50 * Math.abs(r.error) / max) + '%',
            left: (50 + 50 * Math.min(0, r.error) / max) + '%', background: r.error < 0 ? '#b36025' : 'var(--accent)' }} /></span>
          {r.error > 0 ? '+' : ''}{r.error}
        </td></tr>)}</tbody>
    </table>
    <p className="hint">{num(metrics.totalAbsolutePartySeatError)} total absolute error across {metrics.parties} parties. A seat gained by one party and lost by another counts twice.</p>
    <button className="link" onClick={() => setAll(!all)}>{all ? 'Hide parties with no seats' : 'Show all ' + metrics.parties + ' parties'}</button>
  </section>;
}

function SeatChecks({ run, pair, onSeat, dataRelease, snapshot }) {
  const [filter, setFilter] = useState('misses');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const { result, method } = run;
  const seats = result.metrics.seatChecks.filter((s) => (filter === 'all' || (filter === 'misses' ? !s.correct : s.gap !== null && s.gap <= .05))
    && (!search || matchesWords([s.name, s.id, s.actualParty, s.predictedParty].join(' '), search)))
    .sort((a, b) => (a.gap ?? 1) - (b.gap ?? 1) || a.name.localeCompare(b.name));
  const end = Math.max(0, Math.ceil(seats.length / 12) - 1);
  const index = Math.min(page, end);
  const download = () => downloadCsvRows('gennytracks-' + pair.target + '-backtest.csv',
    ['baseline', 'target', 'data_release', 'geography', 'test', 'method', 'poll', 'poll_snapshot', 'poll_source',
      'seat_id', 'constituency', 'model_winner', 'actual_winner', 'actual_margin_pp', 'winner_agreement', 'baseline_source', 'result_source'],
    seats.map((s) => [pair.baseline, pair.target, dataRelease, 'GB', result.kind, method.id, result.poll?.id,
      result.poll ? snapshot : '', result.poll?.sourceUrl, s.id, s.name, s.predictedParty, s.actualParty,
      s.gap === null ? '' : (s.gap * 100).toFixed(4), s.correct, result.baselineElection.sourceUrl, result.targetElection.sourceUrl]));
  return <section className="paper seat-checks">
    <div className="section-line"><h2>Constituency checks</h2>
      <button className="btn" disabled={!seats.length} onClick={download}><Download />Export {seats.length} seats</button>
    </div>
    <div className="check-controls">
      <select aria-label="Filter seat checks" value={filter} onChange={(e) => { setPage(0); setFilter(e.target.value); }}>
        <option value="misses">Wrong winner</option><option value="close">Close seats</option><option value="all">All matched seats</option>
      </select>
      <input type="search" value={search} placeholder="Seat or party" aria-label="Find a seat or party" onChange={(e) => { setPage(0); setSearch(e.target.value); }} />
    </div>
    {seats.length ? <><table>
      <thead><tr><th scope="col">Constituency</th><th scope="col">Model</th><th scope="col">Actual</th><th scope="col" className="num">Margin</th></tr></thead>
      <tbody>{seats.slice(12 * index, 12 * (index + 1)).map((s) => <tr key={s.id}>
        <th scope="row"><button className="link" onClick={() => onSeat(s.id, pair.target)}>{s.name}</button></th>
        <td data-label="Model">{s.predictedParty}</td><td data-label="Actual">{s.actualParty}</td>
        <td data-label="Margin" className="num">{s.gap === null ? '—' : pctAdaptive(s.gap)}</td>
      </tr>)}</tbody>
    </table>
    {end > 0 && <div className="comparison-pagination">
      <button className="btn" onClick={() => setPage(index - 1)} disabled={!index} aria-label="Previous checks"><ChevronLeft /></button>
      <span>{index + 1} of {end + 1}</span>
      <button className="btn" onClick={() => setPage(index + 1)} disabled={index === end} aria-label="Next checks"><ChevronRight /></button>
    </div>}</> : <p className="hint">No seats match those filters.</p>}
  </section>;
}

export default function BacktestPanel({ elections, files, polls, options, update, onSeat, dataRelease }) {
  const pair = PAIRS.find((p) => p.target === options.testYear) ?? PAIRS.at(-1);
  const fromPoll = options.testInput === 'poll';
  const base = elections.find((e) => e.id === pair.baseline);
  const target = elections.find((e) => e.id === pair.target);
  const poll = polls?.polls?.find((p) => p.backtest?.targetElectionId === pair.target && p.backtest.baselineElectionId === pair.baseline);
  const runs = useMemo(() => runTests(pair, base, target, files, poll, fromPoll), [pair, base, target, files, poll, fromPoll]);
  const selected = runs.find(({ method }) => method.id === options.testMethod) || runs[0];
  const result = selected?.result;
  const key = [pair.target, fromPoll, selected?.method.id].join('-');
  return <div className="analysis-stack">
    <div className="paper analysis-options">
      <label>Election pair<select value={pair.target} onChange={(e) => update({ testYear: e.target.value })}>
        {PAIRS.map((p) => <option key={p.target} value={p.target}>{p.label}</option>)}
      </select></label>
      <label>Input to model<select value={fromPoll ? 'poll' : 'national'} onChange={(e) => update({ testInput: e.target.value })}>
        <option value="national">Actual GB vote shares · hindsight</option>
        <option value="poll">Final Ipsos poll · historical</option>
      </select></label>
      <label>Method to inspect<select value={selected?.method.id} onChange={(e) => update({ testMethod: e.target.value })}>
        {METHODS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select></label>
    </div>
    {!selected ? <p className="boundary-warning" role="alert">This pair has no matching election data.</p> : <>
      <div className="paper analysis-split">
        <section>
          <div className="section-line"><h2>Agreement with the {pair.target} result</h2>
            <span className="hint">{runs.find((r) => r.result)?.result.metrics.matchedSeats} matched GB seats</span>
          </div>
          <ResultsTable runs={runs} chosen={selected.method.id} choose={(testMethod) => update({ testMethod })} />
          <p className="hint">Close seats have an actual margin of five percentage points or less. Great Britain excludes Northern Ireland.</p>
          <details><summary>What do the scores mean?</summary>
            <div className="method-info">
              <p>Agreement counts constituencies where the model and result have the same winning party. It measures past performance and gives no probability of winning a future election.</p>
              <p>Local share error is the mean absolute error in percentage points across every party and seat, including zero shares. Seat error per party is the mean absolute difference in seat totals. Small parties affect both averages.</p>
              <p>All methods use the earlier ballot and fixed valid-vote totals. They cannot account for new candidates, turnout changes or tactical voting.</p>
            </div>
          </details>
        </section>
        <aside><h3>{fromPoll ? 'Using a final poll' : 'Using the known result'}</h3>
          <p>{fromPoll ? 'Each election uses a single Ipsos GB poll. A poll published on election day may not have been available before voting began.'
            : 'The two allocation methods use the eventual GB vote shares. This tests how well they distribute known support between seats.'}</p>
          {pair.target === '2024' && <p className="hint">The 2019 baseline is a modelled estimate on 2024 boundaries.</p>}
          <p className="hint">Results · {[base, target].map((e, index) => <React.Fragment key={e.id}>{index ? ' · ' : ''}
            <a href={e.sourceUrl} target="_blank" rel="noreferrer">{e.label}</a></React.Fragment>)}</p>
        </aside>
      </div>
      {result ? <>
        <section className="paper run-method">
          <h3>{selected.method.name}</h3>
          <p>{selected.method.description}</p>
          {result.poll && <details><summary>Poll source and assumptions</summary>
            <PollSource poll={result.poll} provider={polls?.provider} />
            <ul>{result.scenario.assumptions.map((line) => <li key={line}>{line}</li>)}</ul></details>}
          {result.assumptions?.map((line) => <p className="hint" key={line}>{line}</p>)}
        </section>
        <div className="backtest-grid" key={key}>
          <PartyErrors method={selected.method} metrics={result.metrics} />
          <SeatChecks run={selected} pair={pair} onSeat={onSeat} dataRelease={dataRelease} snapshot={polls?.updatedAt} />
        </div>
      </> : <p role="alert" className="boundary-warning">{selected.error}</p>}
    </>}
  </div>;
}
