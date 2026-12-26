import { RESEARCH_METHODS } from './research-methods.mjs';

const UK_NATIONS = Object.freeze(['England', 'Scotland', 'Wales', 'Northern Ireland']);
const text = (value) => value === null || value === undefined || value === '' ? 'Not reported' : String(value);
const margin = (seat) => Number.isFinite(seat?.majority) ? `${Math.round(seat.majority).toLocaleString('en-GB')} votes` : 'Not reported';
const turnout = (seat) => Number.isFinite(seat?.turnout) ? `${(seat.turnout * 100).toFixed(1)}%` : 'Not reported';
const share = (seat) => Number.isFinite(seat?.winnerShare) ? `${(seat.winnerShare * 100).toFixed(2)}%` : 'Not reported';
function winnerCandidate(seat) {
  if (seat?.member) return seat.member;
  const matching = (seat?.candidates || []).filter((candidate) =>
    (candidate.partyGroup || candidate.party) === seat.partyGroup && candidate.name);
  const winner = matching.length === 1 ? matching[0]
    : matching.find((candidate) => Number.isFinite(seat.winnerVotes) && candidate.votes === seat.winnerVotes);
  return winner?.name || 'Not identified in source';
}
const partyVotes = (seat) => Number.isFinite(seat?.winnerVotes) ? Math.round(seat.winnerVotes).toLocaleString('en-GB') : 'Not reported';
const validVotes = (seat) => Number.isFinite(seat?.validVotes) ? Math.round(seat.validVotes).toLocaleString('en-GB') : 'Not reported';

export function selectResearchPairs(pairs = [], selectedIds = []) {
  const selected = new Set(selectedIds);
  return pairs.filter((pair) => selected.has(pair.current.id));
}

export function addResearchPlace(selectedIds = [], id, limit = 5) {
  if (id === null || id === undefined || selectedIds.includes(id) || selectedIds.length >= limit) return selectedIds;
  return [...selectedIds, id];
}

export function removeResearchPlace(selectedIds = [], id) {
  return selectedIds.filter((value) => value !== id);
}

