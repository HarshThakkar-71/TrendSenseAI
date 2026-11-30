import type { DatasetQuality, Txn } from './dataset';
import { nextMonthKey } from './dataset';
import { buildForecastFeatures, buildPanel, buildTrainingRows, FEATURE_INDEX, FEATURE_NAMES } from './features';
import {
  AVG3_FEATURE,
  computeMetrics,
  fitCandidate,
  fitZeroModel,
  MODEL_CATALOG,
  type Fitted,
  type Metrics,
  type Target,
} from './models';
import { hashSeed } from './rng';

export type Status = 'RISING' | 'SLOWING' | 'STABLE' | 'GONE QUIET';
export type Tier = 'KEY' | 'GROWTH' | 'LOW';

export interface CustomerForecast {
  name: string;
  tier: Tier;
  status: Status;
  forecastRevenue: number;
  forecastQuantity: number;
  recent3: number;
  prior3: number;
  changePct: number;
  momentum: number;
  relativePct: number;
  recency: number;
  tenure: number;
  lastPurchase: string | null;
  history: number[];
}

export interface ModelRow {
  id: string;
  name: string;
  family: string;
  note: string;
  val: Metrics;
  test: Metrics;
  ms: number;
  best: boolean;
  /** How much of the final prediction comes from the model (rest: trailing 3-month level). */
  blend: number;
  /** Multiplicative bias correction picked on validation (1 = none). */
  calibration: number;
  /** Whether a fitted stop-buying probability reweights the prediction. */
  hurdle: boolean;
}

export interface TargetResult {
  target: Target;
  rows: ModelRow[];
  bestId: string;
  bestName: string;
  bestFamily: string;
  bestTest: Metrics;
  baselineTest: Metrics;
  baselineName: string;
  bestBlend: number;
  bestCalibration: number;
  bestHurdle: boolean;
  /** Member model ids when the winner is the averaged ensemble, otherwise null. */
  bestMembers: string[] | null;
}

export interface HistoryPoint {
  month: string;
  label: string;
  actual: number | null;
  forecast: number | null;
  activeCustomers: number;
}

export interface PipelineResult {
  quality: DatasetQuality;
  forecastMonth: string;
  months: string[];
  customers: CustomerForecast[];
  revenue: TargetResult;
  quantity: TargetResult;
  totals: {
    forecastRevenue: number;
    forecastQuantity: number;
    lastMonthRevenue: number;
    growthPct: number;
  };
  history: HistoryPoint[];
  counts: Record<Status, number>;
  tierCounts: Record<Tier, number>;
  split: { trainRows: number; valRows: number; testRows: number; features: number; sampled: boolean };
}

export type ProgressFn = (pct: number, label: string) => void;

/** Yields to the browser without a timer: background tabs throttle setTimeout to ~1/minute,
 *  which would stall a 30-model training run. A MessageChannel task is not throttled. */
const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
const tick = () =>
  new Promise<void>((resolve) => {
    if (!channel) {
      setTimeout(resolve, 0);
      return;
    }
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });
const MAX_FIT_ROWS = 14000;

const AVG3_INDEX: Record<Target, number> = {
  revenue: FEATURE_INDEX[AVG3_FEATURE.revenue],
  quantity: FEATURE_INDEX[AVG3_FEATURE.quantity],
};

/** Post-processing applied to every candidate: a convex blend with the trailing three-month
 *  level, and optionally shrinkage by the predicted chance the account buys nothing at all.
 *  Both are scale-free corrections that keep a single large miss from dominating WAPE. */
function applyPost(
  pred: number[],
  X: number[][],
  zero: number[],
  zeroBase: number,
  blend: number,
  calibration: number,
  hurdle: boolean,
  target: Target,
): number[] {
  const f = AVG3_INDEX[target];
  // Probabilities are renormalised by the training zero rate: the models already predict the
  // unconditional mean (they were trained on zero months too), so the classifier should only
  // move weight away from accounts likely to go quiet, not shrink the whole book.
  const scale = hurdle && zero.length && zeroBase > 0.01 ? calibration / (1 - zeroBase) : calibration;
  return pred.map((p, i) => {
    const level = Math.max(0, X[i][f]);
    const v = (blend * p + (1 - blend) * level) * (hurdle && zero.length ? (1 - zero[i]) * scale : scale);
    return Math.max(0, v);
  });
}

