export interface ColumnMapping {
  customer: number;
  date: number;
  quantity: number;
  revenue: number;
  price: number;
}

export interface Txn {
  customer: string;
  month: string; // YYYY-MM
  revenue: number;
  quantity: number;
}

export interface DatasetQuality {
  fileName: string;
  rowsRead: number;
  rowsUsed: number;
  rowsSkipped: number;
  revenueComputed: number;
  negativeRevenue: number;
  customers: number;
  months: number;
  dateFrom: string;
  dateTo: string;
  delimiter: string;
}

export interface Dataset {
  txns: Txn[];
  quality: DatasetQuality;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** Parses loosely-formatted numbers such as "1,24,500.75", "₹ 8200", "(450)". */
export function parseNumber(raw: string | undefined): number | null {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[^0-9.\-]/g, '');
  if (!s || s === '-' || s === '.') return null;
  const v = Number(s);
  if (!Number.isFinite(v)) return null;
  return neg ? -v : v;
}

/** Parses ISO, D/M/Y, M/D/Y, "15-Jan-2024" and "Jan 2024" style dates. */
export function parseDate(raw: string | undefined): Date | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // ISO-ish: 2024-01-15 or 2024/1/15 (optionally with time)
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?/);
  if (iso) {
    const y = +iso[1];
    const m = +iso[2];
    const d = iso[3] ? +iso[3] : 1;
    if (m >= 1 && m <= 12) return new Date(Date.UTC(y, m - 1, Math.min(Math.max(d, 1), 28)));
  }

  // 15/01/2024, 15-01-2024, 1/15/24
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (dmy) {
    let a = +dmy[1];
    let b = +dmy[2];
    let y = +dmy[3];
    if (y < 100) y += 2000;
    let day: number;
    let month: number;
    if (a > 12 && b <= 12) {
      day = a;
      month = b;
    } else if (b > 12 && a <= 12) {
      day = b;
      month = a;
    } else {
      day = a; // day-first default (Indian invoice convention)
      month = b;
    }
    if (month >= 1 && month <= 12) return new Date(Date.UTC(y, month - 1, Math.min(Math.max(day, 1), 28)));
  }

  // 15-Jan-2024 / Jan 2024 / January 15, 2024
  const parts = s.replace(/,/g, ' ').split(/[\s\-/]+/).filter(Boolean);
  if (parts.length >= 2) {
    const monthName = parts.find((p) => MONTHS[p.slice(0, 3).toLowerCase()]);
    if (monthName) {
      const m = MONTHS[monthName.slice(0, 3).toLowerCase()];
      const yearPart = parts.find((p) => /^\d{4}$/.test(p));
      const dayPart = parts.find((p) => /^\d{1,2}$/.test(p));
      const y = yearPart ? +yearPart : new Date().getFullYear();
      return new Date(Date.UTC(y, m - 1, dayPart ? Math.min(+dayPart, 28) : 1));
    }
  }

  const fallback = new Date(s);
  if (!Number.isNaN(fallback.getTime())) {
    return new Date(Date.UTC(fallback.getFullYear(), fallback.getMonth(), 1));
  }
  return null;
}

export function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function nextMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 1));
  return monthKey(d);
}

