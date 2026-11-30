/**
 * Headless validation of the full pipeline: generates the demo CSV, parses it
 * like a real upload, trains every candidate model and prints the evaluation.
 * Run with: npm run validate
 */
import { parseCsv } from '../src/lib/csv';
import { buildDataset, detectMapping } from '../src/lib/dataset';
import { buildDemoCsv } from '../src/lib/demo';
import { runPipeline } from '../src/lib/pipeline';

async function main() {
  const started = Date.now();
  const csv = buildDemoCsv();
  console.log(`demo csv: ${(csv.length / 1024 / 1024).toFixed(2)} MB`);

  const parsed = parseCsv(csv);
  console.log(`rows parsed: ${parsed.rows.length}, columns: ${parsed.headers.length}`);

  const mapping = detectMapping(parsed.headers, parsed.rows);
  console.log('detected mapping:', mapping);

  const dataset = buildDataset(parsed.headers, parsed.rows, mapping, 'demo.csv', parsed.delimiter);
  console.log('quality:', dataset.quality);

  const result = await runPipeline(dataset.txns, dataset.quality, () => {});
  console.log(`\nforecast month: ${result.forecastMonth}`);
  console.log('split:', result.split);
  console.log(
    `totals: forecast ${Math.round(result.totals.forecastRevenue)} vs last month ${Math.round(
      result.totals.lastMonthRevenue,
    )} (${result.totals.growthPct.toFixed(1)}%)`,
  );
  console.log('status counts:', result.counts, 'tiers:', result.tierCounts);

  for (const target of [result.revenue, result.quantity]) {
    console.log(`\n== ${target.target.toUpperCase()} == best: ${target.bestName} (${target.bestFamily})`);
    for (const row of target.rows) {
      console.log(
        `${row.best ? '*' : ' '} ${row.name.padEnd(34)} valWAPE ${row.val.wape.toFixed(1).padStart(5)}%  ` +
          `test MAE ${row.test.mae.toFixed(1).padStart(10)}  RMSE ${row.test.rmse.toFixed(1).padStart(10)}  ` +
          `R2 ${row.test.r2.toFixed(3)}  WAPE ${row.test.wape.toFixed(1).padStart(5)}%  (${Math.round(row.ms)}ms)`,
      );
    }
    console.log(
      `  best test WAPE ${target.bestTest.wape.toFixed(1)}% vs baseline ${target.baselineTest.wape.toFixed(1)}%` +
        ` (blend ${(target.bestBlend * 100).toFixed(0)}% model, calibration ${target.bestCalibration.toFixed(2)}, hurdle ${target.bestHurdle ? 'on' : 'off'})`,
    );
  }

  const top = [...result.customers].sort((a, b) => b.forecastRevenue - a.forecastRevenue).slice(0, 5);
  console.log('\ntop customers:', top.map((c) => `${c.name} (${c.tier}, ${c.status})`).join(' | '));

  console.log(`\nfinished in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  // The browser-friendly MessageChannel tick keeps Node's event loop alive; exit explicitly.
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
