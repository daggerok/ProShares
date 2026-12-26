/// <reference lib="esnext" />

// The ticker of a ProShares holdings row, one rule for the data updater and the browser upload (no DOM, no network).

export type TickerRow = { name: string; ticker: string; identifier: string; coupon: string; maturity: string; exposure: string };

/** The published part of the U.S. symbol directory (api/proshares/us-listings.json): the symbols the holdings file names. */
export type ListingSheet = { listed: Record<string, string>; unlisted: string[] };

function clean(value: unknown): string {
  return String(value ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

/** How the symbol directory spells a ticker: CQS dots. */
export function listingKey(ticker: string): string {
  return clean(ticker).toUpperCase().replace(/[/ ]/g, '.');
}

/** Swaps, futures, currency contracts, debt and rows without a ticker never show one. */
function isNeverListed(row: TickerRow): boolean {
  return !clean(row.ticker) || clean(row.exposure) !== '' || clean(row.coupon) !== '' || clean(row.maturity) !== '';
}

/** The symbols of the holdings rows, split into listed (with the directory name) and unlisted, both sorted. */
export function listingSheet(rows: TickerRow[], usListings: ReadonlyMap<string, string>): ListingSheet {
  const keys = Array.from(new Set(rows.filter(row => !isNeverListed(row)).map(row => listingKey(row.ticker)))).sort();
  const sheet: ListingSheet = { listed: {}, unlisted: [] };
  for (const key of keys) {
    const name = usListings.get(key);
    if (name === undefined) sheet.unlisted.push(key);
    else sheet.listed[key] = name;
  }
  return sheet;
}

/** Words that say nothing about which company a name means. */
const NAME_FILLER = new Set(['INC', 'CORP', 'CORPORATION', 'CO', 'COMPANY', 'LTD', 'LIMITED', 'PLC', 'SA', 'AG', 'NV', 'SE', 'SPA', 'ASA', 'AB', 'OYJ', 'GROUP',
  'HOLDING', 'HOLDINGS', 'THE', 'AND', 'COMMON', 'STOCK', 'SHARES', 'SHARE', 'CLASS', 'CL', 'ORDINARY', 'REG', 'ADR', 'ADS', 'SPON', 'SP', 'AMERICAN',
  'AMERICA', 'INTERNATIONAL', 'GLOBAL', 'NATIONAL', 'UNITED', 'FIRST', 'GENERAL', 'DEPOSITARY', 'REPRESENTING', 'EACH', 'ONE']);

function nameWords(name: string): string[] {
  return clean(name).toUpperCase().replace(/&/g, ' ').replace(/[^A-Z0-9 ]+/g, '').split(/\s+/).filter(word => word && !NAME_FILLER.has(word));
}

/**
 * Does a U.S. symbol directory name describe the same company as a holdings name? A shared word of three or more letters
 * (HUNT (JB) TRANSPRT = J.B. Hunt Transport), one name starting with the other (HP INC, 3M CO, AT&T INC), or the
 * ticker made of the name's initials (GENERAL ELECTRIC = GE, INTL BUSINESS MACHINES = IBM).
 */
export function sameCompanyName(holding: string, listed: string, ticker: string): boolean {
  const a = nameWords(holding), b = nameWords(listed);
  if (a.some(word => word.length >= 3 && b.indexOf(word) >= 0)) return true;
  const compactA = a.join(''), compactB = b.join('');
  if (compactA.length >= 2 && compactB.length >= 2 && (compactA.startsWith(compactB) || compactB.startsWith(compactA))) return true;
  const initials = clean(holding).toUpperCase().replace(/&/g, ' ').replace(/[^A-Z0-9 ]+/g, '').split(/\s+/)
    .filter(word => word && !['INC', 'CORP', 'CO', 'LTD', 'PLC', 'THE', 'AND'].includes(word)).map(word => word.charAt(0)).join('');
  return initials.length >= 2 && initials === ticker.toUpperCase();
}

/**
 * Known wrong matches of the name check (Q36): fund ticker -> holding names (as the ProShares file spells them) that publish '-'.
 * The file has no ISIN and no currency, so a local line whose code and name also fit a U.S. listing keeps that U.S. ticker:
 * either the ADR or New York share of the same company (a different security) or another company with the same code.
 * A strict name check would drop 138 correct tickers, so these lines are listed here instead. Evidence: the SEDOL of the
 * line and its price in the file (market value / shares) against the U.S. listing, file of 10/23/2026.
 */
export const TICKER_EXCEPTIONS: Readonly<Record<string, ReadonlyArray<string>>> = {
  EFAD: [
    'SAP SE', // Xetra line (SEDOL 4846288, $240.21 in the file); U.S. SAP is the ADS ($238.14 close), held by SKYU under SEDOL 2775135
    'ASML HOLDING NV', // Amsterdam line (SEDOL B929F46, $1574.52 in the file); U.S. ASML is the NY registry share ($1571.80 close, SEDOL B908F01 in QB and QQQA)
    'APA GROUP', // Australian gas pipelines (ASX APA, SEDOL 6247306, $8.10); U.S. APA is APA Corporation ($51.90)
  ],
  EUDV: [
    'SAP SE', // Xetra line, as in EFAD
    'ASML HOLDING NV', // Amsterdam line, as in EFAD
  ],
  ION: [
    'BHP GROUP LTD', // ASX line (SEDOL 6144690, $38.74); U.S. BHP is the ADS of two ordinary shares ($77.85)
    'RIO TINTO PLC', // London line (SEDOL 0718875 = ISIN GB0007188757, $83.32 in the file); U.S. RIO is the ADS ($83.42 close)
  ],
  TINY: [
    'ASML HOLDING NV', // Amsterdam line, as in EFAD
  ],
  TOLZ: [
    'APA GROUP', // Australian gas pipelines, as in EFAD
    'AUCKLAND INTL AIRPORT LTD', // NZX AIA (SEDOL BKX3XG2, $4.78); U.S. AIA is the iShares Asia 50 ETF ($127.69), its initials matched
  ],
};

/**
 * The published ticker of a holdings row (PS-1). The ProShares file gives the local exchange code with no exchange (EFAD
 * lists TEL for Telenor, NEM for Nemetschek, which are TE Connectivity and Newmont in U.S. funds), so a bare ticker is kept
 * only for a U.S. listing: a ticker the Nasdaq Trader symbol directory lists, held under a North American SEDOL (starts with 2)
 * or under a name of the same company. Swaps, futures, currency contracts and debt rows get '-', and so do the lines of
 * `TICKER_EXCEPTIONS` for the fund. Without the directory (it failed this run) the file's ticker is kept as before.
 */
export function holdingTicker(row: TickerRow, usListings: ReadonlyMap<string, string> | null, fund = ''): string {
  const ticker = clean(row.ticker);
  if (isNeverListed(row)) return '-';
  if ((TICKER_EXCEPTIONS[fund.toUpperCase()] ?? []).indexOf(clean(row.name).toUpperCase()) >= 0) return '-';
  if (!usListings) return ticker;
  const listed = usListings.get(listingKey(ticker));
  if (listed === undefined) return '-';
  return /^2[0-9A-Z]{6}$/.test(clean(row.identifier)) || sameCompanyName(row.name, listed, ticker) ? ticker : '-';
}
