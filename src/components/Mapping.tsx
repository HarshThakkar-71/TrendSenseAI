import type { ColumnMapping, Dataset } from '../lib/dataset';
import { fmtInt } from '../lib/format';
import { Card, SectionHead } from './ui';

interface MappingProps {
  fileName: string;
  headers: string[];
  previewRows: string[][];
  rowCount: number;
  mapping: ColumnMapping;
  onChange: (m: ColumnMapping) => void;
  preview: Dataset | null;
  onRun: () => void;
  onBack: () => void;
  error: string | null;
}

const ROLES: { key: keyof ColumnMapping; label: string; optional?: boolean }[] = [
  { key: 'customer', label: 'Customer / client' },
  { key: 'date', label: 'Invoice date' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'revenue', label: 'Revenue / amount' },
  { key: 'price', label: 'Unit price', optional: true },
];

export function Mapping({
  fileName,
  headers,
  previewRows,
  rowCount,
  mapping,
  onChange,
  preview,
  onRun,
  onBack,
  error,
}: MappingProps) {
  const setRole = (role: keyof ColumnMapping, value: number) => {
    const next = { ...mapping, [role]: value };
    if (role === 'price' && mapping.revenue < 0) next.revenue = -2;
    if (role === 'revenue' && value < 0 && mapping.price < 0) next.revenue = -1;
    onChange(next);
  };

  const revenueValue = mapping.revenue === -2 ? -2 : mapping.revenue;

  return (
    <section className="section">
      <SectionHead
        title="Review your dataset"
        note="TrendSense detected these columns from the file. Correct anything that looks wrong, then run the forecast."
        action={
          <button className="btn btn-link" onClick={onBack} type="button">
            ← Choose another file
          </button>
        }
      />

      <div className="grid-2">
        <Card>
          <div className="card-head">
            <h3>{fileName}</h3>
            <span className="tag">{fmtInt(rowCount)} rows · {headers.length} columns</span>
          </div>

          <div className="mapping-list">
            {ROLES.map((role) => (
              <label className="mapping-row" key={role.key}>
                <span>
                  {role.label}
                  {role.optional && <i className="optional">optional</i>}
                </span>
                <select
                  value={role.key === 'revenue' ? revenueValue : mapping[role.key]}
                  onChange={(e) => setRole(role.key, Number(e.target.value))}
                >
                  <option value={-1}>— not in file —</option>
                  {role.key === 'revenue' && <option value={-2}>Compute as price × quantity</option>}
                  {headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          <div className="preview-table">
            <table>
              <thead>
                <tr>
                  {headers.slice(0, 7).map((h, i) => (
                    <th key={i}>{h || `Column ${i + 1}`}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.slice(0, 4).map((row, i) => (
                  <tr key={i}>
                    {row.slice(0, 7).map((c, j) => (
                      <td key={j}>{c || '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="stack">
          <Card>
            <h3>What this file will produce</h3>
            {preview ? (
              <>
                <div className="mini-stats">
                  <div><span>Customers</span><b>{fmtInt(preview.quality.customers)}</b></div>
                  <div><span>Months</span><b>{fmtInt(preview.quality.months)}</b></div>
                  <div><span>Invoices used</span><b>{fmtInt(preview.quality.rowsUsed)}</b></div>
                  <div><span>Skipped</span><b>{fmtInt(preview.quality.rowsSkipped)}</b></div>
                </div>
                <p className="fine">
                  Period {preview.quality.dateFrom} → {preview.quality.dateTo}.
                  {preview.quality.rowsSkipped > 0 && (
                    <> {fmtInt(preview.quality.rowsSkipped)} rows were skipped because the customer or date was missing.</>
                  )}
                  {preview.quality.revenueComputed > 0 && (
                    <> Revenue was computed from price × quantity for {fmtInt(preview.quality.revenueComputed)} rows.</>
                  )}
                </p>
                {preview.quality.months < 6 && (
                  <div className="alert">Only {preview.quality.months} months detected — at least 6 are needed for a time-based train / validate / test split.</div>
                )}
              </>
            ) : (
              <p className="fine">Map a customer, date and revenue column to see the dataset summary.</p>
            )}
          </Card>

          <Card className="run-card">
            <h3>Ready when you are</h3>
            <p className="fine">
              Training runs locally and takes a few seconds. The newest months are held back as an untouched
              test block, so the accuracy you see is measured on data the model never learned from.
            </p>
            {error && <div className="alert">{error}</div>}
            <button className="btn btn-primary btn-wide" onClick={onRun} type="button" disabled={!preview}>
              Run forecast →
            </button>
          </Card>
        </div>
      </div>
    </section>
  );
}
