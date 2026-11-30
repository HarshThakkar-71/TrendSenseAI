import { mulberry32 } from './rng';
import { FEATURE_INDEX } from './features';

export type Target = 'revenue' | 'quantity';

export interface Metrics {
  mae: number;
  rmse: number;
  r2: number;
  wape: number;
}

export interface Fitted {
  predict(X: number[][]): number[];
}

const MAX_BINS = 16;

/** Quantile binning shared by all tree models — much faster than sorting at every split. */
export class Binner {
  edges: number[][] = [];
  p = 0;

  constructor(X: number[][]) {
    this.p = X.length ? X[0].length : 0;
    for (let f = 0; f < this.p; f++) {
      const vals = X.map((row) => row[f]).sort((a, b) => a - b);
      const cuts: number[] = [];
      const qs = Math.min(MAX_BINS - 1, 10);
      for (let q = 1; q <= qs; q++) {
        const v = vals[Math.min(vals.length - 1, Math.floor((q / (qs + 1)) * vals.length))];
        if (!cuts.length || v > cuts[cuts.length - 1]) cuts.push(v);
      }
      this.edges.push(cuts);
    }
  }

  binOf(f: number, v: number): number {
    const cuts = this.edges[f];
    let lo = 0;
    let hi = cuts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (v <= cuts[mid]) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  matrix(X: number[][]): Uint16Array {
    const n = X.length;
    const p = this.p;
    const m = new Uint16Array(n * p);
    for (let i = 0; i < n; i++) {
      const row = X[i];
      for (let f = 0; f < p; f++) m[i * p + f] = this.binOf(f, row[f]);
    }
    return m;
  }
}

interface TNode {
  value: number;
  f: number; // -1 for a leaf
  b: number;
  left: TNode | null;
  right: TNode | null;
}

interface TreeCfg {
  maxDepth: number;
  minLeaf: number;
  colsample: number;
  l2: number;
  rng: () => number;
}

function buildTree(
  mat: Uint16Array,
  p: number,
  y: number[],
  idx: number[],
  depth: number,
  cfg: TreeCfg,
  edges: number[][],
): TNode {
  const n = idx.length;
  let sum = 0;
  for (let k = 0; k < n; k++) sum += y[idx[k]];
  const leafValue = cfg.l2 > 0 ? sum / (n + cfg.l2) : sum / n;
  const leaf: TNode = { value: leafValue, f: -1, b: 0, left: null, right: null };

  if (depth >= cfg.maxDepth || n < cfg.minLeaf * 2) return leaf;

  const order = Array.from({ length: p }, (_, i) => i);
  for (let i = p - 1; i > 0; i--) {
    const j = Math.floor(cfg.rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const nFeatures = Math.max(1, Math.round(p * cfg.colsample));
  const features = order.slice(0, nFeatures);

  let bestGain = -Infinity;
  let bestF = -1;
  let bestB = -1;

  const cnt = new Float64Array(MAX_BINS);
  const sums = new Float64Array(MAX_BINS);

  for (const f of features) {
    const bins = edges[f].length + 1;
    if (bins < 2) continue;
    cnt.fill(0);
    sums.fill(0);
    for (let k = 0; k < n; k++) {
      const i = idx[k];
      const b = mat[i * p + f];
      cnt[b]++;
      sums[b] += y[i];
    }
    let leftCount = 0;
    let leftSum = 0;
    for (let b = 0; b < bins - 1; b++) {
      leftCount += cnt[b];
      leftSum += sums[b];
      const rightCount = n - leftCount;
      const rightSum = sum - leftSum;
      if (leftCount < cfg.minLeaf || rightCount < cfg.minLeaf) continue;
      const gain = (leftSum * leftSum) / (leftCount + cfg.l2) + (rightSum * rightSum) / (rightCount + cfg.l2);
      if (gain > bestGain) {
        bestGain = gain;
        bestF = f;
        bestB = b;
      }
    }
  }

  if (bestF < 0) return leaf;

  const leftIdx: number[] = [];
  const rightIdx: number[] = [];
  for (let k = 0; k < n; k++) {
    const i = idx[k];
    if (mat[i * p + bestF] <= bestB) leftIdx.push(i);
    else rightIdx.push(i);
  }
  if (leftIdx.length < cfg.minLeaf || rightIdx.length < cfg.minLeaf) return leaf;

  return {
    value: leafValue,
    f: bestF,
    b: bestB,
    left: buildTree(mat, p, y, leftIdx, depth + 1, cfg, edges),
    right: buildTree(mat, p, y, rightIdx, depth + 1, cfg, edges),
  };
}

function predictTree(node: TNode, mat: Uint16Array, p: number, i: number): number {
  let cur = node;
  while (cur.f >= 0) {
    cur = mat[i * p + cur.f] <= cur.b ? cur.left! : cur.right!;
  }
  return cur.value;
}

function fitForest(X: number[][], y: number[], seed: number): Fitted {
  const binner = new Binner(X);
  const mat = binner.matrix(X);
  const p = binner.p;
  const n = X.length;
  const trees: TNode[] = [];
  const cfg: TreeCfg = {
    maxDepth: 8,
    minLeaf: 3,
    colsample: 0.7,
    l2: 0,
    rng: mulberry32(seed),
  };
  const nTrees = n > 12000 ? 20 : 28;
  for (let t = 0; t < nTrees; t++) {
    const idx = new Array<number>(n);
    for (let k = 0; k < n; k++) idx[k] = Math.floor(cfg.rng() * n); // bootstrap
    trees.push(buildTree(mat, p, y, idx, 0, cfg, binner.edges));
  }
  return {
    predict(Xn) {
      const m = binner.matrix(Xn);
      return Xn.map((_, i) => trees.reduce((s, t) => s + predictTree(t, m, p, i), 0) / trees.length);
    },
  };
}

interface BoostCfg {
  nEstimators: number;
  lr: number;
  maxDepth: number;
  minLeaf: number;
  colsample: number;
  subsample: number;
  l2: number;
}

function fitBoost(X: number[][], y: number[], cfg: BoostCfg, seed: number): Fitted {
  const rng = mulberry32(seed);
  const binner = new Binner(X);
  const mat = binner.matrix(X);
  const p = binner.p;
  const n = X.length;
  const base = y.reduce((a, b) => a + b, 0) / n;
  const pred = new Array<number>(n).fill(base);
  const trees: TNode[] = [];

  const treeCfg: TreeCfg = {
    maxDepth: cfg.maxDepth,
    minLeaf: cfg.minLeaf,
    colsample: cfg.colsample,
    l2: cfg.l2,
    rng,
  };

  const allIdx = Array.from({ length: n }, (_, i) => i);
  const resid = new Array<number>(n);

  for (let t = 0; t < cfg.nEstimators; t++) {
    for (let i = 0; i < n; i++) resid[i] = y[i] - pred[i];
    let idx = allIdx;
    if (cfg.subsample < 1) {
      const sampled: number[] = [];
      for (let i = 0; i < n; i++) if (rng() < cfg.subsample) sampled.push(i);
      if (sampled.length >= Math.max(20, cfg.minLeaf * 4)) idx = sampled;
    }
    const tree = buildTree(mat, p, resid, idx, 0, treeCfg, binner.edges);
    trees.push(tree);
    for (let i = 0; i < n; i++) pred[i] += cfg.lr * predictTree(tree, mat, p, i);
  }

  return {
    predict(Xn) {
      const m = binner.matrix(Xn);
      return Xn.map((_, i) => base + trees.reduce((s, t) => s + cfg.lr * predictTree(t, m, p, i), 0));
    },
  };
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) continue;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const pv = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= pv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (!factor) continue;
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

/** Ridge regression on standardized features, solved via the normal equations. */
export function fitRidge(X: number[][], y: number[], lambda = 1): Fitted {
  const n = X.length;
  const p = X[0].length;
  const mean = new Array<number>(p).fill(0);
  const std = new Array<number>(p).fill(0);
  for (let i = 0; i < n; i++) for (let f = 0; f < p; f++) mean[f] += X[i][f];
  for (let f = 0; f < p; f++) mean[f] /= n;
  for (let i = 0; i < n; i++) {
    for (let f = 0; f < p; f++) {
      const d = X[i][f] - mean[f];
      std[f] += d * d;
    }
  }
  for (let f = 0; f < p; f++) std[f] = Math.sqrt(std[f] / n) || 1;

  const ybar = y.reduce((a, b) => a + b, 0) / n;
  const A: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const bvec = new Array<number>(p).fill(0);

  for (let i = 0; i < n; i++) {
    const z = new Array<number>(p);
    for (let f = 0; f < p; f++) z[f] = (X[i][f] - mean[f]) / std[f];
    const yc = y[i] - ybar;
    for (let a = 0; a < p; a++) {
      bvec[a] += z[a] * yc;
      for (let c = a; c < p; c++) A[a][c] += z[a] * z[c];
    }
  }
  for (let a = 0; a < p; a++) {
    for (let c = 0; c < a; c++) A[a][c] = A[c][a];
    A[a][a] += lambda;
  }

  const w = solve(A, bvec);

  return {
    predict(Xn) {
      return Xn.map((row) => {
        let s = ybar;
        for (let f = 0; f < p; f++) s += ((row[f] - mean[f]) / std[f]) * w[f];
        return s;
      });
    },
  };
}

function withLogTarget(fit: (X: number[][], y: number[]) => Fitted): (X: number[][], y: number[]) => Fitted {
  return (X, y) => {
    const maxY = Math.max(1, ...y);
    // Guard against collinear extrapolation: a linear model on logs can otherwise
    // back-transform to absurd values on unseen rows.
    const cap = Math.log1p(maxY * 2.5);
    const inner = fit(X, y.map((v) => Math.log1p(Math.max(0, v))));
    return {
      predict(Xn) {
        return inner.predict(Xn).map((z) => Math.max(0, Math.expm1(Math.min(z, cap))));
      },
    };
  };
}

/**
 * Tree models average absolute revenue inside each leaf, which biases predictions for
 * accounts that differ in size by orders of magnitude. Fitting the relative change versus
 * each customer's recent level (a scale-free target) removes that bias; forecasts are
 * rescaled back to currency. Regularised leaves then shrink toward "no change".
 */
function withScaleTarget(scaleIndex: number, fit: (X: number[][], y: number[]) => Fitted) {
  return (X: number[][], y: number[]): Fitted => {
    const scaleOf = (row: number[]) => Math.max(row[scaleIndex], 1);
    const scales = X.map(scaleOf);
    const deltas = y.map((v, i) => Math.max(0, v) / scales[i] - 1);
    const inner = fit(X, deltas);
    return {
      predict(Xn) {
        const s = Xn.map(scaleOf);
        return inner.predict(Xn).map((d, i) => Math.max(0, Math.min(9, 1 + d)) * s[i]);
      },
    };
  };
}

export interface ModelDefinition {
  id: string;
  name: string;
  family: 'Baseline' | 'Linear' | 'Bagging' | 'Boosting';
  note: string;
}

export const MODEL_CATALOG: ModelDefinition[] = [
  {
    id: 'naive',
    name: 'Last-month baseline',
    family: 'Baseline',
    note: 'Predicts that next month equals this month.',
  },
  {
    id: 'avg3',
    name: '3-month average baseline',
    family: 'Baseline',
    note: 'Predicts the trailing three-month mean.',
  },
  {
    id: 'ridge',
    name: 'Ridge Regression',
    family: 'Linear',
    note: 'L2-regularised linear model on standardized features.',
  },
  {
    id: 'ridge_log',
    name: 'Ridge Regression (log target)',
    family: 'Linear',
    note: 'Ridge fitted on log(1 + y), predictions mapped back.',
  },
  {
    id: 'rf',
    name: 'Random Forest',
    family: 'Bagging',
    note: '32 bootstrapped trees on the scale-normalised change.',
  },
  {
    id: 'gb',
    name: 'Gradient Boosting',
    family: 'Boosting',
    note: 'Boosted trees on the scale-normalised change.',
  },
  {
    id: 'gb_log',
    name: 'Gradient Boosting (log target)',
    family: 'Boosting',
    note: 'Boosted trees on log(1 + y) — compresses large accounts.',
  },
  {
    id: 'hgb',
    name: 'Histogram Gradient Boosting',
    family: 'Boosting',
    note: 'Quantile-binned boosting with leaf regularization.',
  },
  {
    id: 'xgb',
    name: 'XGBoost-style GBM',
    family: 'Boosting',
    note: 'Row/column subsampling, shrinkage and L2 leaf penalty.',
  },
];

const BASELINE_FEATURE: Record<Target, string> = {
  revenue: 'rev_lag1',
  quantity: 'qty_lag1',
};

export const AVG3_FEATURE: Record<Target, string> = {
  revenue: 'rev_roll3',
  quantity: 'qty_roll3',
};

/**
 * Logistic regression for P(next month is zero) — the "will this account go quiet"
 * classifier used to shrink forecasts for intermittent buyers, which dominate WAPE.
 */
export function fitZeroModel(X: number[][], z: number[], lambda = 1): Fitted {
  const n = X.length;
  const p = X[0].length;
  const mean = new Array<number>(p).fill(0);
  const std = new Array<number>(p).fill(0);
  for (let i = 0; i < n; i++) for (let f = 0; f < p; f++) mean[f] += X[i][f];
  for (let f = 0; f < p; f++) mean[f] /= n;
  for (let i = 0; i < n; i++) {
    for (let f = 0; f < p; f++) {
      const d = X[i][f] - mean[f];
      std[f] += d * d;
    }
  }
  for (let f = 0; f < p; f++) std[f] = Math.sqrt(std[f] / n) || 1;

  const Z = new Float64Array(n * p);
  for (let i = 0; i < n; i++) {
    for (let f = 0; f < p; f++) Z[i * p + f] = (X[i][f] - mean[f]) / std[f];
  }

  const base = Math.min(0.98, Math.max(0.02, z.reduce((a, b) => a + b, 0) / n));
  let b0 = Math.log(base / (1 - base));
  const w = new Float64Array(p);
  const grad = new Float64Array(p);
  const iters = 300;

  for (let it = 0; it < iters; it++) {
    grad.fill(0);
    let g0 = 0;
    for (let i = 0; i < n; i++) {
      let s = b0;
      for (let f = 0; f < p; f++) s += w[f] * Z[i * p + f];
      const e = 1 / (1 + Math.exp(-s)) - z[i];
      g0 += e;
      for (let f = 0; f < p; f++) grad[f] += e * Z[i * p + f];
    }
    const lr = 0.5 / (1 + it / 100);
    b0 -= (lr * g0) / n;
    for (let f = 0; f < p; f++) w[f] -= lr * (grad[f] / n + (lambda * w[f]) / n);
  }

  return {
    predict(Xn) {
      return Xn.map((row) => {
        let s = b0;
        for (let f = 0; f < p; f++) s += w[f] * ((row[f] - mean[f]) / std[f]);
        return 1 / (1 + Math.exp(-s));
      });
    },
  };
}

export function fitCandidate(id: string, X: number[][], y: number[], target: Target, seed: number): Fitted {
  switch (id) {
    case 'naive': {
      const f = FEATURE_INDEX[BASELINE_FEATURE[target]];
      return { predict: (Xn) => Xn.map((row) => Math.max(0, row[f])) };
    }
    case 'avg3': {
      const f = FEATURE_INDEX[AVG3_FEATURE[target]];
      return { predict: (Xn) => Xn.map((row) => Math.max(0, row[f])) };
    }
    case 'ridge':
      return fitRidge(X, y.map((v) => Math.max(0, v)), 1);
    case 'ridge_log':
      return withLogTarget((Xa, ya) => fitRidge(Xa, ya, 25))(X, y);
    case 'rf':
      return withScaleTarget(FEATURE_INDEX[AVG3_FEATURE[target]], (Xa, ya) => fitForest(Xa, ya, seed))(X, y);
    case 'gb':
      return withScaleTarget(
        FEATURE_INDEX[AVG3_FEATURE[target]],
        (Xa, ya) =>
          fitBoost(
            Xa,
            ya,
            { nEstimators: 160, lr: 0.1, maxDepth: 4, minLeaf: 6, colsample: 0.85, subsample: 0.85, l2: 0 },
            seed,
          ),
      )(X, y);
    case 'gb_log':
      return withLogTarget((Xa, ya) =>
        fitBoost(
          Xa,
          ya,
          { nEstimators: 120, lr: 0.09, maxDepth: 3, minLeaf: 5, colsample: 0.8, subsample: 0.85, l2: 0 },
          seed,
        ),
      )(X, y);
    case 'hgb':
      return withScaleTarget(
        FEATURE_INDEX[AVG3_FEATURE[target]],
        (Xa, ya) =>
          fitBoost(
            Xa,
            ya,
            { nEstimators: 110, lr: 0.1, maxDepth: 5, minLeaf: 10, colsample: 0.8, subsample: 1, l2: 3 },
            seed + 7,
          ),
      )(X, y);
    case 'xgb':
      return withScaleTarget(
        FEATURE_INDEX[AVG3_FEATURE[target]],
        (Xa, ya) =>
          fitBoost(
            Xa,
            ya,
            { nEstimators: 130, lr: 0.08, maxDepth: 5, minLeaf: 8, colsample: 0.8, subsample: 0.75, l2: 4 },
            seed + 13,
          ),
      )(X, y);
    default:
      throw new Error(`Unknown model ${id}`);
  }
}

export function computeMetrics(actual: number[], predicted: number[]): Metrics {
  const n = actual.length || 1;
  let absSum = 0;
  let sqSum = 0;
  let actualSum = 0;
  let mean = 0;
  for (let i = 0; i < actual.length; i++) mean += actual[i];
  mean /= n;
  let sst = 0;
  for (let i = 0; i < actual.length; i++) {
    const err = actual[i] - predicted[i];
    absSum += Math.abs(err);
    sqSum += err * err;
    actualSum += Math.abs(actual[i]);
    sst += (actual[i] - mean) * (actual[i] - mean);
  }
  return {
    mae: absSum / n,
    rmse: Math.sqrt(sqSum / n),
    r2: sst > 0 ? 1 - sqSum / sst : 0,
    wape: actualSum > 0 ? (absSum / actualSum) * 100 : 0,
  };
}
