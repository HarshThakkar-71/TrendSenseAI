import type { Txn } from './dataset';

export interface Panel {
  customers: string[];
  months: string[]; // YYYY-MM ascending
  revenue: Float64Array; // customers x months, 0 before the first observed purchase
  quantity: Float64Array;
  firstMonthIndex: Int32Array;
}

/** Customer x month panel. Months before a customer's first purchase are excluded from features
 *  (they are not real zero-demand evidence); months after it are genuine zero-demand months. */
export function buildPanel(txns: Txn[]): Panel {
  const customers = [...new Set(txns.map((t) => t.customer))].sort((a, b) => a.localeCompare(b));
  const months = [...new Set(txns.map((t) => t.month))].sort();
  const ci = new Map(customers.map((c, i) => [c, i]));
  const mi = new Map(months.map((m, i) => [m, i]));

  const n = customers.length;
  const m = months.length;
  const revenue = new Float64Array(n * m);
  const quantity = new Float64Array(n * m);
  const firstMonthIndex = new Int32Array(n).fill(-1);

  for (const t of txns) {
    const i = ci.get(t.customer)!;
    const j = mi.get(t.month)!;
    revenue[i * m + j] += t.revenue;
    quantity[i * m + j] += t.quantity;
    if (firstMonthIndex[i] === -1 || j < firstMonthIndex[i]) firstMonthIndex[i] = j;
  }
  for (let i = 0; i < n; i++) if (firstMonthIndex[i] === -1) firstMonthIndex[i] = 0;

  return { customers, months, revenue, quantity, firstMonthIndex };
}

export const FEATURE_NAMES = [
  'rev_lag1',
  'rev_lag2',
  'rev_lag3',
  'rev_roll3',
  'rev_roll6',
  'rev_momentum',
  'rev_mean',
  'rev_max',
  'qty_lag1',
  'qty_lag2',
  'qty_lag3',
  'qty_roll3',
  'qty_roll6',
  'qty_momentum',
  'qty_mean',
  'recency',
  'tenure',
  'zero_streak',
  'month_of_year',
  'month_sin',
  'month_cos',
] as const;

export const FEATURE_INDEX: Record<string, number> = Object.fromEntries(
  FEATURE_NAMES.map((n, i) => [n, i]),
);

export interface PanelRow {
  customerIndex: number;
  t: number;
  x: number[];
  yRevenue: number;
  yQuantity: number;
}

function monthOfYear(key: string): number {
  return Number(key.slice(5, 7));
}

/**
 * Builds supervised rows: features known at end of month t predict month t+1.
 * Every lag, rolling average and recency value uses only months <= t (no leakage).
 */
export function buildTrainingRows(panel: Panel): PanelRow[] {
  const { customers, months, revenue, quantity, firstMonthIndex } = panel;
  const M = months.length;
  const rows: PanelRow[] = [];

  for (let ci = 0; ci < customers.length; ci++) {
    const first = firstMonthIndex[ci];
    let sumRev = 0;
    let sumQty = 0;
    let maxRev = 0;
    let lastPurchase = -1;
    let zeroStreak = 0;

    for (let t = first; t < M; t++) {
      const r = revenue[ci * M + t];
      const q = quantity[ci * M + t];
      sumRev += r;
      sumQty += q;
      if (r > maxRev) maxRev = r;
      if (r > 0) {
        lastPurchase = t;
        zeroStreak = 0;
      } else {
        zeroStreak++;
      }

      if (t > M - 2) continue; // last month only produces a forecast, not a training target

      const at = (arr: Float64Array, idx: number) => (idx >= first && idx <= t ? arr[ci * M + idx] : 0);
      const lag1 = r;
      const lag2 = at(revenue, t - 1);
      const lag3 = at(revenue, t - 2);
      const q1 = q;
      const q2 = at(quantity, t - 1);
      const q3 = at(quantity, t - 2);

      let r6 = 0;
      for (let k = 0; k < 6; k++) r6 += at(revenue, t - k);
      let q6 = 0;
      for (let k = 0; k < 6; k++) q6 += at(quantity, t - k);
      let r3 = 0;
      for (let k = 0; k < 3; k++) r3 += at(revenue, t - k);
      let q3s = 0;
      for (let k = 0; k < 3; k++) q3s += at(quantity, t - k);

      const tenure = t - first + 1;
      const moy = monthOfYear(months[t]);
      const recency = lastPurchase >= 0 ? t - lastPurchase : tenure;

      const x = [
        lag1,
        lag2,
        lag3,
        r3 / 3,
        r6 / 6,
        r3 / 3 - r6 / 6,
        sumRev / tenure,
        maxRev,
        q1,
        q2,
        q3,
        q3s / 3,
        q6 / 6,
        q3s / 3 - q6 / 6,
        sumQty / tenure,
        recency,
        tenure,
        zeroStreak,
        moy,
        Math.sin((2 * Math.PI * moy) / 12),
        Math.cos((2 * Math.PI * moy) / 12),
      ];

      rows.push({
        customerIndex: ci,
        t,
        x,
        yRevenue: revenue[ci * M + (t + 1)],
        yQuantity: quantity[ci * M + (t + 1)],
      });
    }
  }

  return rows;
}

