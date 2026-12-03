import React, { useMemo } from 'react';
import {
  ELECTION_LAB_ASSUMPTIONS,
  ELECTION_LAB_MODEL_VERSION,
  ELECTION_LAB_RELEASE_ID,
  compare2019NotionalWith2024,
  modelFixedVoteDhondt,
} from '../lib/election-lab.mjs';
import './ElectionLab.css';

const integer = (value) => Number(value).toLocaleString('en-GB');
const percent = (share) => Number.isFinite(share) ? `${(share * 100).toFixed(1)}%` : 'Not reported';
const delta = (value) => `${value > 0 ? '+' : ''}${integer(value)}`;

function checkedData(data) {
  const manifest = data?.manifest;
  const declared = data?.declared;
  const notional = data?.notional;
  const geometry = data?.geometry;
  if (!manifest || !declared || !notional || !geometry) return 'The frozen release is incomplete.';
  if (manifest.releaseId !== ELECTION_LAB_RELEASE_ID || manifest.modelVersion !== ELECTION_LAB_MODEL_VERSION) {
    return 'This page needs a different frozen data release or model version than the one pinned in the share link.';
  }
  if (declared.electionId !== '2024' || notional.electionId !== '2019-notional-2024'
    || declared.results?.length !== 650 || notional.results?.length !== 650
    || geometry.type !== 'FeatureCollection' || geometry.features?.length !== 650) {
    return 'The release must contain 650 declared 2024 rows, 650 published 2019 notional rows, and 650 2024 boundaries.';
  }
  const ids = new Set(declared.results.map((seat) => seat.id));
  const notionalIds = new Set(notional.results.map((seat) => seat.id));
  const featureIds = new Set(geometry.features.map((feature) => feature.properties?.id));
  if (ids.size !== 650 || notionalIds.size !== 650 || featureIds.size !== 650
    || notional.results.some((seat) => !ids.has(seat.id))
    || geometry.features.some((feature) => !ids.has(feature.properties?.id))) {
    return 'The notional results or 2024 geometry do not match the frozen 2024 constituency codes.';
  }
  return null;
}

function RegionalTable({ model, region }) {
  if (region === 'UK') {
    return (
      <div className="lab-table-wrap">
        <table className="lab-table lab-region-table">
          <caption>2024 seats allocated region by region with fixed votes and the D’Hondt rule</caption>
          <thead><tr><th scope="col">Electoral region</th><th scope="col" className="num">Seats</th><th scope="col" className="num">Valid votes</th><th scope="col" className="num">Seats allocated</th></tr></thead>
          <tbody>{model.regions.map((row) => (
            <tr key={row.name}><th scope="row">{row.name}</th><td className="num">{integer(row.seats)}</td><td className="num">{integer(row.validVotes)}</td><td className="num">{integer(row.allocatedSeats)}</td></tr>
          ))}</tbody>
          <tfoot><tr><th scope="row">United Kingdom</th><td className="num">{integer(model.totalSeats)}</td><td className="num">{integer(model.totalValidVotes)}</td><td className="num">{integer(model.totalAllocatedSeats)}</td></tr></tfoot>
        </table>
      </div>
    );
  }

  const selected = model.regions.find((item) => item.name === region);
  if (!selected) return <p className="lab-note" role="status">Choose one of the 12 frozen regions.</p>;
  return (
    <div className="lab-table-wrap">
      <table className="lab-table lab-allocation-table">
        <caption>{selected.name}: each list’s fixed 2024 votes and regional D’Hondt allocation</caption>
        <thead><tr><th scope="col">Party list or independent candidate</th><th scope="col" className="num">Fixed votes</th><th scope="col" className="num">Vote share</th><th scope="col" className="num">D’Hondt seats</th></tr></thead>
        <tbody>{selected.allocations.map((list) => (
          <tr key={list.id}>
            <th scope="row">{list.label}</th>
            <td className="num">{integer(list.votes)}</td>
            <td className="num">{percent(list.voteShare)}</td>
            <td className="num">{integer(list.seats)}</td>
          </tr>
        ))}</tbody>
        <tfoot><tr><th scope="row">Region total</th><td className="num">{integer(selected.validVotes)}</td><td className="num">100.0%</td><td className="num">{integer(selected.allocatedSeats)} / {integer(selected.seats)}</td></tr></tfoot>
      </table>
    </div>
  );
}

