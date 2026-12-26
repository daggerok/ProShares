/// <reference lib="esnext" />

// Official ProShares holdings file upload: the pure part (no DOM), shared by src/main.tsx and its test.
// The weights follow scripts/update-data.ts (holdingsNetAssets, holdingWeight, isWeightlessRow), so an uploaded file
// shows the same numbers as the published feed; scripts/upload.test.ts compares the two.
// The tickers follow the updater's own rule (./holding-ticker) with the published api/proshares/us-listings.json.

import { holdingTicker, listingKey, type ListingSheet, type TickerRow } from './holding-ticker';

/** Splits one CSV line, honouring double quotes (same reader as the updater). */
function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  const text = String(line ?? '');
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { current += '"'; i++; } else { quoted = false; }
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === ',') { cells.push(current); current = ''; continue; }
    current += char;
  }
  cells.push(current);
  return cells.map(cell => cell.trim());
}

function amountOrNull(value: string): number | null {
  const text = value.replace(/[$,%\s]/g, '');
  if (!text || text === '-') return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Cash, bills and the net-other-assets line carry no weight on the fund pages. */
function isWeightless(name: string): boolean {
  return /net\s+other\s+assets/i.test(name) || /^treasury\s+bill/i.test(name) || /genius\s+mny\s+mkt/i.test(name);
}

/**
 * Parses the official ProShares daily holdings download in the browser, with no
 * network access: either one fund's own file (`NOBL-psdlyhld.csv`, linked from
 * every fund page) or the all-funds file (`psdlyhld.csv`). `sheet` is the published part of the U.S. symbol directory;
 * without it, or for a symbol it does not know yet, the ticker rule runs as the updater does without the directory.
 */
export function parseProSharesHoldingsUpload(text: string, sheet: ListingSheet | null = null): { asOfDate: string; funds: Map<string, any> } {
  const listings = new Map<string, string>(Object.entries(sheet?.listed ?? {}));
  const unlisted = new Set<string>(sheet?.unlisted ?? []);
  const tickerOf = (row: TickerRow, fund: string): string => {
    const key = listingKey(row.ticker);
    return holdingTicker(row, listings.has(key) || unlisted.has(key) ? listings : null, fund);
  };

  const lines = String(text ?? '').split(/\r?\n/);
  let headerIndex = -1;
  let asOfDate = '';
  for (let i = 0; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const first = String(cells[0] ?? '').trim();
    if (!asOfDate && /^as of/i.test(first)) asOfDate = first.replace(/^as of\s*/i, '').trim();
    if (first.toLowerCase() === 'fund ticker') { headerIndex = i; break; }
  }
  if (headerIndex < 0) throw new Error('no "Fund Ticker" header row found (is this a ProShares psdlyhld csv file?)');

  const buckets = new Map<string, any>();
  for (let i = headerIndex + 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const ticker = String(cells[0] ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!ticker) continue;
    const bucket = buckets.get(ticker) || { name: String(cells[1] ?? '').trim(), rows: [] };
    bucket.rows.push({
      ticker: String(cells[2] ?? '').trim(),
      identifier: String(cells[3] ?? '').trim(),
      name: String(cells[4] ?? '').trim(),
      coupon: String(cells[5] ?? '').trim(),
      maturity: String(cells[6] ?? '').trim(),
      shares: String(cells[7] ?? '').trim(),
      exposure: String(cells[8] ?? '').trim(),
      marketValue: String(cells[9] ?? '').trim(),
    });
    buckets.set(ticker, bucket);
  }
  if (!buckets.size) throw new Error('no holdings rows found in the file');

  // The file carries no weight column: position value (market value, or exposure for swaps and futures) divided by the
  // fund's total net assets, the sum of its market values.
  buckets.forEach((bucket, fundTicker) => {
    const total: number = bucket.rows.reduce((sum: number, row: any) => sum + (amountOrNull(row.marketValue) ?? 0), 0);
    const headers = ['Name', 'Ticker', 'Identifier', 'Weight', 'Market Value', 'Shares Held'];
    if (bucket.rows.some((row: any) => row.exposure !== '')) headers.push('Exposure Value');
    if (bucket.rows.some((row: any) => row.coupon !== '')) headers.push('Coupon');
    if (bucket.rows.some((row: any) => row.maturity !== '')) headers.push('Maturity Date');
    bucket.headers = headers;
    bucket.rows = bucket.rows.map((row: any) => {
      const value = amountOrNull(row.marketValue) ?? amountOrNull(row.exposure);
      const cells: Record<string, string> = {
        Name: row.name || '—',
        Ticker: tickerOf(row, fundTicker),
        Identifier: row.identifier || '—',
        Weight: isWeightless(row.name) || value === null || !total ? '—' : ((value / total) * 100).toFixed(10),
        'Market Value': row.marketValue || '—',
        'Shares Held': row.shares || '—',
      };
      if (headers.includes('Exposure Value')) cells['Exposure Value'] = row.exposure || '—';
      if (headers.includes('Coupon')) cells['Coupon'] = row.coupon || '—';
      if (headers.includes('Maturity Date')) cells['Maturity Date'] = row.maturity || '—';
      return cells;
    });
  });

  return { asOfDate, funds: buckets };
}

/** What an upload does not replace: the fund's published distributions and price history. */
export function keptSheets(meta: any, frequency: string): { distributions: any; history: any } {
  return {
    distributions: (meta && meta.distributions) || { frequency, headers: ['Ex-Date', 'Amount'], rows: [] },
    history: (meta && meta.history) || { pages: [], pageSize: 0, totalRows: 0, asOfDate: '—' },
  };
}