const zeroRate = (y: number[]) => y.filter((v) => v <= 0.5).length / Math.max(1, y.length);

function pickIds(n: number, count: number, seed: number): number[] {
  if (n <= count) return Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  let s = seed || 1;
  const used = new Set<number>();
  while (out.length < count) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const i = s % n;
    if (!used.has(i)) {
      used.add(i);
      out.push(i);
    }
  }
  return out.sort((a, b) => a - b);
}

function splitThresholds(targetMonths: number[]) {
  const unique = [...new Set(targetMonths)].sort((a, b) => a - b);
  const n = unique.length;
  let nTest = Math.max(1, Math.round(n * 0.2));
  let nVal = Math.max(1, Math.round(n * 0.15));
  while (nTest + nVal >= n) {
    if (nTest > 1) nTest--;
    else if (nVal > 1) nVal--;
    else break;
  }
  const testStart = unique[n - nTest];
  const valStart = unique[n - nTest - nVal];
  return { valStart, testStart };
}

async function evaluateTarget(
  target: Target,
  X: number[][],
  y: number[],
  tMonths: number[],
  onProgress: (fraction: number, label: string) => void,
): Promise<TargetResult> {
  const { valStart, testStart } = splitThresholds(tMonths);

  const trainIdx: number[] = [];
  const valIdx: number[] = [];
  const testIdx: number[] = [];
  for (let i = 0; i < X.length; i++) {
    const t = tMonths[i];
    if (t < valStart) trainIdx.push(i);
    else if (t < testStart) valIdx.push(i);
    else testIdx.push(i);
  }

  const sampleIdx = pickIds(trainIdx.length, MAX_FIT_ROWS, 42);
  const fitIdx = sampleIdx.map((i) => trainIdx[i]);
  const fitValIdx = [...trainIdx, ...valIdx].length > MAX_FIT_ROWS
    ? pickIds(trainIdx.length + valIdx.length, MAX_FIT_ROWS, 77).map((i) => [...trainIdx, ...valIdx][i])
    : [...trainIdx, ...valIdx];

  const Xfit = fitIdx.map((i) => X[i]);
  const yfit = fitIdx.map((i) => y[i]);
  const Xval = valIdx.map((i) => X[i]);
  const yval = valIdx.map((i) => y[i]);
  const Xte = testIdx.map((i) => X[i]);
  const yte = testIdx.map((i) => y[i]);

  const XtrainAll = fitValIdx.map((i) => X[i]);
  const ytrainAll = fitValIdx.map((i) => y[i]);

  // The three strongest learners on validation, averaged. Averaging different model families
  // cancels part of each one's month-to-month noise, which a single winner inherits wholesale.
  const ensembleIds: string[] = [];

  const zeroModel = fitZeroModel(Xfit, yfit.map((v) => (v <= 0.5 ? 1 : 0)));
  const valZero = zeroModel.predict(Xval);
  const zeroBaseFit = zeroRate(yfit);

  const BLEND_GRID = [1, 0.95, 0.9, 0.85, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0];
  // WAPE is minimised by the conditional median, not the mean, and revenue models are usually
  // biased on skewed books. A single scale factor, searched on validation, removes that bias.
  const CAL_GRID = [1, 0.98, 0.95, 0.92, 0.9, 0.85, 0.8, 0.75, 0.7, 1.02, 1.05, 1.1, 1.15, 1.25];
  // A correction has to earn its place on the held-out months by a clear margin, otherwise the
  // plain model output is kept and we do not overfit the small validation block.
  const MARGIN = 1.0;

  const choosePost = (pred: number[]) => {
    let bestWape = computeMetrics(yval, pred).wape;
    let blend = 1;
    let calibration = 1;
    let hurdle = false;
    for (const w of BLEND_GRID) {
      for (const k of CAL_GRID) {
        for (const h of [false, true]) {
          if (w === 1 && k === 1 && !h) continue;
          const wape = computeMetrics(
            yval,
            applyPost(pred, Xval, valZero, zeroBaseFit, w, k, h, target),
          ).wape;
          if (wape < bestWape - MARGIN) {
            bestWape = wape;
            blend = w;
            calibration = k;
            hurdle = h;
          }
        }
      }
    }
    return { blend, calibration, hurdle, wape: bestWape };
  };

  const rows: ModelRow[] = [];
  const valPostById = new Map<string, number[]>();

  for (let k = 0; k < MODEL_CATALOG.length; k++) {
    const def = MODEL_CATALOG[k];
    const started = performance.now();
    const model: Fitted = fitCandidate(def.id, Xfit, yfit, target, hashSeed(`${target}:${def.id}`));
    const valPred = model.predict(Xval);
    const isBaseline = def.family === 'Baseline';
    const post = isBaseline ? { blend: 1, calibration: 1, hurdle: false } : choosePost(valPred);
    const valPost = applyPost(
      valPred,
      Xval,
      valZero,
      zeroBaseFit,
      post.blend,
      post.calibration,
      post.hurdle,
      target,
    );
    valPostById.set(def.id, valPost);
    const valMetrics = computeMetrics(yval, valPost);
    rows.push({
      id: def.id,
      name: def.name,
      family: def.family,
      note: def.note,
      val: valMetrics,
      test: valMetrics, // replaced below with the refit-on-train+val evaluation
      ms: 0,
      best: false,
      blend: post.blend,
      calibration: post.calibration,
      hurdle: post.hurdle,
    });
    rows[rows.length - 1].ms = performance.now() - started;
    onProgress((k + 1) / (MODEL_CATALOG.length * 2), `Validating ${def.name}`);
    await tick();
  }

  // Refit every candidate on train + validation, then evaluate on the untouched test block.
  const zeroModelAll = fitZeroModel(XtrainAll, ytrainAll.map((v) => (v <= 0.5 ? 1 : 0)));
  const testZero = zeroModelAll.predict(Xte);
  const zeroBaseAll = zeroRate(ytrainAll);
  const testPostById = new Map<string, number[]>();
  for (let k = 0; k < MODEL_CATALOG.length; k++) {
    const def = MODEL_CATALOG[k];
    const started = performance.now();
    const model = fitCandidate(def.id, XtrainAll, ytrainAll, target, hashSeed(`final:${target}:${def.id}`));
    const testPred = model.predict(Xte);
    const testPost = applyPost(
      testPred,
      Xte,
      testZero,
      zeroBaseAll,
      rows[k].blend,
      rows[k].calibration,
      rows[k].hurdle,
      target,
    );
    testPostById.set(def.id, testPost);
    rows[k].test = computeMetrics(yte, testPost);
    rows[k].ms += performance.now() - started;
    onProgress(0.5 + (k + 1) / (MODEL_CATALOG.length * 2), `Backtesting ${def.name}`);
    await tick();
  }

  // Average the three learners that scored best on validation. Averaging different model
  // families cancels part of each one's month-to-month noise instead of inheriting it whole.
  const members = rows
    .filter((r) => r.family !== 'Baseline')
    .slice()
    .sort((a, b) => a.val.wape - b.val.wape)
    .slice(0, 3);
  for (const m of members) ensembleIds.push(m.id);
  const meanById = (byId: Map<string, number[]>, n: number) =>
    Array.from({ length: n }, (_, i) =>
      members.reduce((s, m) => s + byId.get(m.id)![i], 0) / members.length,
    );
  rows.push({
    id: 'ensemble',
    name: 'Top-3 ensemble',
    family: 'Ensemble',
    note: 'Average of the three models with the lowest validation error.',
    val: computeMetrics(yval, meanById(valPostById, yval.length)),
    test: computeMetrics(yte, meanById(testPostById, yte.length)),
    ms: members.reduce((s, m) => s + m.ms, 0) / members.length,
    best: false,
    blend: 1,
    calibration: 1,
    hurdle: false,
  });

  const bestRow = rows.reduce((a, b) => (b.val.wape < a.val.wape ? b : a));
  bestRow.best = true;

  const baselineRow = rows.find((r) => r.id === 'naive') ?? rows[0];

  return {
    target,
    rows,
    bestId: bestRow.id,
    bestName: bestRow.name,
    bestFamily: bestRow.family,
    bestTest: bestRow.test,
    baselineTest: baselineRow.test,
    baselineName: baselineRow.name,
    bestBlend: bestRow.blend,
    bestCalibration: bestRow.calibration,
    bestHurdle: bestRow.hurdle,
    bestMembers: bestRow.id === 'ensemble' ? ensembleIds : null,
  };
}

