import { useMemo, useState } from 'react';
import type { CustomerForecast, Status } from '../lib/pipeline';
import { fmtCompact, fmtInt, fmtMonth, fmtSignedPct } from '../lib/format';
import { STATUS_META, TIER_META } from '../lib/labels';
import { Sparkline } from './Charts';

type SortKey = 'forecast' | 'change' | 'name' | 'qty';

interface Props {
  customers: CustomerForecast[];
  statusFilter: Status | 'ALL';
  onStatusFilter: (s: Status | 'ALL') => void;
  onSelect: (c: CustomerForecast) => void;
}

const FILTERS: (Status | 'ALL')[] = ['ALL', 'RISING', 'SLOWING', 'STABLE', 'GONE QUIET'];

export function CustomerTable({ customers, statusFilter, onStatusFilter, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('forecast');
  const [visible, setVisible] = useState(60);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = customers.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (q && !c.name.toLowerCase().includes(q)) return false;
      return true;
    });
    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'change') return b.changePct - a.changePct;
      if (sort === 'qty') return b.forecastQuantity - a.forecastQuantity;
      return b.forecastRevenue - a.forecastRevenue;
    });
    return sorted;
  }, [customers, statusFilter, query, sort]);

  return (
    <div className="card customers-card">
      <div className="table-toolbar">
        <div className="filters">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              className={`filter-chip ${statusFilter === f ? 'is-active' : ''}`}
              onClick={() => {
                onStatusFilter(f);
                setVisible(60);
              }}
            >
              {f === 'ALL' ? 'All customers' : STATUS_META[f].label}
              <span className="filter-count">
                {f === 'ALL' ? customers.length : customers.filter((c) => c.status === f).length}
              </span>
            </button>
          ))}
        </div>
        <div className="toolbar-right">
          <input
            className="search"
            placeholder="Search customer…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisible(60);
            }}
          />
          <select className="sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="forecast">Sort: forecast revenue</option>
            <option value="change">Sort: change vs 3-mo avg</option>
            <option value="qty">Sort: forecast quantity</option>
            <option value="name">Sort: customer name</option>
          </select>
        </div>
      </div>

      <p className="table-note">
        Labels and “vs typical account” both compare each account with the median active account for the
        same forecast month, so a seasonal month does not mark every customer as slipping. Open a customer
        to see the raw change against their own trailing three months.
      </p>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Status</th>
              <th className="num">Forecast revenue</th>
              <th className="num">vs typical account</th>
              <th className="num">Momentum</th>
              <th className="num">Forecast qty</th>
              <th>Last order</th>
              <th>Trend</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, visible).map((c) => (
              <tr key={c.name} onClick={() => onSelect(c)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onSelect(c)}>
                <td>
                  <div className="cust-cell">
                    <span className={`tier tier-${TIER_META[c.tier].tone}`}>{c.tier}</span>
                    <span className="cust-name">{c.name}</span>
                  </div>
                </td>
                <td>
                  <span className={`status status-${STATUS_META[c.status].tone}`}>{STATUS_META[c.status].label}</span>
                </td>
                <td className="num strong">{fmtCompact(c.forecastRevenue)}</td>
                <td className={`num ${c.relativePct > 2 ? 'pos' : c.relativePct < -2 ? 'neg' : ''}`}>{fmtSignedPct(c.relativePct)}</td>
                <td className={`num ${c.momentum > 0.02 ? 'pos' : c.momentum < -0.02 ? 'neg' : ''}`}>{fmtSignedPct(c.momentum * 100)}</td>
                <td className="num">{fmtInt(c.forecastQuantity)}</td>
                <td className="muted-cell">{c.lastPurchase ? fmtMonth(c.lastPurchase) : '—'}</td>
                <td>
                  <Sparkline values={c.history} tone={c.status === 'GONE QUIET' ? 'rose' : c.status === 'SLOWING' ? 'gold' : 'teal'} />
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={8} className="empty-cell">No customers match this filter.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {rows.length > visible && (
        <div className="table-foot">
          <span>Showing {Math.min(visible, rows.length)} of {rows.length} customers</span>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setVisible((v) => v + 100)}>
            Show more
          </button>
        </div>
      )}
    </div>
  );
}
