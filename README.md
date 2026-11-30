# TrendSense AI

Customer-level sales forecasting and purchasing-trend intelligence. Upload one sales file and the app
tells you, per customer, how much they are likely to buy next month, which accounts are booming, which
are going low and which have stopped — plus the full regression model comparison behind those numbers.

Everything runs in the browser. No file, row or customer name is uploaded anywhere.

## What it does

- **Next-month forecast per customer** for revenue and units.
- **Trend labels** — Booming / Going low / Steady / Stopped — measured against the median active account
  for the same month, so a seasonal dip affecting everyone is not flagged as every customer slipping.
- **Value tiers** (KEY / GROWTH / LOW) from a Pareto split of forecast revenue.
- **Model results** — ten candidate models per target, selected on a validation block and reported on an
  untouched, newest test block, against two naive baselines.
- **Exports** — forecast per customer and monthly history as CSV.
- **Demo dataset** — a generated 200-customer, 24-month file, so the app can be tried without your data.

## Quick start

```bash
npm install
npm run dev      # http://127.0.0.1:5173
```

Other commands:

```bash
npm run build     # typecheck + production build into dist/
npm run preview   # serve the production build on http://127.0.0.1:4173
npm run validate  # headless end-to-end run on the demo data (prints per-model metrics)
```

Requires Node 18+.

## Data format

Any CSV (comma, semicolon or tab separated) with one row per invoice or line item. Only two columns are
really required:

| Field | Required | Notes |
| --- | --- | --- |
| Customer / client | yes | Any name or ID |
| Invoice date | yes | `2025-01-31`, `31/01/2025`, `01/31/2025`, `Jan 2025` — the format is detected |
| Quantity | for unit forecasts | |
| Revenue / amount | or | If absent, it can be computed as price × quantity |
| Unit price | optional | Used for the price × quantity option |

The mapping screen lets you correct every guess before training, shows the resulting customer and month
counts, and lists rows that were skipped for a missing customer or date. At least 6 months of history and
two customers are needed.

Excel workbooks are not read directly — save the sheet as CSV first.

## How the forecast is built

1. Transactions become a customer × month panel; months before a customer's first purchase are not
   treated as zero demand.
2. Each training row uses only information available at the end of month *t* to predict month *t+1*:
   21 features covering lags, 3- and 6-month rolling levels, momentum, lifetime mean and peak, quantity
   history, recency, tenure, zero streaks and month-of-year seasonality. No leakage.
3. The months are split chronologically: oldest for training, then validation, then an untouched test
   block. The winner is chosen by validation WAPE, refit on train + validation, and only then scored on
   test.
4. Ten candidates per target: last-month baseline, 3-month average baseline, Ridge, Ridge on a log
   target, Random Forest, Gradient Boosting, GB on a log target, Histogram GB, an XGBoost-style GBM, and a
   top-3 ensemble that averages the three best models on validation.
5. Tree models are fitted on each customer's change relative to their trailing three-month level and
   rescaled afterwards — leaves that average absolute revenue otherwise mix accounts spanning orders of
   magnitude and lose to the naive baseline.
6. Three corrections are considered for every model and kept only when they cut validation error by more
   than a point: a blend with the trailing level, a scale factor that removes systematic bias, and a
   fitted stop-buying probability that reweights accounts likely to go quiet.

### Accuracy on the bundled demo

| Target | Winner | Test WAPE | Baseline WAPE | Test R² |
| --- | --- | --- | --- | --- |
| Revenue | Top-3 ensemble | 15.2% | 24.1% | 0.96 |
| Quantity | Random Forest | 28.1% | 36.9% | 0.46 |

WAPE is the sum of absolute misses divided by total actual value, so large accounts count in proportion
to their size. A 15% revenue WAPE means the misses add up to roughly 15% of billed revenue — not that
every customer is 15% wrong. Your own numbers will differ; rerun `npm run validate` to reproduce these.

The models are TypeScript reimplementations, not scikit-learn or XGBoost, so absolute figures differ
slightly from a Python run on the same file.

## Project structure

```
src/
  lib/
    csv.ts          CSV parsing, delimiter detection, CSV export
    dataset.ts      column auto-detection, date/number parsing, transaction building
    features.ts     customer-month panel, 21-feature training and forecast rows
    models.ts       ridge, random forest, gradient boosting, ensemble pieces, metrics
    pipeline.ts     splits, model selection, corrections, labels, tiers
    demo.ts         seeded demo dataset and CSV template
    format.ts       currency/percentage/month formatting
  components/       upload, mapping, progress, results tabs, tables, charts, drawer
scripts/validate.ts headless end-to-end check used during development
```

## Publishing on GitHub

The repo includes `.github/workflows/deploy.yml`. Push to `main`, then in the repository open
**Settings → Pages** and set **Source** to **GitHub Actions**. The workflow builds the app and publishes
`dist/` to `https://<user>.github.io/<repo>/`. The Vite `base` is relative, so it works from that
sub-path without extra configuration.

## Credits

Built from the research paper *ForecastingFusion / TrendSense AI* by Harsh Thakkar, Maan Joshi and Rishi
Mistry (Karnavati University), under faculty guide Professor Deepali Kumari. The paper's reported results
on its own dataset were revenue MAE ₹240,663 / WAPE 38.6% / R² 0.811 and quantity MAE 125.4 / WAPE 36.4% /
R² 0.812, against naive baselines of 52.1% and 43.5% WAPE.

Forecasts are planning estimates, not guaranteed orders.
