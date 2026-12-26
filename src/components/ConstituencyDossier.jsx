import React, { useMemo, useState } from 'react';
import { ResearchSession } from '../lib/research-session';
import { downloadCsvRows, publicResearchUrl } from '../lib/share';
import { CONSTITUENCY_DOSSIER_METHOD_VERSION, makeConstituencyDossier, makeConstituencyDossierCsv } from '../lib/constituency-dossier.mjs';

const number = (value) => Number.isFinite(value) ? new Intl.NumberFormat('en-GB').format(value) : 'Not reported';
const percentage = (value) => Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : 'Not reported';

function sourceFor(replay, descriptor) {
  return replay?.manifest?.sources?.find((source) => source.id === descriptor?.sourceId) || null;
}

function ResultFacts({ label, row }) {
  return <section className="dossier-result" aria-label={label}>
    <h4>{label}</h4>
    <p><strong>Leading party:</strong> {row.partyGroup || row.party || 'Not reported'}</p>
    <dl className="dossier-facts">
      <div><dt>Majority</dt><dd>{number(row.majority)} votes</dd></div>
      <div><dt>Winner&rsquo;s share</dt><dd>{percentage(row.winnerShare)}</dd></div>
      <div><dt>Turnout</dt><dd>{percentage(row.turnout)}</dd></div>
      <div><dt>Electorate</dt><dd>{number(row.electorate)}</dd></div>
      <div><dt>Valid votes</dt><dd>{number(row.validVotes)}</dd></div>
    </dl>
  </section>;
}

