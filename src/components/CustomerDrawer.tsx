import { useEffect } from 'react';
import { fmtCompact, fmtInt, fmtMonth, fmtSignedPct } from '../lib/format';
import { STATUS_META, TIER_META } from '../lib/labels';
import type { CustomerForecast } from '../lib/pipeline';
import { MonthBars } from './Charts';

interface Props {
  customer: CustomerForecast | null;
  forecastMonth: string;
  onClose: () => void;
}

export function CustomerDrawer({ customer, forecastMonth, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!customer) return null;
  const meta = STATUS_META[customer.status];

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${customer.name} forecast`}>
        <button className="drawer-close" onClick={onClose} type="button" aria-label="Close">
          ✕
        </button>

        <div className="drawer-head">
          <span className={`tier tier-${TIER_META[customer.tier].tone}`}>{customer.tier}</span>
          <h2>{customer.name}</h2>
          <span className={`status status-${meta.tone}`}>{meta.label}</span>
        </div>

        <p className="drawer-blurb">{meta.blurb} {meta.action}</p>

        <div className="mini-stats four">
          <div><span>Forecast · {fmtMonth(forecastMonth)}</span><b>{fmtCompact(customer.forecastRevenue)}</b></div>
          <div><span>Last 3-mo avg</span><b>{fmtCompact(customer.recent3)}</b></div>
          <div><span>Vs own 3-mo avg</span><b className={customer.changePct > 2 ? 'pos' : customer.changePct < -2 ? 'neg' : ''}>{fmtSignedPct(customer.changePct)}</b></div>
          <div><span>Forecast qty</span><b>{fmtInt(customer.forecastQuantity)}</b></div>
        </div>

        <h4 className="drawer-sub">Monthly revenue · last 12 months + forecast</h4>
        <MonthBars values={customer.history} forecast={customer.forecastRevenue} />
        <div className="drawer-legend">
          <span><i className="dot dot-teal" /> Actual</span>
          <span><i className="dot dot-gold" /> Forecast</span>
        </div>

        <table className="kv-table">
          <tbody>
            <tr><th>vs typical account</th><td className={customer.relativePct > 2 ? 'pos' : customer.relativePct < -2 ? 'neg' : ''}>{fmtSignedPct(customer.relativePct)}</td></tr>
            <tr><th>Change vs own 3-mo avg</th><td>{fmtSignedPct(customer.changePct)}</td></tr>
            <tr><th>6-month momentum</th><td className={customer.momentum > 0.02 ? 'pos' : customer.momentum < -0.02 ? 'neg' : ''}>{fmtSignedPct(customer.momentum * 100)}</td></tr>
            <tr><th>Prior 3-mo avg</th><td>{fmtCompact(customer.prior3)}</td></tr>
            <tr><th>Last purchase</th><td>{customer.lastPurchase ? fmtMonth(customer.lastPurchase) : 'never'}</td></tr>
            <tr><th>Months since last order</th><td>{customer.recency}</td></tr>
            <tr><th>Observed tenure</th><td>{customer.tenure} months</td></tr>
            <tr><th>Revenue tier</th><td>{customer.tier} — {TIER_META[customer.tier].blurb}</td></tr>
          </tbody>
        </table>

        <p className="fine">
          Forecasts are planning estimates, not guaranteed orders. The label is a rule-based alert derived
          from the model output and recent order history.
        </p>
      </aside>
    </div>
  );
}
