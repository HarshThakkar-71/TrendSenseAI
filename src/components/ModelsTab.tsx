import { fmtCompact, fmtInt, fmtPct } from '../lib/format';
import type { TargetResult } from '../lib/pipeline';
import { WapeBars } from './Charts';
import { Card } from './ui';

function TargetPanel({ res, unit }: { res: TargetResult; unit: 'currency' | 'units' }) {
  const fmt = unit === 'currency' ? fmtCompact : fmtInt;
  const improvement = res.baselineTest.wape - res.bestTest.wape;
  const beating = improvement > 0;

  return (
    <Card className="models-panel">
      <div className="card-head">
        <div>
          <span className="panel-kicker">{res.target === 'revenue' ? 'Revenue forecast' : 'Quantity forecast'}</span>
          <h3>{res.bestName}</h3>
        </div>
        <span className="tag tag-accent">selected on validation</span>
      </div>

      <div className="mini-stats four">
        <div><span>Test WAPE</span><b>{fmtPct(res.bestTest.wape)}</b></div>
        <div><span>MAE</span><b>{fmt(res.bestTest.mae)}</b></div>
        <div><span>RMSE</span><b>{fmt(res.bestTest.rmse)}</b></div>
        <div><span>R²</span><b>{res.bestTest.r2.toFixed(3)}</b></div>
      </div>

      <p className="fine">
        Baseline ({res.baselineName}) scores {fmtPct(res.baselineTest.wape)} WAPE on the same untouched months —{' '}
        {beating ? (
          <b className="pos">{fmtPct(improvement)} lower error</b>
        ) : (
          <b className="neg">the baseline is better here</b>
        )}
        . Lower WAPE is better; R² is explained variance, not accuracy.
      </p>

      <p className="fine">
        <b>Adjustments:</b>{' '}
        {res.bestBlend < 0.999 || Math.abs(res.bestCalibration - 1) > 0.001 || res.bestHurdle ? (
          <>
            {res.bestBlend < 0.999 && (
              <>{Math.round(res.bestBlend * 100)}% model output blended with {Math.round((1 - res.bestBlend) * 100)}% of the trailing three-month level; </>
            )}
            {Math.abs(res.bestCalibration - 1) > 0.001 && (
              <>predictions scaled ×{res.bestCalibration.toFixed(2)} to remove systematic bias; </>
            )}
            {res.bestHurdle && <>accounts that look likely to stop buying trimmed by a fitted probability; </>}
            each was chosen on the validation months only, and kept only when it cut their error clearly.
          </>
        ) : (
          <>none needed — the raw model output already scored best on validation.</>
        )}
      </p>

      <WapeBars rows={res.rows} bestId={res.bestId} />

      <div className="table-wrap">
        <table className="data-table compact">
          <thead>
            <tr>
              <th>Model</th>
              <th>Family</th>
              <th className="num">Val WAPE</th>
              <th className="num">Test MAE</th>
              <th className="num">Test RMSE</th>
              <th className="num">Test R²</th>
              <th className="num">Test WAPE</th>
            </tr>
          </thead>
          <tbody>
            {res.rows.map((r) => (
              <tr key={r.id} className={r.best ? 'is-best' : ''}>
                <td>
                  {r.best && <span className="star">★</span>} {r.name}
                </td>
                <td className="muted-cell">{r.family}</td>
                <td className="num">{fmtPct(r.val.wape)}</td>
                <td className="num">{unit === 'currency' ? fmtCompact(r.test.mae) : fmtInt(r.test.mae)}</td>
                <td className="num">{unit === 'currency' ? fmtCompact(r.test.rmse) : fmtInt(r.test.rmse)}</td>
                <td className="num">{r.test.r2.toFixed(3)}</td>
                <td className="num strong">{fmtPct(r.test.wape)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function ModelsTab({ result }: { result: import('../lib/pipeline').PipelineResult }) {
  return (
    <div className="stack-lg">
      <div className="note-block">
        <h3>How to read this</h3>
        <p>
          Each model is trained on the oldest months and scored on the validation block; the winner by
          validation WAPE is then refit on train + validation and reported on the newest, untouched test
          months. That keeps model selection and final reporting separate, so future months never leak into
          training. Test metrics therefore come from a refit, which can move the ranking slightly — the
          validation column is the one used to choose.
        </p>
        <p>
          <b>What the error number means.</b> WAPE aggregates the absolute miss across every customer-month and
          divides it by total actual value, so large accounts count in proportion to their size. A revenue WAPE of
          63% means the forecasts were wrong by about 63% of all revenue added together — not that every customer
          was 63% off. A few large accounts that stop buying, or one-off spikes, account for most of it. 0% is
          perfect, and the two baselines show what a no-model guess scores on the same months, so the comparison is
          the number to trust, not the raw percentage.
        </p>
        <p>
          Tree models are fitted on each customer's change relative to their trailing three-month level and
          rescaled afterwards. Without that, leaves average accounts that differ in size by orders of
          magnitude and the ensembles lose to a naive baseline. A top-3 ensemble averages the three models
          with the lowest validation error, because averaging different families cancels part of each one's
          month-to-month noise. All ten configurations run in your browser as TypeScript reimplementations;
          this is not a wrapper around scikit-learn or XGBoost, so absolute numbers will differ slightly from
          a Python run on the same file.
        </p>
      </div>
      <div className="grid-2">
        <TargetPanel res={result.revenue} unit="currency" />
        <TargetPanel res={result.quantity} unit="units" />
      </div>
    </div>
  );
}