export default function ConstituencyDossier({ seat, replay, onOpenCurrentSeat = () => {}, onOpenCompare = () => {} }) {
  const { privateMode } = React.useContext(ResearchSession);
  const [message, setMessage] = useState('');
  const dossier = useMemo(() => {
    if (replay?.status !== 'ready' || !replay.data) return null;
    return makeConstituencyDossier({
      seatId: seat?.id,
      seatBoundarySetId: seat?.boundarySetId,
      declaredDescriptor: replay.data.election,
      declaredRows: replay.data.seats,
      notionalDescriptor: replay.data.comparison,
      notionalRows: replay.data.comparisonSeats,
    });
  }, [seat?.id, seat?.boundarySetId, replay]);

  const declaredSource = sourceFor(replay?.data, replay?.data?.election);
  const notionalSource = sourceFor(replay?.data, replay?.data?.comparison);
  const exportCsv = () => {
    const csv = makeConstituencyDossierCsv({ dossier, seat, release: replay.data.release,
      declaredDescriptor: replay.data.election, notionalDescriptor: replay.data.comparison,
      declaredSource, notionalSource });
    downloadCsvRows(`gennytracks-seat-dossier-${seat.id}.csv`, csv.headers, csv.rows);
    setMessage('Sourced dossier CSV downloaded with the exact data-release and method pins.');
  };
  const copyReplayLink = async () => {
    if (typeof window === 'undefined') return;
    const url = new URL(publicResearchUrl());
    const isPinnedSeatLink = url.searchParams.get('view') === 'seat'
      && url.searchParams.get('seat') === seat.id
      && url.searchParams.get('dataRelease') === replay?.data?.release?.releaseId
      && url.searchParams.get('dataHash') === replay?.data?.release?.contentHash;
    if (!isPinnedSeatLink) {
      setMessage('The address has not finished recording this seat and release pin. Wait a moment, then copy the address bar.');
      return;
    }
    try {
      await window.navigator.clipboard.writeText(url.href);
      setMessage('Pinned seat replay link copied. It opens this seat with the same verified archived release.');
    } catch {
      setMessage('Clipboard access is unavailable. The address bar contains the pinned seat replay link.');
    }
  };

  return <details className="comparison-sources seat-evidence-dossier">
    <summary>2019 notional → 2024 constituency evidence</summary>
    <p>Evidence-led comparison of the published 2019 notional estimate and the declared 2024 result, on the same 2024 constituency boundaries. This is historical evidence, not a forecast.</p>
    {replay?.status === 'loading' || replay?.status === 'idle' ? <p role="status">Verifying the pinned result release and source files…</p> : null}
    {replay?.status && !['ready', 'loading', 'idle'].includes(replay.status) ? <p className="boundary-warning" role="status">
      {replay.message || 'The archived evidence is unavailable or failed verification. No current-data substitute is shown.'}
    </p> : null}
    {dossier?.status === 'invalid-release' && <p className="boundary-warning" role="status">The archived election descriptors do not identify a declared 2024 result and a published notional comparison. No pairing was made.</p>}
    {dossier?.status === 'boundary-mismatch' && <>
      <p className="boundary-warning" role="status">This seat page does not have a verified match on the dossier&rsquo;s common 2024 boundaries. The results are not compared.</p>
      <button type="button" className="link" onClick={() => onOpenCurrentSeat(seat?.id)}>Open this seat on 2024 boundaries</button>
    </>}
    {dossier?.status === 'missing-result' && <p className="boundary-warning" role="status">
      {dossier.declaredFound ? '' : 'The declared 2024 source has no row for this seat code. '}
      {dossier.notionalFound ? '' : 'The published notional source has no row for this seat code. '}
      Missing source rows remain missing; they are not treated as zero.
    </p>}
    {dossier?.status === 'ready' && <>
      <p><strong>{seat.name}</strong> · {seat.gss || seat.id} · boundary set {dossier.boundarySetId}</p>
      <div className="dossier-results">
        <ResultFacts label="2024 declared result" row={dossier.declared} />
        <ResultFacts label="2019 published notional estimate" row={dossier.notional} />
      </div>
      <div className="dossier-change-summary" aria-label="Same-boundary comparison summary">
        <p><strong>Leading party:</strong> {dossier.notionalWinner || 'Not reported'} in the 2019 published notional source → {dossier.declaredWinner || 'Not reported'} in the 2024 declared result. {dossier.winnerPartyChanged === null ? 'Change is not reported.' : dossier.winnerPartyChanged ? 'The leading party differs between the two source tables.' : 'The same party leads both source tables.'}</p>
        <p><strong>Majority difference:</strong> {Number.isFinite(dossier.majorityDifference) ? `${dossier.majorityDifference > 0 ? '+' : ''}${number(dossier.majorityDifference)} votes` : 'Not reported'} (2024 declared majority minus 2019 published notional majority; this is not a swing estimate).</p>
      </div>
      <h4>Declared 2024 candidates</h4>
      {Array.isArray(dossier.declared.candidates) && dossier.declared.candidates.length > 0 ? <div className="compare-table-wrap">
        <table className="compare-table dossier-table">
          <caption>Candidate names and votes from the declared 2024 constituency result.</caption>
          <thead><tr><th scope="col">Candidate</th><th scope="col">Party</th><th scope="col">Votes</th><th scope="col">Share</th></tr></thead>
          <tbody>{dossier.declared.candidates.map((candidate, index) => <tr key={`${candidate.name || 'candidate'}-${index}`}>
            <th scope="row">{candidate.name || 'Name not reported'}</th><td>{candidate.party || candidate.partyGroup || 'Party not reported'}</td>
            <td className="num">{number(candidate.votes)}</td><td className="num">{percentage(candidate.share)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="hint">Candidate-level 2024 results are not reported for this seat.</p>}
      <p className="note">The 2019 figures are a published notional model, not declared 2019 constituency results or candidate-level votes. A missing number is shown as “Not reported”.</p>
      <h4>Party vote totals</h4>
      {!dossier.partyRows.length ? <p className="hint">Party vote totals are not available in both released source rows.</p> : <div className="compare-table-wrap">
        <table className="compare-table dossier-table">
          <caption>Exact party labels from each source row; a change is shown only when both vote totals are reported.</caption>
          <thead><tr><th scope="col">Party label</th><th scope="col">2024 declared votes</th><th scope="col">2019 notional votes</th><th scope="col">Difference</th></tr></thead>
          <tbody>{dossier.partyRows.map((row) => <tr key={row.party}>
            <th scope="row">{row.party}</th>
            <td className="num">{number(row.declaredVotes)}</td>
            <td className="num">{number(row.notionalVotes)}</td>
            <td className="num">{Number.isFinite(row.change) ? `${row.change > 0 ? '+' : ''}${number(row.change)}` : 'Not comparable'}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      <p className="note">Source: {declaredSource?.name || replay.data.election.sourceName || '2024 declared results'}{declaredSource?.url && <> — <a href={declaredSource.url} target="_blank" rel="noreferrer">open source</a></>}{declaredSource?.license || replay.data.election.sourceLicense ? `; ${declaredSource?.license || replay.data.election.sourceLicense}` : ''}.</p>
      <p className="note">Source: {notionalSource?.name || replay.data.comparison.sourceName || 'published 2019 notional results'}{notionalSource?.url && <> — <a href={notionalSource.url} target="_blank" rel="noreferrer">open source</a></>}{notionalSource?.license || replay.data.comparison.sourceLicense ? `; ${notionalSource?.license || replay.data.comparison.sourceLicense}` : ''}.</p>
      <p className="note">Verified release {replay.data.release.releaseId}; SHA-256 {replay.data.release.contentHash}. Release files were loaded through the existing archived replay verifier.</p>
      <p className="note">Dossier method {CONSTITUENCY_DOSSIER_METHOD_VERSION}: exact constituency code and boundary-set match; party differences only for identical labels present in both sources; no imputation.</p>
      <div className="discovery-actions">
        <button type="button" className="secondary-action" onClick={exportCsv}>Download sourced dossier CSV</button>
        {!privateMode && <button type="button" className="secondary-action" onClick={copyReplayLink}>Copy pinned seat replay link</button>}
      </div>
      {message && <p className="note" role="status">{message}</p>}
      <button type="button" className="primary-action" onClick={onOpenCompare}>Open Compare with this seat selected</button>
    </>}
  </details>;
}