export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[m - 1]} ${y}`;
}

const ROLE_RULES = {
  customer: {
    strong: [/customer/, /client/, /party/, /buyer/, /dealer/, /retailer/, /account/, /^cust/],
    weak: [/company/, /firm/, /name/, /organisation/, /organization/],
  },
  date: {
    strong: [/date/, /invoice.?date/, /order.?date/, /bill.?date/],
    weak: [/month/, /period/, /^day$/, /time/],
  },
  quantity: {
    strong: [/qty/, /quantity/, /units?/, /^pcs$/],
    weak: [/pieces?/, /volume/, /count/, /nos?/],
  },
  revenue: {
    strong: [/revenue/, /amount/, /sales/, /turnover/, /net.?value/, /invoice.?value/],
    weak: [/total/, /^value$/, /bill/, /price.?total/],
  },
  price: {
    strong: [/unit.?price/, /price/, /rate/, /per.?unit/],
    weak: [/mrp/, /cost/, /unit.?cost/],
  },
} as const;

type Role = keyof typeof ROLE_RULES;

function headerScore(role: Role, header: string): number {
  const h = header.toLowerCase().replace(/[^a-z0-9]/g, '');
  let score = 0;
  for (const re of ROLE_RULES[role].strong) if (re.test(h)) score += 6;
  for (const re of ROLE_RULES[role].weak) if (re.test(h)) score += 3;
  return score;
}

function valueScore(role: Role, rows: string[][], col: number): number {
  const sample = rows.slice(0, Math.min(rows.length, 250));
  if (!sample.length) return 0;
  let numeric = 0;
  let dates = 0;
  let filled = 0;
  const unique = new Set<string>();
  for (const r of sample) {
    const v = (r[col] ?? '').trim();
    if (!v) continue;
    filled++;
    unique.add(v.toLowerCase());
    if (parseNumber(v) !== null) numeric++;
    if (parseDate(v) !== null && /[a-z]|[-/.]/.test(v)) dates++;
  }
  if (!filled) return 0;
  const numericRatio = numeric / filled;
  const dateRatio = dates / filled;
  const uniqueRatio = unique.size / filled;

  if (role === 'date') return dateRatio * 8;
  if (role === 'customer') return (uniqueRatio > 0.1 ? 5 : 0) + (numericRatio > 0.9 ? -4 : 0);
  if (role === 'quantity') return numericRatio * 4 + (numericRatio > 0.95 ? 1 : 0);
  if (role === 'revenue' || role === 'price') return numericRatio * 4;
  return 0;
}

export function detectMapping(headers: string[], rows: string[][]): ColumnMapping {
  const roles: Role[] = ['date', 'customer', 'revenue', 'price', 'quantity'];
  const used = new Set<number>();
  const result: ColumnMapping = { customer: -1, date: -1, quantity: -1, revenue: -1, price: -1 };

  for (const role of roles) {
    let best = -1;
    let bestScore = 0;
    for (let c = 0; c < headers.length; c++) {
      if (used.has(c)) continue;
      const score = headerScore(role, headers[c]) + valueScore(role, rows, c);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best >= 0 && bestScore >= 3) {
      result[role] = best;
      used.add(best);
    }
  }

  // Revenue can be derived from price x quantity when no revenue column exists.
  if (result.revenue < 0 && result.price >= 0 && result.quantity >= 0) {
    result.revenue = -2;
  }

  return result;
}

export function validateMapping(m: ColumnMapping): string | null {
  if (m.customer < 0) return 'Select the customer / client column.';
  if (m.date < 0) return 'Select the invoice date column.';
  if (m.revenue === -2 && (m.price < 0 || m.quantity < 0))
    return 'No revenue column found — provide a revenue column, or both price and quantity.';
  if (m.revenue < 0 && m.revenue !== -2) return 'Select a revenue / amount column.';
  return null;
}

export function buildDataset(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping,
  fileName: string,
  delimiter: string,
): Dataset {
  const agg = new Map<string, { customer: string; month: string; revenue: number; quantity: number }>();
  let rowsUsed = 0;
  let rowsSkipped = 0;
  let revenueComputed = 0;
  let negativeRevenue = 0;
  let minMonth = '9999-99';
  let maxMonth = '0000-00';

  for (const row of rows) {
    const customer = (row[mapping.customer] ?? '').trim();
    const date = parseDate(row[mapping.date]);
    if (!customer || !date) {
      rowsSkipped++;
      continue;
    }

    let quantity = mapping.quantity >= 0 ? parseNumber(row[mapping.quantity]) : 1;
    if (quantity === null) quantity = 1;

    let revenue: number | null = null;
    if (mapping.revenue >= 0) {
      revenue = parseNumber(row[mapping.revenue]);
    } else if (mapping.price >= 0) {
      const price = parseNumber(row[mapping.price]);
      if (price !== null) {
        revenue = price * quantity;
        revenueComputed++;
      }
    }

    if (revenue === null) {
      rowsSkipped++;
      continue;
    }
    if (revenue < 0) {
      negativeRevenue++;
      revenue = 0;
    }
    if (quantity < 0) quantity = 0;

    const month = monthKey(date);
    if (month < minMonth) minMonth = month;
    if (month > maxMonth) maxMonth = month;

    const key = `${customer}\u0000${month}`;
    const existing = agg.get(key);
    if (existing) {
      existing.revenue += revenue;
      existing.quantity += quantity;
    } else {
      agg.set(key, { customer, month, revenue, quantity });
    }
    rowsUsed++;
  }

  const txns = [...agg.values()];
  const customers = new Set(txns.map((t) => t.customer));
  const months = new Set(txns.map((t) => t.month));

  return {
    txns,
    quality: {
      fileName,
      rowsRead: rows.length,
      rowsUsed,
      rowsSkipped,
      revenueComputed,
      negativeRevenue,
      customers: customers.size,
      months: months.size,
      dateFrom: minMonth,
      dateTo: maxMonth,
      delimiter: delimiter === '\t' ? 'tab' : delimiter,
    },
  };
}
