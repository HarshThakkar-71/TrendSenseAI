import { fmtCompact, fmtMonth } from '../lib/format';
import type { HistoryPoint } from '../lib/pipeline';

export function TrendChart({ history }: { history: HistoryPoint[] }) {
  const W = 960;
  const H = 320;
  const padL = 74;
  const padR = 30;
  const padT = 26;
  const padB = 42;
  const n = history.length;
  const maxV = Math.max(...history.map((h) => Math.max(h.actual ?? 0, h.forecast ?? 0)), 1) * 1.08;

  const x = (i: number) => padL + (i / Math.max(1, n - 1)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - v / maxV) * (H - padT - padB);

  const actualPoints = history
    .map((h, i) => (h.actual != null ? `${x(i)},${y(h.actual)}` : null))
    .filter(Boolean) as string[];
  const lastActualIdx = history.reduce((acc, h, i) => (h.actual != null ? i : acc), -1);
  const forecastIdx = n - 1;
  const forecastPoint = history[forecastIdx];

  const areaPath = actualPoints.length
    ? `M ${x(0)},${H - padB} L ${actualPoints.join(' L ')} L ${x(lastActualIdx)},${H - padB} Z`
    : '';
  const linePath = actualPoints.length ? `M ${actualPoints.join(' L ')}` : '';

  const ticks = 4;
  const xLabelEvery = Math.max(1, Math.ceil(n / 9));

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Monthly revenue history with next-month forecast">
        <defs>
          <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#2dd4bf" stopOpacity="0" />
          </linearGradient>
        </defs>

        {Array.from({ length: ticks + 1 }, (_, i) => {
          const v = (maxV / ticks) * i;
          return (
            <g key={i}>
              <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="#1a2431" strokeWidth="1" />
              <text x={padL - 12} y={y(v) + 4} textAnchor="end" className="chart-axis">
                {fmtCompact(v)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#revFill)" />}
        {linePath && <path d={linePath} fill="none" stroke="#2dd4bf" strokeWidth="2.4" strokeLinejoin="round" />}

        {lastActualIdx >= 0 && forecastPoint.forecast != null && (
          <>
            <path
              d={`M ${x(lastActualIdx)},${y(history[lastActualIdx].actual ?? 0)} L ${x(forecastIdx)},${y(forecastPoint.forecast)}`}
              fill="none"
              stroke="#f4c15d"
              strokeWidth="2.2"
              strokeDasharray="6 6"
            />
            <circle cx={x(forecastIdx)} cy={y(forecastPoint.forecast)} r="5" fill="#f4c15d" />
            <text x={x(forecastIdx) - 8} y={y(forecastPoint.forecast) - 12} textAnchor="end" className="chart-callout">
              {fmtCompact(forecastPoint.forecast)}
            </text>
          </>
        )}

        {lastActualIdx >= 0 && (
          <circle cx={x(lastActualIdx)} cy={y(history[lastActualIdx].actual ?? 0)} r="4" fill="#2dd4bf" />
        )}

        {history.map((h, i) =>
          i % xLabelEvery === 0 || i === n - 1 ? (
            <text key={h.month} x={x(i)} y={H - 14} textAnchor="middle" className="chart-axis">
              {fmtMonth(h.month)}
            </text>
          ) : null,
        )}
      </svg>
      <div className="legend">
        <span><i className="dot dot-teal" /> Actual monthly revenue</span>
        <span><i className="dot dot-gold" /> Forecast</span>
      </div>
    </div>
  );
}

export function Sparkline({ values, tone = 'teal' }: { values: number[]; tone?: 'teal' | 'rose' | 'gold' }) {
  const w = 132;
  const h = 36;
  const pts = values.slice(-14);
  if (!pts.length) return null;
  const max = Math.max(...pts, 1);
  const step = w / Math.max(1, pts.length - 1);
  const d = pts.map((v, i) => `${i * step},${h - (v / max) * (h - 4) - 2}`).join(' L ');
  return (
    <svg className={`spark spark-${tone}`} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <path d={`M ${d}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

export function WapeBars({
  rows,
  bestId,
}: {
  rows: { id: string; name: string; test: { wape: number }; best: boolean }[];
  bestId: string;
}) {
  const max = Math.max(...rows.map((r) => r.test.wape), 1);
  return (
    <div className="wape-bars">
      {rows.map((r) => (
        <div className={`wape-row ${r.id === bestId ? 'is-best' : ''}`} key={r.id}>
          <span className="wape-name">{r.name}</span>
          <span className="wape-track">
            <span className="wape-fill" style={{ width: `${Math.max(2, (r.test.wape / max) * 100)}%` }} />
          </span>
          <span className="wape-value">{r.test.wape.toFixed(1)}%</span>
        </div>
      ))}
    </div>
  );
}

export function MonthBars({ values, forecast }: { values: number[]; forecast: number }) {
  const series = [...values.map((v) => ({ value: v, forecast: false })), { value: forecast, forecast: true }];
  const shown = series.slice(-13);
  const max = Math.max(...shown.map((s) => s.value), 1);
  return (
    <div className="month-bars">
      {shown.map((s, i) => (
        <div className={`month-bar ${s.forecast ? 'is-forecast' : ''}`} key={i}>
          <span style={{ height: `${Math.max(2, (s.value / max) * 100)}%` }} title={fmtCompact(s.value)} />
        </div>
      ))}
    </div>
  );
}
