import type { ColumnMapping, DatasetQuality } from '../lib/dataset';
import { fmtInt, fmtMonth } from '../lib/format';
import { FEATURE_DESCRIPTIONS } from '../lib/labels';
import type { PipelineResult } from '../lib/pipeline';
import { Card } from './ui';

interface Props {
  result: PipelineResult;
  mapping: ColumnMapping;
  headers: string[];
  quality: DatasetQuality;
}

const ROLE_LABEL: { key: keyof ColumnMapping; label: string }[] = [
  { key: 'customer', label: 'Customer' },
  { key: 'date', label: 'Date' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'revenue', label: 'Revenue' },
  { key: 'price', label: 'Unit price' },
];

export function DataTab({ result, mapping, headers, quality }: Props) {
  const mappingLabel = (key: keyof ColumnMapping) => {
    if (key === 'revenue' && mapping.revenue === -2) return 'computed as price × quantity';
    if (key === 'revenue' && mapping.revenue === -1) return 'missing — derived';
    const idx = mapping[key];
    return idx >= 0 ? headers[idx] || `Column ${idx + 1}` : 'not used';
  };

  return (
    <div className="grid-2">
      <div className="stack">
        <Card>
          <h3>Column mapping</h3>
          <table className="kv-table">
            <tbody>
              {ROLE_LABEL.map((r) => (
                <tr key={r.key}>
                  <th>{r.label}</th>
                  <td>{mappingLabel(r.key)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="fine">Detected automatically from header names and sample values, then editable before training.</p>
        </Card>

        <Card>
          <h3>File quality</h3>
          <div className="mini-stats">
            <div><span>Rows read</span><b>{fmtInt(quality.rowsRead)}</b></div>
            <div><span>Invoice lines used</span><b>{fmtInt(quality.rowsUsed)}</b></div>
            <div><span>Skipped</span><b>{fmtInt(quality.rowsSkipped)}</b></div>
            <div><span>Negative values clamped</span><b>{fmtInt(quality.negativeRevenue)}</b></div>
          </div>
          <p className="fine">
            {quality.customers} customers across {quality.months} months ({fmtMonth(quality.dateFrom)} →{' '}
            {fmtMonth(quality.dateTo)}). Rows are aggregated to one customer-month record before modelling.
          </p>
        </Card>

        <Card>
          <h3>Chronological split</h3>
          <div className="mini-stats four">
            <div><span>Train rows</span><b>{fmtInt(result.split.trainRows)}</b></div>
            <div><span>Validation</span><b>{fmtInt(result.split.valRows)}</b></div>
            <div><span>Test</span><b>{fmtInt(result.split.testRows)}</b></div>
            <div><span>Features</span><b>{result.split.features}</b></div>
          </div>
          <p className="fine">
            Oldest months train, the middle block validates, the newest block is held back for the final
            score. {result.split.sampled ? 'Large file: training rows were sampled for speed; validation and test are complete.' : 'Every available training row was used.'}
          </p>
        </Card>
      </div>

      <div className="stack">
        <Card>
          <h3>Feature set</h3>
          <p className="fine">
            Every feature only uses information available up to the forecast origin month; the following
            month's actual value is used solely as the target.
          </p>
          <table className="kv-table tight">
            <tbody>
              {FEATURE_DESCRIPTIONS.map((f) => (
                <tr key={f.name}>
                  <th><code>{f.name}</code></th>
                  <td>{f.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card>
          <h3>Labels are decision support</h3>
          <p className="fine">
            <b>KEY / GROWTH / LOW</b> tier customers by their share of forecast revenue (first 80%, next 15%,
            remainder). <b>Booming / Going low / Steady / Stopped</b> combine forecast momentum with recency
            (two or more months without an order counts as stopped). A quiet account may simply buy on a
            longer cycle, and a falling forecast is not proof of churn — review before acting.
          </p>
        </Card>

        <Card>
          <h3>Privacy</h3>
          <p className="fine">
            The file is read with your browser's FileReader and never uploaded. Models, metrics and labels
            are computed on this device. Refreshing the page clears everything.
          </p>
        </Card>
      </div>
    </div>
  );
}