export interface ForecastContext {
  customerIndex: number;
  x: number[];
  recent3: number;
  prior3: number;
  recency: number;
  tenure: number;
  lastPurchaseMonth: string | null;
  history: number[];
}

/** Feature vector for the month after the last observed month, for every customer. */
export function buildForecastFeatures(panel: Panel): ForecastContext[] {
  const { customers, months, revenue, quantity, firstMonthIndex } = panel;
  const M = months.length;
  const out: ForecastContext[] = [];

  for (let ci = 0; ci < customers.length; ci++) {
    const first = firstMonthIndex[ci];
    let sumRev = 0;
    let sumQty = 0;
    let maxRev = 0;
    let lastPurchase = -1;
    let zeroStreak = 0;
    const history: number[] = [];

    for (let t = first; t < M; t++) {
      const r = revenue[ci * M + t];
      const q = quantity[ci * M + t];
      history.push(r);
      sumRev += r;
      sumQty += q;
      if (r > maxRev) maxRev = r;
      if (r > 0) {
        lastPurchase = t;
        zeroStreak = 0;
      } else {
        zeroStreak++;
      }
    }

    const t = M - 1;
    const at = (arr: Float64Array, idx: number) => (idx >= first && idx <= t ? arr[ci * M + idx] : 0);
    const lag1 = revenue[ci * M + t];
    const lag2 = at(revenue, t - 1);
    const lag3 = at(revenue, t - 2);
    const q1 = quantity[ci * M + t];
    const q2 = at(quantity, t - 1);
    const q3 = at(quantity, t - 2);

    let r3 = 0;
    for (let k = 0; k < 3; k++) r3 += at(revenue, t - k);
    let r6 = 0;
    for (let k = 0; k < 6; k++) r6 += at(revenue, t - k);
    let q3s = 0;
    for (let k = 0; k < 3; k++) q3s += at(quantity, t - k);
    let q6 = 0;
    for (let k = 0; k < 6; k++) q6 += at(quantity, t - k);

    let prior3 = 0;
    for (let k = 3; k < 6; k++) prior3 += at(revenue, t - k);
    prior3 /= 3;

    const tenure = t - first + 1;
    const moy = monthOfYear(months[t]);
    const recency = lastPurchase >= 0 ? t - lastPurchase : tenure;

    const x = [
      lag1,
      lag2,
      lag3,
      r3 / 3,
      r6 / 6,
      r3 / 3 - r6 / 6,
      sumRev / tenure,
      maxRev,
      q1,
      q2,
      q3,
      q3s / 3,
      q6 / 6,
      q3s / 3 - q6 / 6,
      sumQty / tenure,
      recency,
      tenure,
      zeroStreak,
      moy,
      Math.sin((2 * Math.PI * moy) / 12),
      Math.cos((2 * Math.PI * moy) / 12),
    ];

    out.push({
      customerIndex: ci,
      x,
      recent3: r3 / 3,
      prior3,
      recency,
      tenure,
      lastPurchaseMonth: lastPurchase >= 0 ? months[lastPurchase] : null,
      history,
    });
  }

  return out;
}