export function makeNewsroomPack({ headline = '', angle = '', verificationNotes = '', question = '', caption = '', altText = '', pairs = [], election, comparison, polls = [], pollingProvider = null, pollingUpdatedAt = null, sourceCatalog = [], manifest = null, researchRelease = null, replayUrl = '' }) {
  const presentCountries = new Set(pairs.map(({ current }) => current?.country).filter(Boolean));
  const selectedNations = UK_NATIONS.filter((country) => presentCountries.has(country));
  const unclassifiedCountries = [...presentCountries].filter((country) => !UK_NATIONS.includes(country)).sort();
  const sources = [election, comparison].filter(Boolean).map((item) => ({
    ...(() => {
      const source = sourceCatalog.find((row) => row.id === item.sourceId) || {};
      return {
        sourceName: item.sourceName || source.name || null,
        url: item.sourceUrl || source.url || null,
        license: item.license || item.sourceLicense || source.license || source.licence || null,
        attribution: source.attribution || null,
      };
    })(),
    label: item.label,
    resultType: item.isNotional ? 'published notional estimate' : 'declared result',
    boundaries: item.boundaryLabel || item.boundarySetId || 'Boundary version not reported',
    caveat: item.caveat || null,
  }));
  const selectedPolls = (polls || []).filter((poll) => poll.backtest?.targetElectionId === election?.id
    && ['GB', 'UK'].includes(poll.geography) && poll.type === 'voting-intention' && !poll.isMrp && poll.method !== 'MRP')
    .sort((a, b) => String(b.publishedDate || '').localeCompare(String(a.publishedDate || '')))
    .slice(0, 3).map((poll) => ({
      pollster: poll.pollster,
      label: poll.label,
      fieldwork: poll.fieldworkStart && poll.fieldworkEnd
        ? `${poll.fieldworkStart} to ${poll.fieldworkEnd}` : text(poll.date),
      published: text(poll.publishedDate),
      geography: poll.geography,
      type: poll.type,
      isMrp: Boolean(poll.isMrp || poll.method === 'MRP' || poll.type === 'mrp'),
      url: poll.sourceUrl || poll.tablesUrl || null,
    }));
  return {
    packageVersion: 'newsroom-brief-v2',
    title: headline.trim() || `${election?.label || 'Election'} compared with ${comparison?.label || 'baseline'}`,
    angle: angle.trim(),
    verificationNotes: verificationNotes.trim(),
    question: question.trim(),
    caption: caption.trim(),
    altText: altText.trim(),
    method: 'The comparison matches constituencies by code within the same boundary set. A change means the winning party label differs. Majority is the reported vote margin over the runner-up. Winner share uses the reported winning votes divided by valid votes. Notional figures estimate historical support by party and do not identify individual candidates.',
    scope: `UK Westminster constituency results. The selected nations: ${selectedNations.length ? selectedNations.join(', ') : 'not reported'}${unclassifiedCountries.length ? `; other country labels: ${unclassifiedCountries.join(', ')}` : ''}. Northern Ireland is part of UK results. Polling context uses national GB or UK voting intention. A GB-only poll excludes Northern Ireland and is not a constituency estimate.`,
    coverage: {
      geography: 'UK Westminster constituency results',
      selectedNations,
      unclassifiedCountries,
      northernIrelandIncluded: selectedNations.includes('Northern Ireland'),
      gbOnlyPollingExcludesNorthernIreland: true,
    },
    sources,
    catalogue: {
      schemaVersion: manifest?.schemaVersion ?? null,
      updatedAt: manifest?.updatedAt ?? null,
      releaseId: researchRelease?.releaseId || null,
      contentHash: researchRelease?.contentHash || null,
    },
    methods: {
      comparison: RESEARCH_METHODS.comparison,
      newsroomPack: RESEARCH_METHODS.newsroomPack,
      scenario: RESEARCH_METHODS.scenario,
      electionLab: RESEARCH_METHODS.electionLab,
    },
    pollingProvider: pollingProvider ? {
      name: pollingProvider.name || null,
      sourceUrl: pollingProvider.sourceUrl || null,
      datasetUrl: pollingProvider.datasetUrl || null,
      license: pollingProvider.license || null,
      attribution: pollingProvider.attribution || null,
      updatedAt: pollingProvider.updatedAt || pollingUpdatedAt || null,
      coverage: pollingProvider.coverage || null,
      methodology: pollingProvider.averagePolicy || null,
    } : null,
    rows: pairs.map(({ current, previous, changed }) => ({
      code: current.gss || current.areaCode || current.id,
      constituency: current.name,
      nation: text(current.country),
      baselineWinner: text(previous.partyGroup),
      selectedWinner: text(current.partyGroup),
      changed: Boolean(changed),
      baselineCandidate: winnerCandidate(previous),
      selectedCandidate: winnerCandidate(current),
      baselinePartyVotes: partyVotes(previous),
      baselineValidVotes: validVotes(previous),
      baselineWinnerShare: share(previous),
      selectedPartyVotes: partyVotes(current),
      selectedValidVotes: validVotes(current),
      selectedWinnerShare: share(current),
      baselineMargin: margin(previous),
      selectedMargin: margin(current),
      baselineTurnout: turnout(previous),
      selectedTurnout: turnout(current),
    })),
    polls: selectedPolls,
    pollingNote: selectedPolls.length
      ? 'These national voting-intention polls are linked to the selected election. Fieldwork and first publication dates are shown separately. GB polls exclude Northern Ireland. They cannot estimate constituency results.'
      : 'No eligible national polling observations linked to this selected election are included in this archive view. Missing polling is not zero. Any GB-only poll excludes Northern Ireland.',
    replayUrl,
  };
}

