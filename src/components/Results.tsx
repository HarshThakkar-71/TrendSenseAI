import { useState } from 'react';
import type { ColumnMapping } from '../lib/dataset';
import { toCsv } from '../lib/csv';
import { fmtCompact, fmtInt, fmtMonth, fmtPct, fmtSignedPct } from '../lib/format';
import { STATUS_META, TIER_META } from '../lib/labels';
import type { CustomerForecast, PipelineResult, Status } from '../lib/pipeline';
import { CustomerDrawer } from './CustomerDrawer';
import { CustomerTable } from './CustomerTable';
import { DataTab } from './DataTab';
import { ModelsTab } from './ModelsTab';
import { TrendChart } from './Charts';
import { Card, downloadFile, SectionHead } from './ui';

interface Props {
  result: PipelineResult;
  mapping: ColumnMapping;
  headers: string[];
  onReset: () => void;
}

type Tab = 'overview' | 'customers' | 'models' | 'data';

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'customers', label: 'Customers' },
  { id: 'models', label: 'Model results' },
  { id: 'data', label: 'Dataset & method' },
];

export function Results({ result, mapping, headers, onReset }: Props) {
  const [tab, setTab] = useState<Tab>('overview');
  const [statusFilter, setStatusFilter] = useState<Status | 'ALL'>('ALL');
  const [selected, setSelected] = useState<CustomerForecast | null>(null);

  const { quality, totals, counts, tierCounts } = result;
  const bestRevenue = result.revenue;
  const improvement = bestRevenue.baselineTest.wape - bestRevenue.bestTest.wape;

  const rising = result.customers
    .filter((c) => c.status === 'RISING')
    .sort((a, b) => b.forecastRevenue - b.recent3 - (a.forecastRevenue - a.recent3))
    .slice(0, 5);

  const atRisk = result.customers
    .filter((c) => c.status === 'SLOWING' || c.status === 'GONE QUIET')
    .sort((a, b) => b.recent3 - b.forecastRevenue - (a.recent3 - a.forecastRevenue))
    .slice(0, 5);

  const openStatus = (s: Status) => {
    setStatusFilter(s);
    setTab('customers');
  };

  const exportForecast = () => {
    const rows = [...result.customers]
      .sort((a, b) => b.forecastRevenue - a.forecastRevenue)
      .map((c) => [
        c.name,
        c.tier,
        c.status,
        Math.round(c.forecastRevenue),
        Math.round(c.forecastQuantity),
        Math.round(c.recent3),
        (c.momentum * 100).toFixed(1),
        c.relativePct.toFixed(1),
        c.changePct.toFixed(1),
        c.lastPurchase ?? '',
        c.recency,
      ]);
    downloadFile(
      `trendsense-forecast-${result.forecastMonth}.csv`,
      toCsv(
        ['Customer', 'Tier', 'Status', `Forecast revenue ${result.forecastMonth}`, 'Forecast quantity', 'Last 3-mo avg', 'Momentum %', 'Vs typical account %', 'Change vs own 3-mo avg %', 'Last purchase', 'Months since last order'],
        rows,
      ),
    );
  };

  const exportHistory = () => {
    downloadFile(
      `trendsense-monthly-history-${result.forecastMonth}.csv`,
      toCsv(
        ['Month', 'Revenue', 'Forecast', 'Active customers'],
        result.history.map((h) => [h.month, h.actual != null ? Math.round(h.actual) : '', h.forecast != null ? Math.round(h.forecast) : '', h.activeCustomers]),
      ),
    );
  };

  return (
    <>
      <section className="results-head">
        <div>
          <span className="eyebrow"><i className="pulse" /> Forecast ready</span>
          <h1>Next month: {fmtMonth(result.forecastMonth)}</h1>
          <p className="results-sub">
            {quality.fileName} · {fmtInt(quality.customers)} customers · {fmtMonth(quality.dateFrom)} → {fmtMonth(quality.dateTo)}
          </p>
        </div>
        <div className="head-actions">
          <button className="btn btn-primary" onClick={exportForecast} type="button">Export forecast CSV</button>
          <button className="btn btn-ghost" onClick={exportHistory} type="button">Export monthly history</button>
          <button className="btn btn-link" onClick={onReset} type="button">New dataset</button>
        </div>
      </section>

      <nav className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab ${tab === t.id ? 'is-active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.id === 'customers' && <span className="tab-badge">{result.customers.length}</span>}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <div className="stack-lg">
          <div className="kpi-grid">
            <Card className="kpi-card">
              <span className="kpi-label">Forecast revenue · {fmtMonth(result.forecastMonth)}</span>
              <span className="kpi-value">{fmtCompact(totals.forecastRevenue)}</span>
              <span className="kpi-sub">{fmtInt(quality.customers)} customers · {fmtInt(totals.forecastQuantity)} units</span>
            </Card>
            <Card className="kpi-card">
              <span className="kpi-label">Vs last month's actual</span>
              <span className={`kpi-value ${totals.growthPct >= 0 ? 'tone-up' : 'tone-down'}`}>{fmtSignedPct(totals.growthPct)}</span>
              <span className="kpi-sub">{fmtCompact(totals.lastMonthRevenue)} billed in {fmtMonth(result.months[result.months.length - 1])}</span>
            </Card>
            <Card className="kpi-card">
              <span className="kpi-label">Booming accounts</span>
              <span className="kpi-value tone-up">{counts.RISING}</span>
              <span className="kpi-sub">{counts.SLOWING} going low · {counts['GONE QUIET']} stopped</span>
            </Card>
            <Card className="kpi-card">
              <span className="kpi-label">Revenue model error (WAPE)</span>
              <span className="kpi-value">{fmtPct(bestRevenue.bestTest.wape)}</span>
              <span className="kpi-sub">
                {bestRevenue.bestName} · {improvement > 0 ? `${fmtPct(improvement)} better than baseline` : `${fmtPct(-improvement)} worse than baseline`}
              </span>
              <span className="kpi-sub">
                Lower is better — misses add up to this share of total billed revenue, not a per-customer error
              </span>
            </Card>
          </div>

          <div className="status-grid">
            {(['RISING', 'SLOWING', 'STABLE', 'GONE QUIET'] as Status[]).map((s) => {
              const meta = STATUS_META[s];
              return (
                <button key={s} type="button" className={`status-card tone-${meta.tone}`} onClick={() => openStatus(s)}>
                  <span className="status-card-top">
                    <i className="dot" />
                    {meta.label}
                    <b>{counts[s]}</b>
                  </span>
                  <span className="status-card-blurb">{meta.blurb}</span>
                  <span className="status-card-meta">
                    {result.customers.length ? Math.round((counts[s] / result.customers.length) * 100) : 0}% of accounts →
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid-2 wide-left">
            <Card className="chart-card">
              <div className="card-head">
                <div>
                  <h3>Monthly revenue, with next month forecast</h3>
                  <p className="card-sub">Company-wide totals · only the last token is predicted</p>
                </div>
                <span className="tag">{result.months.length} months</span>
              </div>
              <TrendChart history={result.history} />
            </Card>

            <Card>
              <h3>Winning models</h3>
              <div className="winner">
                <span className="winner-kicker">Revenue</span>
                <b>{result.revenue.bestName}</b>
                <div className="winner-row">
                  <span>Test WAPE {fmtPct(result.revenue.bestTest.wape)}</span>
                  <span>R² {result.revenue.bestTest.r2.toFixed(3)}</span>
                </div>
                <div className="track"><span style={{ width: `${Math.min(100, result.revenue.bestTest.wape)}%` }} /></div>
                <span className="fine">Baseline {fmtPct(result.revenue.baselineTest.wape)}</span>
              </div>
              <div className="winner">
                <span className="winner-kicker">Quantity</span>
                <b>{result.quantity.bestName}</b>
                <div className="winner-row">
                  <span>Test WAPE {fmtPct(result.quantity.bestTest.wape)}</span>
                  <span>R² {result.quantity.bestTest.r2.toFixed(3)}</span>
                </div>
                <div className="track"><span style={{ width: `${Math.min(100, result.quantity.bestTest.wape)}%` }} /></div>
                <span className="fine">Baseline {fmtPct(result.quantity.baselineTest.wape)}</span>
              </div>
              <div className="winner-foot">
                <span>KEY {tierCounts.KEY} · GROWTH {tierCounts.GROWTH} · LOW {tierCounts.LOW}</span>
                <button className="btn btn-link btn-sm" type="button" onClick={() => setTab('models')}>All ten models →</button>
              </div>
            </Card>
          </div>

          <div className="grid-2">
            <Card>
              <SectionHead title="Booming accounts" note="Forecast above their recent buying norm — the strongest gains first." />
              <ul className="mover-list">
                {rising.map((c) => (
                  <li key={c.name} onClick={() => setSelected(c)}>
                    <span className={`tier tier-${TIER_META[c.tier].tone}`}>{c.tier}</span>
                    <span className="mover-name">{c.name}</span>
                    <span className="mover-fig pos">{fmtCompact(c.forecastRevenue)}</span>
                    <span className="mover-delta pos">{fmtSignedPct(c.relativePct)}</span>
                  </li>
                ))}
                {!rising.length && <li className="mover-empty">No account is forecast to rise next month.</li>}
              </ul>
            </Card>

            <Card>
              <SectionHead title="Needs attention" note="Slowing or stopped accounts, ranked by the monthly revenue at stake." />
              <ul className="mover-list">
                {atRisk.map((c) => (
                  <li key={c.name} onClick={() => setSelected(c)}>
                    <span className={`status status-${STATUS_META[c.status].tone}`}>{STATUS_META[c.status].short}</span>
                    <span className="mover-name">{c.name}</span>
                    <span className="mover-fig">{fmtCompact(c.forecastRevenue)}</span>
                    <span className={`mover-delta ${c.relativePct < 0 ? 'neg' : ''}`}>{fmtSignedPct(c.relativePct)}</span>
                  </li>
                ))}
                {!atRisk.length && <li className="mover-empty">Every account is forecast to hold or grow.</li>}
              </ul>
            </Card>
          </div>
        </div>
      )}

      {tab === 'customers' && (
        <CustomerTable
          customers={result.customers}
          statusFilter={statusFilter}
          onStatusFilter={setStatusFilter}
          onSelect={setSelected}
        />
      )}

      {tab === 'models' && <ModelsTab result={result} />}

      {tab === 'data' && <DataTab result={result} mapping={mapping} headers={headers} quality={quality} />}

      <CustomerDrawer customer={selected} forecastMonth={result.forecastMonth} onClose={() => setSelected(null)} />
    </>
  );
}
