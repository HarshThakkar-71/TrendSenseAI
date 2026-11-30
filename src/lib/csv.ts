export interface ParsedCsv {
  headers: string[];
  rows: string[][];
  delimiter: string;
}

function countOutsideQuotes(line: string, ch: string): number {
  let count = 0;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === ch) count++;
  }
  return count;
}

export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestCount = -1;
  for (const c of candidates) {
    const n = countOutsideQuotes(firstLine, c);
    if (n > bestCount) {
      bestCount = n;
      best = c;
    }
  }
  return bestCount > 0 ? best : ',';
}

/** Character-by-character parser: handles quoted fields, embedded newlines and CRLF. */
export function parseCsv(input: string, delimiter?: string): ParsedCsv {
  const text = input.replace(/^\uFEFF/, '');
  const delim = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      quoted = true;
    } else if (c === delim) {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      field = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else if (c === '\r') {
      // handled by the \n branch
    } else {
      field += c;
    }
  }

  if (field !== '' || row.length) {
    row.push(field);
    if (row.some((v) => v.trim() !== '')) rows.push(row);
  }

  if (!rows.length) return { headers: [], rows: [], delimiter: delim };

  const headers = rows[0].map((h) => h.trim().replace(/^["']|["']$/g, ''));
  const body = rows.slice(1).map((r) => {
    const copy = r.slice(0, headers.length);
    while (copy.length < headers.length) copy.push('');
    return copy;
  });

  return { headers, rows: body, delimiter: delim };
}

export function toCsv(headers: string[], rows: (string | number)[][]): string {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
}
