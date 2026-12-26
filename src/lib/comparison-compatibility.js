const DEFAULT_PREFERRED_COMPARISON_ID = '2019-notional-2024';

function hasBoundarySetId(election) {
  return typeof election?.boundarySetId === 'string' && election.boundarySetId.trim().length > 0;
}

/** Seat-by-seat comparisons require an explicitly matching boundary set. */
export function isBoundaryCompatible(current, candidate) {
  return hasBoundarySetId(current)
    && hasBoundarySetId(candidate)
    && current.boundarySetId === candidate.boundarySetId;
}

/**
 * Return picker choices annotated with their boundary compatibility. The
 * current election is never offered as its own comparison.
 */
export function filterComparisonChoices(elections, current, compatibleOnly = false) {
  if (!Array.isArray(elections)) return [];

  return elections
    .filter((item) => item?.id && item.id !== current?.id)
    .map((item) => {
      const boundaryCompatible = isBoundaryCompatible(current, item);
      return {
        ...item,
        boundaryCompatible,
        compatibilityLabel: boundaryCompatible
          ? 'Same boundaries'
          : 'Different boundaries · seat changes unavailable',
      };
    })
    .filter((item) => !compatibleOnly || item.boundaryCompatible);
}

/**
 * Keep the selected comparison while it remains visible. If a current-election
 * change or compatible-only filter removes it, prefer a compatible notional
 * baseline, then the nearest earlier result on those boundaries. For the first
 * election on a boundary set the closest later election is the only option.
 */
export function resolveComparisonChoice(elections, current, selectedId, compatibleOnly = false,
  preferredId = DEFAULT_PREFERRED_COMPARISON_ID) {
  const options = filterComparisonChoices(elections, current, compatibleOnly);
  if (options.some((item) => item.id === selectedId)) return selectedId;

  const preferred = options.find((item) => item.id === preferredId && item.boundaryCompatible);
  if (preferred) return preferred.id;

  const closestCompatible = options
    .filter((item) => item.boundaryCompatible)
    .map((item, index) => ({ item, index, year: Number(item.year) }))
    .sort((a, b) => {
      const year = Number(current?.year);
      const rank = (candidate) => {
        if (!Number.isFinite(candidate)) return Infinity;
        if (!Number.isFinite(year)) return -candidate;
        return candidate <= year ? year - candidate : 10000 + candidate - year;
      };
      return rank(a.year) - rank(b.year) || a.index - b.index;
    })[0]?.item;
  if (closestCompatible) return closestCompatible.id;

  return compatibleOnly ? '' : options[0]?.id || '';
}