export async function runPipeline(
  txns: Txn[],
  quality: DatasetQuality,
  onProgress: ProgressFn = () => {},
): Promise<PipelineResult> {
  onProgress(4, 'Building customer-month panel');
  await tick();

  const panel = buildPanel(txns);
  const M = panel.months.length;
  if (panel.customers.length < 2) throw new Error('The file must contain at least two distinct customers.');
  if (M < 6) throw new Error(`Only ${M} distinct months found. At least 6 months of history are needed to train and backtest.`);

  const rows = buildTrainingRows(panel);
  if (rows.length < 24) throw new Error('Not enough customer-month history to train a model. Add more months of transactions.');

  const X = rows.map((r) => r.x);
  const tMonths = rows.map((r) => r.t);
  const yRev = rows.map((r) => r.yRevenue);
  const yQty = rows.map((r) => r.yQuantity);

  onProgress(10, 'Engineering lag, rolling and recency features');
  await tick();

  const revenue = await evaluateTarget('revenue', X, yRev, tMonths, (f, l) =>
    onProgress(12 + f * 38, l),
  );
  const quantity = await evaluateTarget('quantity', X, yQty, tMonths, (f, l) =>
    onProgress(50 + f * 38, l),
  );

  onProgress(90, 'Refitting the winning models on the full history');
  await tick();

  const { valStart, testStart } = splitThresholds(tMonths);
  const counts = {
    train: tMonths.filter((t) => t < valStart).length,
    val: tMonths.filter((t) => t >= valStart && t < testStart).length,
    test: tMonths.filter((t) => t >= testStart).length,
  };
  const sampled =
    counts.train > MAX_FIT_ROWS || counts.train + counts.val > MAX_FIT_ROWS;

  const contexts = buildForecastFeatures(panel);
  const Xforecast = contexts.map((c) => c.x);

  /** Refits the winning configuration (all ensemble members when the ensemble won) on every
   *  available row and returns the final per-customer prediction. */
  const forecastTarget = (res: TargetResult, yv: number[]) => {
    const ids = res.bestMembers ?? [res.bestId];
    const zero = fitZeroModel(X, yv.map((v) => (v <= 0.5 ? 1 : 0))).predict(Xforecast);
    const baseZero = zeroRate(yv);
    const preds = ids.map((id) => {
      const row = res.rows.find((r) => r.id === id)!;
      const model = fitCandidate(id, X, yv, res.target, hashSeed(`forecast:${res.target}:${id}`));
      return applyPost(
        model.predict(Xforecast),
        Xforecast,
        zero,
        baseZero,
        row.blend,
        row.calibration,
        row.hurdle,
        res.target,
      );
    });
    return Xforecast.map((_, i) => preds.reduce((s, p) => s + p[i], 0) / preds.length);
  };

  const revPred = forecastTarget(revenue, yRev);
  const qtyPred = forecastTarget(quantity, yQty);

  onProgress(95, 'Scoring customers and assigning trend labels');

  const forecastMonth = nextMonthKey(panel.months[M - 1]);
  const blendedScores: number[] = [];
  const customers: CustomerForecast[] = panel.customers.map((name, i) => {
    const ctx = contexts[i];
    const forecastRevenue = revPred[i];
    const forecastQuantity = qtyPred[i];
    const recent3 = ctx.recent3;

    const trendRecent = ctx.prior3 > 0 ? (recent3 - ctx.prior3) / ctx.prior3 : recent3 > 0 ? 1 : 0;
    const trendForecast = recent3 > 0 ? (forecastRevenue - recent3) / recent3 : forecastRevenue > 0 ? 1 : 0;
    const momentum = Math.max(-2, Math.min(2, 0.45 * trendRecent + 0.55 * trendForecast));

    const changePct = recent3 > 0 ? ((forecastRevenue - recent3) / recent3) * 100 : forecastRevenue > 0 ? 100 : 0;

    // The label blends where the model puts next month against the recent norm (65%)
    // with the customer's own six-month direction (35%), so a one-off spike in the
    // last three months cannot by itself flag an account as booming.
    const blended = 0.65 * (changePct / 100) + 0.35 * momentum;
    blendedScores.push(blended);
    const status: Status = 'STABLE';

    return {
      name,
      tier: 'LOW',
      status,
      forecastRevenue,
      forecastQuantity,
      recent3,
      prior3: ctx.prior3,
      changePct,
      momentum,
      relativePct: 0,
      recency: ctx.recency,
      tenure: ctx.tenure,
      lastPurchase: ctx.lastPurchaseMonth,
      history: ctx.history,
    };
  });

  // Labels are measured against the median active account for the same forecast month, so a
  // seasonal shift affecting everyone (e.g. January) is not labelled as every customer slipping.
  const activeScores = blendedScores.filter((_, i) => customers[i].recency < 2).sort((a, b) => a - b);
  const median = activeScores.length ? activeScores[Math.floor(activeScores.length / 2)] : 0;
  for (let i = 0; i < customers.length; i++) {
    const c = customers[i];
    if (c.recency >= 2 || (c.forecastRevenue <= 0.01 && c.recent3 <= 0.01)) {
      c.status = 'GONE QUIET';
    } else {
      const relative = blendedScores[i] - median;
      c.relativePct = relative * 100;
      c.status = relative >= 0.05 ? 'RISING' : relative <= -0.05 ? 'SLOWING' : 'STABLE';
    }
  }

  // Revenue-contribution tiers (Pareto-style): first 80% = KEY, next 15% = GROWTH, remainder = LOW.
  const sorted = [...customers].sort((a, b) => b.forecastRevenue - a.forecastRevenue);
  const totalForecast = sorted.reduce((s, c) => s + c.forecastRevenue, 0);
  let cumulative = 0;
  for (const c of sorted) {
    cumulative += c.forecastRevenue;
    const share = totalForecast > 0 ? cumulative / totalForecast : 1;
    c.tier = share <= 0.8 ? 'KEY' : share <= 0.95 ? 'GROWTH' : 'LOW';
  }

  const history: HistoryPoint[] = panel.months.map((month, mi) => {
    let actual = 0;
    let active = 0;
    for (let ci = 0; ci < panel.customers.length; ci++) {
      const v = panel.revenue[ci * M + mi];
      actual += v;
      if (v > 0) active++;
    }
    return { month, label: month, actual, forecast: null, activeCustomers: active };
  });
  history.push({
    month: forecastMonth,
    label: forecastMonth,
    actual: null,
    forecast: totalForecast,
    activeCustomers: customers.filter((c) => c.forecastRevenue > 0).length,
  });

  const lastMonthRevenue = history[history.length - 2].actual ?? 0;
  const countsByStatus: Record<Status, number> = {
    RISING: 0,
    SLOWING: 0,
    STABLE: 0,
    'GONE QUIET': 0,
  };
  const tierCounts: Record<Tier, number> = { KEY: 0, GROWTH: 0, LOW: 0 };
  for (const c of customers) {
    countsByStatus[c.status]++;
    tierCounts[c.tier]++;
  }

  onProgress(100, 'Done');

  return {
    quality,
    forecastMonth,
    months: panel.months,
    customers,
    revenue,
    quantity,
    totals: {
      forecastRevenue: totalForecast,
      forecastQuantity: customers.reduce((s, c) => s + c.forecastQuantity, 0),
      lastMonthRevenue,
      growthPct: lastMonthRevenue > 0 ? ((totalForecast - lastMonthRevenue) / lastMonthRevenue) * 100 : 0,
    },
    history,
    counts: countsByStatus,
    tierCounts,
    split: {
      trainRows: counts.train,
      valRows: counts.val,
      testRows: counts.test,
      features: FEATURE_NAMES.length,
      sampled,
    },
  };
}