export default function ElectionLab({ data, status = 'loading', error, state = {}, onStateChange = () => {} }) {
  const integrityError = useMemo(() => checkedData(data), [data]);
  const model = useMemo(() => {
    if (integrityError || !data?.declared?.results) return null;
    try { return modelFixedVoteDhondt(data.declared.results); } catch (cause) { return { error: cause.message }; }
  }, [data, integrityError]);
  const bridge = useMemo(() => {
    if (integrityError || !data?.notional || !data?.declared) return [];
    try { return compare2019NotionalWith2024(data.notional, data.declared); } catch { return []; }
  }, [data, integrityError]);

  if (status === 'loading' || status === 'idle') return <p className="lab-loading" role="status">Loading the frozen Election Lab data release.</p>;
  if (status === 'error') return <p className="lab-error" role="alert">The Election Lab data could not be loaded: {error?.message || 'network error'}.</p>;
  if (integrityError || model?.error) return <p className="lab-error" role="alert">Election Lab data check failed: {integrityError || model?.error}</p>;

  const { manifest } = data;
  const region = state.region === 'UK' || model.regions.some((item) => item.name === state.region) ? (state.region || 'UK') : 'UK';
  const selectedRegion = region === 'UK' ? null : model.regions.find((item) => item.name === region);
  const dataComparison = manifest.reconciliation;
  const pinIsCurrent = state.releaseId === manifest.releaseId
    && state.modelVersion === manifest.modelVersion
    && state.assumptionSetId === manifest.method.id;

  return (
    <section className="election-lab" aria-labelledby="election-lab-title">
      <p className="lab-eyebrow">University teaching · newsroom reference</p>
      <h2 id="election-lab-title">2024 FPTP and a regional list counterfactual</h2>
      <p className="lab-lede">Explore how the published 2024 vote totals allocate under regional D’Hondt. Votes stay fixed inside each constituency; this is an illustrative counterfactual, not an election result.</p>

      {!pinIsCurrent && (
        <div className="lab-error" role="alert">
          <p>This shared view is pinned to a different data release, model, or assumption set. The current v1 results are hidden to avoid silently changing the analysis.</p>
          <button type="button" className="lab-secondary-action" onClick={() => onStateChange({ releaseId: manifest.releaseId, modelVersion: manifest.modelVersion, assumptionSetId: manifest.method.id, region: 'UK' })}>Open the available v1 model</button>
        </div>
      )}

      {pinIsCurrent && <>
        <nav className="lab-quick-links" aria-label="Election Lab sections">
          <a href="#lab-seat-counterfactual">2024 seat counterfactual</a>
          <a href="#lab-region-detail">Regional allocations</a>
          <a href="#lab-2019-bridge">2019 to 2024 bridge</a>
          <a href="#lab-method">Method and sources</a>
        </nav>

        <section className="lab-section" id="lab-seat-counterfactual" aria-labelledby="lab-seat-heading">
          <h3 id="lab-seat-heading">2024 declared result and fixed-vote seats</h3>
          <div className="lab-summary" aria-label="Data release reconciliation">
            <div><strong>{integer(dataComparison.declared2024.seatCount)}</strong><span>declared 2024 seats</span></div>
            <div><strong>{integer(dataComparison.declared2024.validVotes)}</strong><span>declared valid votes</span></div>
            <div><strong>{integer(model.totalAllocatedSeats)}</strong><span>regional list seats allocated</span></div>
            <div><strong>{integer(model.regions.length)}</strong><span>regions, including Northern Ireland</span></div>
          </div>
          <div className="lab-table-wrap">
            <table className="lab-table lab-national-table">
              <caption>National party seat totals: declared 2024 first-past-the-post compared with the fixed-vote regional list counterfactual</caption>
              <thead><tr><th scope="col">Party</th><th scope="col" className="num">2024 vote share</th><th scope="col" className="num">FPTP seats</th><th scope="col" className="num">List seats</th><th scope="col" className="num">Seat change</th></tr></thead>
              <tbody>{model.parties.map((party) => (
                <tr key={party.party}>
                  <th scope="row">{party.party}{party.party === 'Independent' ? <small> {party.independentListCount} separate candidate lists</small> : null}</th>
                  <td className="num">{percent(party.voteShare)}</td>
                  <td className="num">{integer(party.fptpSeats)}</td>
                  <td className="num">{integer(party.dhondtSeats)}</td>
                  <td className="num">{delta(party.seatChange)}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr><th scope="row">All seats</th><td className="num">100.0%</td><td className="num">{integer(model.totalSeats)}</td><td className="num">{integer(model.totalAllocatedSeats)}</td><td className="num">—</td></tr></tfoot>
            </table>
          </div>
          <p className="lab-note">The national table groups independent seats for comparison; the allocation keeps each named independent candidate as a separate one-candidate list.</p>
        </section>

        <section className="lab-section" id="lab-region-detail" aria-labelledby="lab-region-heading">
          <h3 id="lab-region-heading">Regional allocations</h3>
          <label className="lab-region-picker">Inspect region
            <select value={region} onChange={(event) => onStateChange({ ...state, region: event.target.value })}>
              <option value="UK">All 12 regions · 650 seats</option>
              {model.regions.map((item) => <option key={item.name} value={item.name}>{item.name} · {integer(item.seats)} seats</option>)}
            </select>
          </label>
          <p className="lab-note">Each region keeps its 2024 seat count. There is no threshold; a small-party vote is counted wherever the source records it.</p>
          <RegionalTable model={model} region={region} />
          {selectedRegion?.name === 'Northern Ireland' && <p className="lab-note">Northern Ireland is a separate 18-seat region in this counterfactual; its votes are not pooled with Great Britain.</p>}
        </section>

        <section className="lab-section" id="lab-2019-bridge" aria-labelledby="lab-bridge-heading">
          <h3 id="lab-bridge-heading">The same-boundary 2019 to 2024 bridge</h3>
          <p className="lab-note">2019 is the published notional result mapped onto the same 650 2024 constituencies. It is modelled party support, not declared 2019 constituency results.</p>
          <div className="lab-table-wrap">
            <table className="lab-table lab-bridge-table">
              <caption>Party votes and seats in the published 2019 notional snapshot and declared 2024 results on 2024 constituency boundaries</caption>
              <thead><tr><th scope="col">Party</th><th scope="col" className="num">2019 notional vote share</th><th scope="col" className="num">2019 notional seats</th><th scope="col" className="num">2024 vote share</th><th scope="col" className="num">2024 declared seats</th><th scope="col" className="num">Seat change</th></tr></thead>
              <tbody>{bridge.map((party) => (
                <tr key={party.party}>
                  <th scope="row">{party.party}</th>
                  <td className="num">{percent(party.notional2019VoteShare)}</td>
                  <td className="num">{integer(party.notional2019Seats)}</td>
                  <td className="num">{percent(party.declared2024VoteShare)}</td>
                  <td className="num">{integer(party.declared2024Seats)}</td>
                  <td className="num">{delta(party.seatChange)}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr><th scope="row">All seats</th><td className="num">100.0%</td><td className="num">650</td><td className="num">100.0%</td><td className="num">650</td><td className="num">—</td></tr></tfoot>
            </table>
          </div>
        </section>

        <details className="lab-method" id="lab-method" open>
          <summary>Method, caveats, release and sources</summary>
          <p><strong>Model:</strong> {manifest.method.name}. The nine English regions, Wales, Scotland and Northern Ireland each allocate their own 2024 seat count. Exact quotient ties use the documented alphabetical list-label rule, then a stable list ID; this deterministic teaching convention is not a statutory countback rule.</p>
          <ul>{ELECTION_LAB_ASSUMPTIONS.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
          <p><strong>2019 data:</strong> {dataComparison.notional2019.seatCount} published notional seat totals share the 2024 boundary set. Invalid-vote totals are available for {integer(dataComparison.notional2019.invalidVoteCoverageSeats)} of 650 notional seats; unavailable values remain unreported and are not treated as zero.</p>
          <p><strong>Release:</strong> {manifest.releaseId} · model {manifest.modelVersion} · v1 generated from source commit {manifest.sourceRepositoryCommit}.</p>
          <ul className="lab-sources">{manifest.sources.map((source) => (
            <li key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.name}</a><span>{source.attribution} · {source.license}</span></li>
          ))}</ul>
          <p>Reuse notes: retain source links, license attribution, and the release ID with any extract; identify modifications. Check each source’s terms before reuse.</p>
        </details>
      </>}
    </section>
  );
}
