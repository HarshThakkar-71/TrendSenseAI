import { useRef, useState } from 'react';
import { TEMPLATE_CSV } from '../lib/demo';
import { downloadFile } from './ui';

interface UploadProps {
  onFile: (file: File) => void;
  onText: (text: string, name: string) => void;
  onDemo: () => void;
  busy: boolean;
  busyLabel: string;
  error: string | null;
}

export function Upload({ onFile, onText, onDemo, busy, busyLabel, error }: UploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const readFile = (file: File) => {
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      onText('', file.name);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => onText(String(reader.result ?? ''), file.name);
    reader.readAsText(file);
  };

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <i className="pulse" /> Manufacturing intelligence · Research project
          </span>
          <h1>
            Know which customers are <span className="hl-up">booming</span>,{' '}
            <span className="hl-warn">going low</span> or <span className="hl-down">gone quiet</span>.
          </h1>
          <p className="lede">
            Upload one sales file. TrendSense AI builds a customer-month panel, trains and backtests ten
            regression configurations on a chronological split, then forecasts next month's revenue and
            quantity for every account — with a plain-language trend label you can act on.
          </p>
          <ul className="hero-points">
            <li><b>Next-month forecast</b> per customer, for revenue and units.</li>
            <li><b>Trend alerts</b> from momentum and recency, not gut feel.</li>
            <li><b>Honest accuracy</b> — MAE, RMSE, R² and WAPE against real baselines.</li>
            <li><b>Private by design</b> — every model runs inside your browser.</li>
          </ul>
        </div>

        <div className="hero-panel">
          <div
            className={`dropzone ${dragging ? 'is-dragging' : ''} ${busy ? 'is-busy' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) readFile(file);
            }}
            onClick={() => !busy && inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
            }}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.tsv,.txt"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) readFile(file);
                e.target.value = '';
              }}
            />
            <div className="dz-icon" aria-hidden>
              <svg viewBox="0 0 24 24" width="26" height="26">
                <path d="M12 16V4m0 0L7 9m5-5 5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </div>
            <div className="dz-title">{busy ? busyLabel : 'Drop your sales CSV here'}</div>
            <div className="dz-sub">{busy ? 'Crunching numbers locally — no upload, no waiting on a server.' : 'or click to browse · .csv, .tsv or .txt'}</div>
            {!busy && <div className="dz-cta">Choose file</div>}
          </div>

          {error && <div className="alert">{error}</div>}

          <div className="hero-actions">
            <button className="btn btn-ghost" onClick={onDemo} disabled={busy} type="button">
              Load demo dataset
              <span className="btn-note">200 customers · 24 months</span>
            </button>
            <button
              className="btn btn-link"
              type="button"
              onClick={() => downloadFile('trendsense-template.csv', TEMPLATE_CSV)}
            >
              Download CSV template
            </button>
          </div>

          <div className="needs">
            <span className="needs-label">Needs columns for</span>
            <div className="chips">
              <span className="chip">customer</span>
              <span className="chip">date</span>
              <span className="chip">revenue <i>or</i> price × quantity</span>
              <span className="chip">quantity</span>
            </div>
            <p className="fine">
              Names are detected automatically and you can remap them before training. Dates in
              DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD or “Jan 2024” all work.
            </p>
          </div>
        </div>
      </section>

      <section className="feature-grid">
        <article className="feature">
          <span className="feature-num">01</span>
          <h3>Forecast, not just history</h3>
          <p>Lag, rolling-average, momentum, recency, tenure and calendar features feed a next-month forecast for every account.</p>
        </article>
        <article className="feature">
          <span className="feature-num">02</span>
          <h3>Three questions, answered</h3>
          <p>Who is booming, who is slipping, and who has stopped ordering — with the revenue at stake on each.</p>
        </article>
        <article className="feature">
          <span className="feature-num">03</span>
          <h3>Models you can audit</h3>
          <p>Ridge, Random Forest, Gradient Boosting, Histogram GB and XGBoost-style models, compared on untouched months.</p>
        </article>
      </section>

      <section className="how">
        <h2>How the pipeline works</h2>
        <ol className="steps">
          <li><span>1</span><div><b>Ingest</b><p>Detect customer, date, quantity, revenue and price columns.</p></div></li>
          <li><span>2</span><div><b>Panel</b><p>Aggregate to customer-month; zero-demand months after the first purchase are kept.</p></div></li>
          <li><span>3</span><div><b>Features</b><p>Lags, rolling means, momentum, recency, tenure, month indicators.</p></div></li>
          <li><span>4</span><div><b>Regression</b><p>Ten candidates · raw, log and scale-normalised targets.</p></div></li>
          <li><span>5</span><div><b>Time-split test</b><p>Earlier months train, later months validate, newest months test.</p></div></li>
          <li><span>6</span><div><b>Tiers &amp; alerts</b><p>KEY / GROWTH / LOW plus RISING / SLOWING / STABLE / GONE QUIET.</p></div></li>
        </ol>
      </section>
    </>
  );
}
