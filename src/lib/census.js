import { num, pct } from './analysis';
import { partyShare } from './explorer';

export function median(values) {
  const n = values.length;
  if (!n) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2;
}

export function censusValue(metric, x) {
  return metric.unit === 'people' ? num(x) : pct(x);
}

export function censusSeries(metric, seats) {
  if (!metric) return [];
  return seats.map((seat) => ({ x: seat.census?.[metric.seatKey], seat })).filter((p) => Number.isFinite(p.x));
}

// Map colour endpoints deliberately saturate. Use the full observed range
// for the histogram, including both extrema, even in a one-seat selection.
export function histogram(points, people = false) {
  if (!points.length) return [];
  const scale = people ? 1 : 100;
  const values = points.map(({ x }) => x * scale);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const raw = Math.max((high - low) / 10, people ? 1 : 0.1);
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((v) => v * size)
    .find((v) => v >= raw && (!people || Number.isInteger(v)));
  const start = Math.floor(low / step + 1e-10);
  const count = Math.max(1, Math.ceil(high / step - 1e-10) - start);
  const edge = (i) => +(((start + i) * step) / scale).toFixed(8);
  const bins = Array.from({ length: count }, (_, i) => ({
    lower: edge(i), upper: edge(i + 1), last: i === count - 1, points: [],
  }));
  for (const point of points) {
    const bin = bins.find((b) => point.x < b.upper || b.last);
    bin.points.push(point);
  }
  return bins;
}

export const RESULT_MEASURES = [
  { key: 'turnout', label: 'Turnout' }, { key: 'winnerShare', label: 'Winning share' },
  { key: 'majorityShare', label: 'Majority as a share of votes' },
];

export function resultMeasures(parties) {
  return [...RESULT_MEASURES, ...parties.filter((row) => row.votes > 0)
    .map(({ party }) => ({ key: 'share:' + party, label: party + ' vote share', party }))];
}

export function pairedSeries(points, result) {
  if (!result) return points;
  return points.map((p) => ({ ...p, y: result.party ? partyShare(p.seat, result.party) : p.seat[result.key] }))
    .filter((p) => Number.isFinite(p.y));
}

// Each constituency contributes one observation. Never impute a zero for a
// missing census field, unknown result or party that didn't contest the seat.
export function linearFit(points) {
  if (points.length < 3) return null;
  const meanX = points.reduce((s, p) => s + p.x, 0) / points.length;
  const meanY = points.reduce((s, p) => s + p.y, 0) / points.length;
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (const p of points) {
    xy += (p.x - meanX) * (p.y - meanY);
    xx += (p.x - meanX) ** 2;
    yy += (p.y - meanY) ** 2;
  }
  if (!xx || !yy) return null;
  const slope = xy / xx;
  return { r: xy / Math.sqrt(xx * yy), at: (x) => meanY + slope * (x - meanX) };
}
