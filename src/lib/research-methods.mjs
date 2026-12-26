/** Stable method identifiers included in public links and frozen study snapshots. */
export const RESEARCH_METHODS = Object.freeze({
  comparison: 'same-boundary-comparison-v1',
  newsroomPack: 'sourced-newsroom-pack-v2',
  privateStudy: 'versioned-private-study-v1',
  electionLab: 'regional-dhondt-fixed-votes-v1',
  electionLabSensitivity: 'regional-swing-sensitivity-v1',
  scenario: 'uniform-party-share-shift-v1',
  discovery: 'release-seeded-national-discovery-v2',
  classroom: 'classroom-release-seeded-comparison-v1',
});

// Version of the saved view only. Saving a totals table changes no data or election method.
export const PARTY_TOTALS_STATE = 'party-totals-v1';
