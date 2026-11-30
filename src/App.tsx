import { useEffect, useMemo, useState } from 'react';
import { parseCsv, type ParsedCsv } from './lib/csv';
import {
  buildDataset,
  detectMapping,
  validateMapping,
  type ColumnMapping,
  type Dataset,
} from './lib/dataset';
import { buildDemoCsv } from './lib/demo';
import { runPipeline, type PipelineResult } from './lib/pipeline';
import { Brand } from './components/ui';
import { Upload } from './components/Upload';
import { Mapping } from './components/Mapping';
import { Progress } from './components/Progress';
import { Results } from './components/Results';

type Stage = 'upload' | 'mapping' | 'running' | 'results';

export default function App() {
  const [stage, setStage] = useState<Stage>('upload');
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [fileName, setFileName] = useState('');
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [progress, setProgress] = useState({ pct: 0, label: '' });

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [stage]);

  const loadText = (text: string, name: string) => {
    setError(null);
    if (/\.(xlsx|xls)$/i.test(name)) {
      setError('Excel workbooks are not read directly. In Excel choose File → Save As → CSV, then upload that file.');
      setStage('upload');
      return;
    }
    if (!text.trim()) {
      setError('That file appears to be empty.');
      setStage('upload');
      return;
    }
    const csv = parseCsv(text);
    if (!csv.headers.length || !csv.rows.length) {
      setError('No data rows found. The first line should be a header row followed by transactions.');
      setStage('upload');
      return;
    }
    setParsed(csv);
    setFileName(name);
    setMapping(detectMapping(csv.headers, csv.rows));
    setResult(null);
    setStage('mapping');
  };

  const handleDemo = () => {
    setBusy(true);
    setBusyLabel('Generating demo sales file…');
    setError(null);
    setTimeout(() => {
      try {
        const csv = buildDemoCsv();
        loadText(csv, 'demo-manufacturing-sales.csv');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not build the demo dataset.');
      } finally {
        setBusy(false);
        setBusyLabel('');
      }
    }, 40);
  };

  const preview: Dataset | null = useMemo(() => {
    if (!parsed || !mapping) return null;
    if (validateMapping(mapping)) return null;
    try {
      return buildDataset(parsed.headers, parsed.rows, mapping, fileName, parsed.delimiter);
    } catch {
      return null;
    }
  }, [parsed, mapping, fileName]);

  const mappingError = mapping ? validateMapping(mapping) : 'Choose a file first.';

  const run = async () => {
    if (!preview) return;
    setError(null);
    setStage('running');
    setProgress({ pct: 1, label: 'Reading the customer-month panel' });
    try {
      const res = await runPipeline(preview.txns, preview.quality, (pct, label) => {
        setProgress({ pct, label });
      });
      setResult(res);
      setStage('results');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Training failed unexpectedly.');
      setStage('mapping');
    }
  };

  const reset = () => {
    setStage('upload');
    setParsed(null);
    setMapping(null);
    setResult(null);
    setError(null);
    setProgress({ pct: 0, label: '' });
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="container topbar-inner">
          <Brand />
          <div className="topbar-right">
            <span className="topbar-note">Karnavati University · Research project</span>
            <span className="privacy-chip">Runs locally</span>
          </div>
        </div>
      </header>

      <main className="main">
        <div className="container">
          {stage === 'upload' && (
            <Upload
              onFile={() => undefined}
              onText={loadText}
              onDemo={handleDemo}
              busy={busy}
              busyLabel={busyLabel}
              error={error}
            />
          )}

          {stage === 'mapping' && parsed && mapping && (
            <Mapping
              fileName={fileName}
              headers={parsed.headers}
              previewRows={parsed.rows.slice(0, 5)}
              rowCount={parsed.rows.length}
              mapping={mapping}
              onChange={setMapping}
              preview={preview}
              onRun={run}
              onBack={reset}
              error={mappingError ?? error}
            />
          )}

          {stage === 'running' && <Progress pct={progress.pct} label={progress.label} />}

          {stage === 'results' && result && mapping && parsed && (
            <Results result={result} mapping={mapping} headers={parsed.headers} onReset={reset} />
          )}
        </div>
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <div>
            <Brand compact />
            <p>
              TrendSense AI · Customer-level sales forecasting and purchasing trend intelligence.
            </p>
          </div>
          <div className="footer-credits">
            <span>Harsh Thakkar · Maan Joshi · Rishi Mistry</span>
            <span>Karnavati University · Faculty guide: Professor Deepali Kumari</span>
            <span className="fine">Forecasts are planning estimates, not guaranteed orders.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
