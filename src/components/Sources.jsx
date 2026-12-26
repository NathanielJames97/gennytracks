import React, { useState } from 'react';
import { ArrowUpRight, ExternalLink, Search } from 'lucide-react';
import { CopyCitation } from './CopyCitation';
import { electionTitle, matchesWords } from '../lib/explorer';

export default function Sources({ manifest, election, release, openElection }) {
  const [query, setQuery] = useState('');
  const visible = (manifest.sources || []).filter((source) => matchesWords([source.name, source.attribution, source.license,
    source.coverage, source.id].join(' '), query));
  return <div className="sources-body">
    <section>
      <div className="between"><h2>Election datasets</h2><CopyCitation key={election.id} election={election} releaseId={release?.releaseId} label={'Cite ' + election.label} /></div>
      <p>Each row opens the results on the boundaries used for that dataset. Use the 2019 notional estimates to compare constituencies with 2024.</p>
      <div className="table-wrap"><table>
        <thead><tr><th>Election</th><th>Seats</th><th>Boundaries</th><th>Detail</th><th>Source</th></tr></thead>
        <tbody>{[...manifest.elections].reverse().map((item) => <tr key={item.id}>
          <th scope="row"><button className="link" onClick={() => openElection(item.id)}>
            {item.year}{item.isNotional ? ' notional' : ''}<ArrowUpRight /></button></th>
          <td>{item.seats}</td><td>{item.boundaryLabel}</td>
          <td>{item.candidateDataGranularity === 'candidate' ? 'Candidates' : 'Party groups'}
            {item.marginDataAvailable === false && ' · no margins'}</td>
          <td><a href={item.sourceUrl} target="_blank" rel="noreferrer">{item.sourceName}</a></td>
        </tr>)}</tbody>
      </table></div>
      {manifest.elections.map((item) => (item.caveat || item.boundaryCaveat) && <details key={item.id}>
        <summary>{item.label} coverage notes</summary>
        {item.caveat && <p>{item.caveat}</p>}{item.boundaryCaveat && <p>{item.boundaryCaveat}</p>}
      </details>)}
    </section>
    <section><h2>Reading the figures</h2>
      <dl className="definitions">
        <div><dt>Turnout</dt><dd>Valid votes divided by the electorate. For groups of seats, GennyTracks sums both counts before dividing.</dd></div>
        <div><dt>Majority</dt><dd>Votes separating the winner and runner-up. The percentage margin uses valid votes as the denominator.</dd></div>
        <div><dt>Party share</dt><dd>Party votes across the selection divided by all valid votes there. Source spellings are standardised. Grouped “Other” totals stay grouped.</dd></div>
        <div><dt>Changing boundaries</dt><dd>Compare shows seat changes only on matching boundaries. Historical population overlaps help locate related places. They cannot tell us how individual electors voted.</dd></div>
        <div><dt>Census</dt><dd>2021 in England, Wales and Northern Ireland, 2022 in Scotland. Education measures use different national definitions. A dash denotes an unavailable value.</dd></div>
        <div><dt>Scenarios</dt><dd>Illustrations under selected assumptions, with turnout fixed at the baseline. Review polling dates and the method for each model before quoting a result.</dd></div>
      </dl>
    </section>
    <section><h2>Source register</h2>
      <p>Check the attribution and licence for each input before publishing or redistributing it. Account access does not change these terms.</p>
      <p>Contains Parliamentary information licensed under the <a href="https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/" target="_blank" rel="noreferrer">Open Parliament Licence v3.0</a>. ONS digital boundaries are subject to the <a href="https://www.ons.gov.uk/methodology/geography/licences" target="_blank" rel="noreferrer">ONS geography licences</a> and required copyright notices.</p>
      <p>Frozen Election Lab v1 notes are adapted from <a href="https://en.wikipedia.org/w/index.php?title=List_of_MPs_elected_in_the_2024_United_Kingdom_general_election&oldid=1234328213" target="_blank" rel="noreferrer">Wikipedia contributors, 13 July 2024</a>, under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>. <a href={import.meta.env.BASE_URL+'data/lab-releases/v1/ATTRIBUTION.md'}>Archive attribution and changes</a>. New data no longer includes those notes or unverified portraits.</p>
      <label className="search-box"><Search size={18} /><input aria-label="Find a source" placeholder="Find a source or licence" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      {!visible.length && <p role="status">No sources match this search.</p>}
      <ul className="source-register">{visible.map((item) => <li key={item.id}>
        <h3>{/^https?:/.test(item.url) ? <a href={item.url} target="_blank" rel="noreferrer">{item.name}<ExternalLink size={14} /></a> : item.name}</h3>
        <p>{item.coverage}</p><small>{[item.attribution, item.license].filter(Boolean).join(' · ')}</small>
      </li>)}</ul>
      <p className="hint">Neighbouring land from <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a> (public domain).
        Optional street mapping © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</p>
    </section>
    {release && <section className="release-info"><h2>Current data release</h2>
      <p>Compare and Teaching verify the archived inputs against the SHA-256 checksums in the release index.</p>
      <p><a href={import.meta.env.BASE_URL + 'data/research-releases/' + release.releaseId + '.json'} target="_blank" rel="noreferrer">{release.releaseId} <ExternalLink size={14} /></a></p>
      <code>{release.contentHash}</code>
    </section>}
  </div>;
}
