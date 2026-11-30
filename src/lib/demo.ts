import { toCsv } from './csv';
import { mulberry32 } from './rng';

/**
 * Reproducible demonstration dataset shaped like the one in the research paper:
 * 200 customers, 24 months (Jan 2024 - Dec 2025), roughly 48k invoice lines with
 * growth, decline, churn and new-customer behaviour plus festival seasonality.
 */
export function buildDemoCsv(customerCount = 200): string {
  const rng = mulberry32(20260101);
  const months: { y: number; m: number }[] = [];
  for (let i = 0; i < 24; i++) {
    const y = 2024 + Math.floor(i / 12);
    const m = (i % 12) + 1;
    months.push({ y, m });
  }

  const seasonality = [0.78, 0.86, 1.05, 0.98, 1.0, 0.92, 0.88, 0.95, 1.12, 1.42, 1.5, 1.05];
  const products = ['MS Plate 5mm', 'GI Pipe 2in', 'Hex Bolt M12', 'Bearing 6205', 'Steel Rod 12mm', 'Coupling 3in', 'Gasket Set', 'Valve DN50'];

  interface Profile {
    name: string;
    kind: 'grow' | 'stable' | 'decline' | 'churn' | 'new';
    base: number;
    growth: number;
    churnMonth: number;
    startMonth: number;
    noise: number;
  }

  const prefixes = ['Shree', 'Krishna', 'Patel', 'Mehta', 'Rathi', 'Vardhman', 'Anand', 'Sunrise', 'Global', 'Metro', 'Shakti', 'Bharat', 'Nova', 'Prime', 'Unique', 'Apex', 'Raj', 'Veer', 'Om', 'Laxmi'];
  const middles = ['Engineering', 'Industries', 'Fabricators', 'Auto Parts', 'Steel Works', 'Traders', 'Enterprises', 'Precision', 'Metals', 'Components', 'Hydraulics', 'Tools'];
  const cities = ['Rajkot', 'Ahmedabad', 'Surat', 'Pune', 'Vadodara', 'Mumbai', 'Indore', 'Jaipur', 'Nagpur', 'Coimbatore'];

  const profiles: Profile[] = [];
  const usedNames = new Set<string>();
  for (let i = 0; i < customerCount; i++) {
    let name = '';
    do {
      const p = prefixes[Math.floor(rng() * prefixes.length)];
      const mid = middles[Math.floor(rng() * middles.length)];
      const city = cities[Math.floor(rng() * cities.length)];
      name = `${p} ${mid} ${city}`;
      if (usedNames.has(name)) name = `${name} ${i + 1}`;
    } while (usedNames.has(name));
    usedNames.add(name);

    const roll = rng();
    const kind: Profile['kind'] =
      roll < 0.27 ? 'grow' : roll < 0.55 ? 'stable' : roll < 0.75 ? 'decline' : roll < 0.9 ? 'churn' : 'new';

    const base = 25000 + Math.pow(rng(), 2.2) * 420000;
    const growth = kind === 'grow' ? 0.045 + rng() * 0.05 : kind === 'decline' ? -(0.04 + rng() * 0.055) : 0;
    const churnMonth = kind === 'churn' ? 8 + Math.floor(rng() * 12) : 24;
    const startMonth = kind === 'new' ? 6 + Math.floor(rng() * 10) : 0;

    profiles.push({
      name,
      kind,
      base,
      growth,
      churnMonth,
      startMonth,
      noise: 0.08 + rng() * 0.16,
    });
  }

  const rows: string[][] = [];
  let invoiceNo = 100001;
  const junkEvery = 900;

  profiles.forEach((profile, idx) => {
    for (let mi = 0; mi < 24; mi++) {
      if (mi < profile.startMonth) continue;
      if (mi >= profile.churnMonth) continue;

      const { y, m } = months[mi];
      const trend = Math.pow(1 + profile.growth, mi - profile.startMonth);
      const monthMultiplier = seasonality[m - 1];
      const expected = profile.base * trend * monthMultiplier;
      const monthlyRevenue = expected * (1 + (rng() - 0.5) * 2 * profile.noise);

      // a few customers skip an occasional month (realistic zero-demand gaps)
      if (profile.kind !== 'grow' && rng() < 0.03) continue;

      const ordersThisMonth = Math.max(2, Math.round(8 + rng() * 12));
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

      for (let o = 0; o < ordersThisMonth; o++) {
        const day = 1 + Math.floor(rng() * daysInMonth);
        const quantity = Math.max(1, Math.round(10 + rng() * 900));
        const revenue = Math.max(500, (monthlyRevenue / ordersThisMonth) * (0.65 + rng() * 0.7));
        const unitPrice = revenue / quantity;
        const product = products[Math.floor(rng() * products.length)];
        const date = `${String(day).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
        rows.push([
          `INV-${invoiceNo++}`,
          date,
          profile.name,
          product,
          String(quantity),
          unitPrice.toFixed(2),
          revenue.toFixed(2),
        ]);

        // sprinkle in a few incomplete rows so data-quality reporting is exercised
        if (rows.length % junkEvery === 0) {
          rows.push([`INV-${invoiceNo++}`, '', profile.name, product, String(quantity), unitPrice.toFixed(2), revenue.toFixed(2)]);
        }
      }

      // keep customer ordering natural rather than perfectly grouped
      if (idx % 17 === 0 && rows.length > 30) {
        const swapIdx = rows.length - 1 - Math.floor(rng() * 20);
        if (swapIdx > 0) [rows[rows.length - 1], rows[swapIdx]] = [rows[swapIdx], rows[rows.length - 1]];
      }
    }
  });

  return toCsv(
    ['Invoice No', 'Invoice Date', 'Customer Name', 'Product', 'Quantity', 'Unit Price', 'Amount'],
    rows,
  );
}

export const TEMPLATE_CSV = toCsv(
  ['Invoice No', 'Invoice Date', 'Customer Name', 'Product', 'Quantity', 'Unit Price', 'Amount'],
  [
    ['INV-1001', '05/01/2024', 'Shree Engineering Rajkot', 'MS Plate 5mm', '120', '450.00', '54000.00'],
    ['INV-1002', '19/01/2024', 'Krishna Fabricators Pune', 'GI Pipe 2in', '60', '820.00', '49200.00'],
    ['INV-1003', '03/02/2024', 'Shree Engineering Rajkot', 'Hex Bolt M12', '400', '22.50', '9000.00'],
    ['INV-1004', '11/02/2024', 'Metro Auto Parts Surat', 'Bearing 6205', '90', '310.00', '27900.00'],
    ['INV-1005', '07/03/2024', 'Krishna Fabricators Pune', 'Steel Rod 12mm', '150', '560.00', '84000.00'],
    ['INV-1006', '22/03/2024', 'Metro Auto Parts Surat', 'Valve DN50', '35', '1240.00', '43400.00'],
  ],
);