export function newsroomPackToMarkdown(pack) {
  const rows = pack.rows.map((row) => `| ${row.constituency} (${row.nation || 'Not reported'}; ${row.code}) | ${row.baselineWinner} | ${row.baselineCandidate} | ${row.baselinePartyVotes} / ${row.baselineValidVotes} | ${row.baselineWinnerShare} | ${row.selectedWinner} | ${row.selectedCandidate} | ${row.selectedPartyVotes} / ${row.selectedValidVotes} | ${row.selectedWinnerShare} | ${row.changed ? 'Yes' : 'No'} | ${row.baselineMargin} | ${row.selectedMargin} | ${row.baselineTurnout} | ${row.selectedTurnout} |`).join('\n');
  const sources = pack.sources.map((source) => `- **${source.label}** (${source.resultType}); boundaries: ${source.boundaries}${source.sourceName ? `; publisher: ${source.sourceName}` : ''}${source.license ? `; licence: ${source.license}` : ''}${source.url ? `; [source](${source.url})` : ''}${source.attribution ? `; attribution: ${source.attribution}` : ''}${source.caveat ? `; caveat: ${source.caveat}` : ''}`).join('\n');
  const polls = pack.polls.length ? pack.polls.map((poll) => `- ${poll.pollster}: fieldwork ${poll.fieldwork}; published ${poll.published}; ${poll.geography}; ${poll.isMrp ? 'MRP estimate' : 'voting intention'}${poll.url ? `; [source](${poll.url})` : ''}`).join('\n') : '- No linked observations included.';
  const pollingProvider = pack.pollingProvider
    ? `Archive: ${pack.pollingProvider.name || 'Provider not reported'}; updated ${text(pack.pollingProvider.updatedAt)}${pack.pollingProvider.sourceUrl ? `; [provider](${pack.pollingProvider.sourceUrl})` : ''}${pack.pollingProvider.datasetUrl ? `; [dataset](${pack.pollingProvider.datasetUrl})` : ''}${pack.pollingProvider.license ? `; licence: ${pack.pollingProvider.license}` : ''}${pack.pollingProvider.attribution ? `; attribution: ${pack.pollingProvider.attribution}` : ''}\n\nCoverage: ${text(pack.pollingProvider.coverage)}\n\nMethod: ${text(pack.pollingProvider.methodology)}`
    : 'Polling archive provider metadata unavailable.';
  const release = `Catalogue schema: ${text(pack.catalogue.schemaVersion)}; data release: ${text(pack.catalogue.releaseId)}; content hash: ${text(pack.catalogue.contentHash)}; catalogue updated: ${text(pack.catalogue.updatedAt)}.`;
  const methods = Object.entries(pack.methods || {}).map(([key, value]) => `- ${key}: ${value}`).join('\n');
  return `# ${pack.title}

## Editorial brief · ${pack.packageVersion || 'newsroom-brief-v2'}

**Reporting question:** ${pack.question || 'Add the reporting question.'}

**Angle:** ${pack.angle || 'Add the proposed interpretation to investigate.'}

**Key finding to verify:** ${pack.verificationNotes || 'Record which figures and source rows need checking before publication.'}

**Caption:** ${pack.caption || 'Add a chart caption.'}

**Chart alternative text:** ${pack.altText || 'Describe the main comparison for readers who cannot see the chart.'}

## Scope and method

${pack.scope} ${pack.method}

## Selected constituencies

| Constituency (nation; code) | Baseline winner party | Baseline candidate | Baseline winning-party votes / valid votes | Baseline winner share | Selected winner party | Selected candidate | Selected winning-party votes / valid votes | Selected winner share | Winner changed | Baseline margin | Selected margin | Baseline turnout | Selected turnout |
| --- | --- | --- | ---: | ---: | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
${rows || '| No places selected | | | | | | | | | | | | | |'}

## Election sources and boundaries

${sources || '- Source metadata unavailable.'}

## Polling context

${pack.pollingNote}

${pollingProvider}

${polls}

## Reproducibility

${pack.replayUrl ? 'Exact comparison link ' + pack.replayUrl + '\n\nThe link includes the selected elections, places and data version. Only this downloaded document contains the editorial draft.' : 'No public comparison link is included in this document.'}

${release}

Pinned methods:
${methods || '- Method identifiers unavailable.'}

The release manifest records SHA-256 hashes of every released data file. GennyTracks verifies the selected release before replaying a comparison.
`;
}

export function downloadNewsroomPack(pack) {
  const file = new Blob([newsroomPackToMarkdown(pack)], { type: 'text/markdown;charset=utf-8' });
  const href = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = href;
  const slug = String(pack.title || 'story-brief').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'story-brief';
  link.download = `genny-tracks-${slug}-brief.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}
