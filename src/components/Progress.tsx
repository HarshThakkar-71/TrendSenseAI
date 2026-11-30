interface ProgressProps {
  pct: number;
  label: string;
}

const PHASES = [
  { at: 4, text: 'Build the customer-month panel' },
  { at: 10, text: 'Engineer lag, rolling and recency features' },
  { at: 12, text: 'Compare models on revenue (chronological split)' },
  { at: 50, text: 'Compare models on quantity' },
  { at: 90, text: 'Refit the winners on the full history' },
  { at: 95, text: 'Score customers and assign trend labels' },
];

export function Progress({ pct, label }: ProgressProps) {
  return (
    <section className="section progress-screen">
      <div className="progress-card">
        <span className="eyebrow"><i className="pulse" /> Training in your browser</span>
        <h1>Building your forecast</h1>
        <p className="lede">
          Ten model configurations per target, two chronological refits each. Nothing leaves this computer.
        </p>

        <div className="progress-bar" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${Math.max(3, pct)}%` }} />
        </div>
        <div className="progress-meta">
          <span>{label || 'Starting…'}</span>
          <b>{Math.round(pct)}%</b>
        </div>

        <ul className="progress-steps">
          {PHASES.map((phase) => {
            const done = pct >= phase.at + 0.5;
            const active = pct >= phase.at && !done;
            return (
              <li key={phase.text} className={done ? 'done' : active ? 'active' : ''}>
                <i>{done ? '✓' : ''}</i>
                {phase.text}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
