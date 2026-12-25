#!/usr/bin/env bun
/// <reference types="bun" />
// Control defaults live in scripts/update-data.config.json; see resolveControls() and runtimeControls().
import { readFile as outputReadFile, readdir as outputReadDir } from 'node:fs/promises';
import { createHash as outputCreateHash } from 'node:crypto';
import { join as outputJoin } from 'node:path';
import { fileURLToPath as outputFileURLToPath } from 'node:url';

// Console presentation; no changes to provider requests or persisted data.
/** Presentation only: no requests, writes, filtering, or changes to updater state. */

const outputClean = (value: unknown): string => String(value ?? 'null').replace(/[\r\n\t]+/g, ' ');
/** Presentation only: per-fund retry and fallback notices are printed when VERBOSE is enabled. */
const outputVerbose = (): boolean => /^(1|true|yes|on)$/i.test((globalThis as any).process?.env?.VERBOSE ?? '');
function outputNote(message: string): void { if (outputVerbose()) console.warn(message); }
/** Presentation only: run as the main script (not for --help), every console line starts with the repo column, the name padded
 *  to OUTPUT_REPO_WIDTH and one space, no brackets (owner 2026-12-15, one space between columns 2026-12-16), so a repo run alone prints the same columns as the
 *  workspace runs, where only the aggregator columns come in front (owner 2026-12-14).
 *  OUTPUT_REPO_WIDTH is the longest repo name of the hub updaters (Northern-Trust), etf-std blocks.test.ts keeps it so. */
const OUTPUT_REPO_WIDTH = 14;
/** Every line has the same columns after the repo column (owner 2026-12-14), printed without brackets (owner 2026-12-15): the
 *  progress `n/N` (n right-aligned to 4, N left-aligned to 4, so the slash keeps its column; blank when the line has none) and one
 *  space, TICKER (7), status (10), then the text. The updater itself keeps its 13-wide tags (`[   25/51   ]`, `[ done      ]`,
 *  check-log-tags.ts); only here the brackets go: a word tag is a status and moves into the status column, a line without a tag
 *  gets blank columns. The hub and workspace scripts do the same for the lines a repo did not put in columns (repo_column). */
function outputColumns(line: string): string {
  const tag = /^\[[^\]]*\]/.exec(line);
  if (tag && tag[0].length === 13) {
    const inner = tag[0].slice(1, -1).trim(), rest = line.slice(13).replace(/^ /, '');
    const count = /^(\d+)\/(\d+)$/.exec(inner);
    if (count) return `${count[1].padStart(4)}/${count[2].padEnd(4)} ${rest}`;
    return `${' '.repeat(10)}${inner ? `${' '.repeat(7)}${inner.padEnd(10)}` : ''}${rest}`;
  }
  return `${' '.repeat(27)}${line}`;
}
function outputPrefixConsole(repo: string): void {
  const column = `${repo.padEnd(OUTPUT_REPO_WIDTH)} `;
  const format: (...args: any[]) => string = require('node:util').format;
  (['log', 'info', 'warn', 'error'] as const).forEach((level) => {
    const write = console[level].bind(console);
    console[level] = (...args: any[]) => write(format(...args).split('\n').map((line) => (line ? column + outputColumns(line) : column.trimEnd())).join('\n'));
  });
}
if (typeof require !== 'undefined' && require.main === module && !process.argv.slice(2).some((arg) => ['-h', '--help', 'help'].includes(arg))) outputPrefixConsole(String(__dirname).split(/[\\/]/).slice(-2, -1)[0] ?? '');
// <cli-flags> shared block of .claude/tools/etfs/etf-std/cli-flags.block.ts, applied by apply-block.ts: never edit it in one repo
/** Flags of every updater (owner 2026-12-15): each flag is a short way to its env var and beats it */
export const CLI_FLAGS_HELP = [
  'Flags (each one sets its env var, a flag beats the env var):',
  '  -h, --help            this help',
  '  -l N, --limit N       for tests: at most N funds or stocks per run (MAX_FETCHES=N)',
  '  -p N, --parallel N    N funds or stocks at the same time (CONCURRENCY=N)',
].join('\n');
/** Pure: -l N, --limit N, --limit=N, -lN -> MAX_FETCHES; -p N, --parallel N, --parallel=N, -pN -> CONCURRENCY; -h, --help,
 *  help -> help. Every other argument is left to the updater. A missing or non-positive value is an error */
export function cliFlags(argv: readonly string[]): { env: Record<string, string>; help: boolean; error: string | null } {
  const env: Record<string, string> = {};
  const names: Record<string, [string, string]> = { l: ['-l', 'MAX_FETCHES'], limit: ['-l', 'MAX_FETCHES'], p: ['-p', 'CONCURRENCY'], parallel: ['-p', 'CONCURRENCY'] };
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help' || arg === 'help') { help = true; continue; }
    const m = /^(?:-(l|p)(.*)|--(limit|parallel)(?:=(.*))?)$/.exec(arg);
    if (!m) continue;
    const name = names[m[1] ?? m[3] ?? ''];
    const inline = m[1] ? m[2] : m[4];
    const value = inline !== undefined && inline !== '' ? inline : m[3] !== undefined && m[4] !== undefined ? '' : argv[++i] ?? '';
    if (!/^[1-9][0-9]*$/.test(value)) return { env, help, error: `${name[0]} needs a positive number, got '${value}'` };
    env[name[1]] = value;
  }
  return { env, help, error: null };
}
if (typeof require !== 'undefined' && require.main === module) {
  const cliFlagsRun = cliFlags(process.argv.slice(2));
  if (cliFlagsRun.error) { console.error(`update-data: ${cliFlagsRun.error}`); process.exit(2); }
  Object.assign(process.env, cliFlagsRun.env);
  if (cliFlagsRun.help) console.log(CLI_FLAGS_HELP);
}
// </cli-flags>
/** Names are the canonical environment knobs, not internal parser properties. */
function outputConfigEntries(config: Record<string, any>): [string, string][] {
  const values = new Map<string, string>();
  const aliases: Record<string, string> = {
    requestSleepSeconds: 'REQUEST_SLEEP', categories: 'CATEGORY',
    aumRange: 'AUM', terRange: 'TER', dividendYieldRange: 'DIVIDEND_YIELD', secYieldRange: 'SEC_YIELD',
    performanceRanges: 'PERFORMANCE', totalReturnRanges: 'TOTAL_RETURN',
    skipVanEck: 'SKIP_VANECK', skipProShares: 'SKIP_PROSHARES',
    skipWisdomTree: 'SKIP_WISDOMTREE', skipGoldmanSachs: 'SKIP_GOLDMANSACHS',
    skipGlobalX: 'SKIP_GLOBALX', skipNorthernTrust: 'SKIP_NORTHERNTRUST',
  };
  const range = (v: any): string => typeof v === 'string' ? v : v?.source ?? `${Number.isFinite(v?.min) ? v.min : ''}:${Number.isFinite(v?.max) ? v.max : ''}`;
  for (const [key, value] of Object.entries(config)) {
    if (['proxyGapMs', 'fetchTimeoutMs', 'retryDelayMs'].includes(key)) continue;
    const name = aliases[key] ?? (/^[A-Z0-9_]+$/.test(key) ? key : key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase());
    if (name === 'PERFORMANCE' || name === 'TOTAL_RETURN') {
      for (const period of ['YTD', '1Y', '3Y', '5Y', '10Y']) values.set(`${name}_${period}`, range(value?.[period]));
    } else if (['AUM', 'TER', 'DIVIDEND_YIELD', 'SEC_YIELD'].includes(name)) {
      values.set(name, range(value));
    } else {
      values.set(name, value instanceof Set ? [...value].join(',') || 'all' : Array.isArray(value) ? value.join(',') || 'all' : outputClean(value));
    }
  }
  const first = ['MAX_FETCHES', 'REQUEST_SLEEP', 'CONCURRENCY'];
  return [...values].sort(([a], [b]) => {
    const ai = first.indexOf(a), bi = first.indexOf(b);
    return (ai < 0 ? first.length : ai) - (bi < 0 ? first.length : bi) || a.localeCompare(b);
  });
}
function outputConfigValue(key: string, value: string): string {
  if (/TOKEN|PASSWORD|SECRET|COOKIE|SEC_UA/i.test(key)) return '<redacted>';
  if (key === 'TICKERS' && ['', 'null', 'undefined'].includes(value)) return 'all';
  return outputClean(value);
}
function outputPrintConfig(brand: string, config: Record<string, any>): void {
  const entries: [string, string][] = [...outputConfigEntries(config), ['VERBOSE', String(outputVerbose())]];
  console.log(`[ config    ] ${brand} updater:\n${entries.map(([key, value]) => `               ${key}=${outputConfigValue(key, value)}`).join('\n')}`);
}
function outputHasOutputFilters(config: Record<string, any>): boolean {
  return outputConfigEntries(config).some(([name, value]) =>
    /^(CATEGORY|AUM|TER|DIVIDEND_YIELD|SEC_YIELD|PERFORMANCE_|TOTAL_RETURN_)/.test(name) &&
    !['', ':', 'null', 'all'].includes(value));
}
function outputPrintFilter(selected: number, total: number, deferred = false): void {
  console.log(`[ filter    ] ${selected} of ${total} funds ${deferred ? 'selected for evaluation (data-dependent filters applied per fund)' : 'pass filters'}`);
}
function outputStable(value: any): any {
  if (Array.isArray(value)) return value.map(outputStable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().filter(key => !['generatedAt', 'catalogReadAt'].includes(key)).map(key => [key, outputStable(value[key])]));
  return value;
}
function outputContentKey(value: unknown): string { return JSON.stringify(outputStable(value)) ?? 'null'; }
/** One fund as published: the digest, the parsed meta.json and the content of every other json file by its path */
type OutputFund = { digest: string; meta?: any; files?: Record<string, string> };
async function outputInspectFund(root: URL | string, ticker: string): Promise<OutputFund> {
  const dir = outputJoin(root instanceof URL ? outputFileURLToPath(root) : root, 'funds', ticker);
  const hash = outputCreateHash('sha256');
  const files: Record<string, string> = {};
  async function visit(path: string): Promise<void> {
    const entries = await outputReadDir(path, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory()) await visit(outputJoin(path, entry.name));
      else if (entry.name.endsWith('.json')) {
        const text = await outputReadFile(outputJoin(path, entry.name), 'utf8').catch(() => '');
        const name = outputJoin(path.slice(dir.length), entry.name);
        let content = text;
        try { content = outputContentKey(JSON.parse(text)); } catch { /* not json: compared as text */ }
        hash.update(name);
        hash.update(content);
        if (name !== 'meta.json') files[name] = content;
      }
    }
  }
  await visit(dir);
  const meta = await outputReadFile(outputJoin(dir, 'meta.json'), 'utf8').then(JSON.parse).catch(() => ({}));
  return { digest: hash.digest('hex'), meta, files };
}
/** The groups of `changed=` in print order, and the group of every meta.json key, worksheet and data folder (not listed: other) */
const OUTPUT_GROUPS = ['price', 'nav', 'dividends', 'holdings', 'history', 'returns', 'other'];
const OUTPUT_GROUP_KEYS: Record<string, string> = Object.fromEntries(Object.entries({
  price: 'marketPrice closePrice closePriceValue closePriceAsOfDate pricing bidAskSpread bidAskSpreadValue midpoint',
  nav: 'nav navValue aum aumValue netAssets totalNetAssets netAssetsAsOf premiumDiscount premiumDiscountValue premiumDiscountAsOfDate premiumDiscountDerivedValue premiumDiscountHistory premium-discount sharesOutstanding shares',
  dividends: 'distributions Distributions distributionEvents distributionCount distributionFrequency yields dividendYield secYield secYieldText secYieldValue secYieldAsOf',
  holdings: 'holdings Holdings holdingsCount topHoldings',
  history: 'history Historical historyCount',
  returns: 'returns officialReturns officialMarketPriceReturns performance Performance metrics',
}).flatMap(([group, keys]) => keys.split(' ').map((key) => [key, group])));
/** The yield figures the dividend pass writes into meta.json after the fund line is printed (dividends block,
 *  dividendSetIndicated): until then the file holds the fund loop's own interim figure, so they are not compared. The plain
 *  dividendYield family only when the published one is the updater's indicated yield, an official yield counts */
const OUTPUT_DIVIDEND_FIGURE = /^indicated(Dividend)?Yield(Text)?$/;
const OUTPUT_DIVIDEND_FIGURE_ALL = /^(indicatedYield|indicatedDividendYield|dividendYield|effectiveYield)(Text|Basis|BasisText|Kind)?$|^(distributionRate|dividendYieldSource|effectiveYieldBasisCode|dividendYieldComputed|effectiveYieldComputed)$/;
/** Which field groups of one fund differ, as `price,holdings(3)`: the number counts the holdings or history rows that are new
 *  or changed (or gone, when more). Empty for a fund that was not published before. Clock stamps never count */
function outputChanged(before: OutputFund, after: OutputFund): string {
  if (!before.meta || !Object.keys(before.meta).length || !before.files) return '';
  const rows: Record<string, number> = {};
  const mark = (key: string): string => {
    const group = OUTPUT_GROUP_KEYS[key] ?? 'other';
    rows[group] = rows[group] ?? 0;
    return group;
  };
  const compare = (a: any, b: any, found: (key: string) => void): void => {
    Object.keys({ ...a, ...b }).forEach((key) => { if (outputContentKey(a?.[key]) !== outputContentKey(b?.[key])) found(key); });
  };
  const computed = [before.meta, before.meta.yields, before.meta.metrics].some((part) => part?.dividendYieldBasis === 'indicated');
  const skip = computed ? OUTPUT_DIVIDEND_FIGURE_ALL : OUTPUT_DIVIDEND_FIGURE;
  const clean = (meta: any): any => JSON.parse(JSON.stringify(meta ?? {}, (key, value) => (skip.test(key) ? undefined : value)));
  const published = clean(before.meta), fresh = clean(after.meta);
  compare(published, fresh, (key) => {
    if (key === 'worksheets') compare(published.worksheets, fresh.worksheets, mark);
    else if (key !== 'generatedAt' && key !== 'catalogReadAt') mark(key);
  });
  const old: Record<string, string[]> = {};
  const now: Record<string, string[]> = {};
  const collect = (into: Record<string, string[]>, group: string, content: string | undefined): void => {
    let page: any;
    try { page = JSON.parse(content ?? 'null'); } catch { return; }
    if (Array.isArray(page?.rows)) into[group] = (into[group] ?? []).concat(page.rows.map(outputContentKey));
  };
  const files = { ...before.files, ...after.files };
  Object.keys(files).forEach((name) => {
    const folder = name.split(/[\\/]/).filter(Boolean);
    const group = OUTPUT_GROUP_KEYS[folder.length > 1 ? folder[0] : ''] ?? 'other';
    collect(old, group, before.files?.[name]);
    collect(now, group, after.files?.[name]);
    if (before.files?.[name] !== after.files?.[name]) rows[group] = rows[group] ?? 0;
  });
  const missing = (from: string[], other: string[]): number => {
    const left: Record<string, number> = {};
    other.forEach((row) => { left[row] = (left[row] ?? 0) + 1; });
    return from.filter((row) => (left[row] ? (left[row]--, false) : true)).length;
  };
  ['holdings', 'history'].forEach((group) => {
    if (rows[group] === undefined) return;
    const a = old[group] ?? [], b = now[group] ?? [];
    rows[group] = Math.max(missing(b, a), missing(a, b));
  });
  return OUTPUT_GROUPS.filter((group) => rows[group] !== undefined).map((group) => (rows[group] ? `${group}(${rows[group]})` : group)).join(',');
}
const outputCount = (value: any): unknown => typeof value === 'number' ? value : Array.isArray(value) ? value.length : value?.totalRows ?? value?.rows?.length ?? null;
const outputScalar = (value: any): any => value && typeof value === 'object' ? value.display ?? value.value ?? null : value;
const outputUnits: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12, THOUSAND: 1e3, MILLION: 1e6, BILLION: 1e9, TRILLION: 1e12 };
function outputMoney(value: any): string {
  const raw = value && typeof value === 'object' && typeof value.value === 'number' && Number.isFinite(value.value) ? value.value : outputScalar(value);
  if (raw === null || raw === undefined || raw === '—' || raw === '--') return 'null';
  const text = String(raw).replace(/[$,\s]/g, '');
  const match = text.match(/^([+-]?[\d.]+)(K|M|B|T|Thousand|Million|Billion|Trillion)?$/i);
  if (!match) return outputClean(raw);
  const number = Number(match[1]) * (outputUnits[match[2]?.toUpperCase() ?? ''] ?? 1);
  if (!Number.isFinite(number)) return 'null';
  for (const [unit, scale] of [['T', 1e12], ['B', 1e9], ['M', 1e6], ['K', 1e3]] as const) {
    if (Math.abs(number) >= scale) return `$${(number / scale).toFixed(1)}${unit}`;
  }
  return `$${number.toFixed(2)}`;
}
/** Yields: rounded to 2 decimals without trailing zeros; placeholders are omitted like null. */
function outputPercent(value: any): unknown {
  const raw = outputScalar(value);
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Number(raw.toFixed(2)) : null;
  const text = String(raw).trim().replace(/%$/, '').trim();
  if (['', '-', '—', '--', 'n/a'].includes(text.toLowerCase())) return null;
  const number = Number(text.replace(/,/g, ''));
  return Number.isFinite(number) ? Number(number.toFixed(2)) : outputClean(raw);
}
function outputFundLine(index: number, total: number, ticker: string, status: string, data: any = {}, reason?: unknown): string {
  const metrics = data.metrics ?? {};
  // Presentation only. Keep valid zero/false values; omit unavailable fields.
  // outputMoney returns the string 'null' for an unavailable monetary value.
  const field = (key: string, value: unknown): string =>
    value === null || value === undefined || value === 'null' ? '' : `${key}=${outputClean(value)}`;
  const sources = [
    field('official', data.officialHistoryCount),
    field('yahoo', data.yahooHistoryCount),
  ].filter(part => part !== '').join(' ');
  const detail = [
    field('port', data.portId ?? data.portfolioId),
    field('history', outputCount(data.history ?? data.historyCount)),
    sources ? `(${sources})` : '',
    field('holdings', outputCount(data.holdings ?? data.holdingsCount)),
    field('divs', outputCount(data.worksheets?.Distributions ?? data.distributions)),
    field('netAssets', outputMoney(data.netAssets ?? data.aum)),
    field('total', outputMoney(data.totalFundNetAssets ?? data.totalNetAssets)),
    field('div', outputPercent(data.trailingYield ?? data.yields?.effectiveYield ?? data.yields?.dividendYield ?? data.dividendYield ?? metrics.dividendYield)),
    field('sec', outputPercent(data.secYield ?? data.yields?.secYield ?? metrics.secYield)),
    field('wp', data.workplaceRaw),
    field('changed', data.changed || null),
  ].filter(part => part !== '').join(' ');
  // The slash always sits in the same column: n right-aligned to 4, N left-aligned to 4 (Stocks counts up to 7670/7670).
  return `[ ${String(index).padStart(4)}/${String(total).padEnd(4)} ] ${outputClean(ticker).padEnd(6)} ${status.padEnd(9)}${detail ? ` ${detail}` : ''}${reason ? ` reason=${outputClean(reason)}` : ''}`;
}
function outputCreateReporter(root: URL | string, total: number) {
  let completed = 0;
  const tally = new Map<string, number>();
  return {
    before: (ticker: string) => outputInspectFund(root, ticker),
    async result(ticker: string, before: OutputFund, status?: string, reason?: unknown, extra: any = {}) {
      const after = await outputInspectFund(root, ticker);
      const final = status ?? (before.digest === after.digest ? 'unchanged' : 'updated');
      tally.set(final, (tally.get(final) ?? 0) + 1);
      const changed = final === 'updated' ? outputChanged(before, after) : '';
      console.log(outputFundLine(++completed, total, ticker, final, { ...after.meta, ...extra, changed }, reason));
    },
    /** First [ done ] line: the statuses of every fund line this reporter printed. */
    summary(startedAt: number): string {
      const order = ['updated', 'unchanged', 'kept', 'skipped', 'failed'];
      const statuses = [...order, ...[...tally.keys()].filter(status => !order.includes(status))];
      return `[ done      ] ${completed} fund${completed === 1 ? '' : 's'}: ${statuses.map(status => `${tally.get(status) ?? 0} ${status}`).join(', ')} in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`;
    },
  };
}
/** Second [ done ] line: published totals. */
function outputCounts(funds: number, holdings: number, history: number): string {
  return `[ done      ] counts: ${funds.toLocaleString('en-US')} funds / ${holdings.toLocaleString('en-US')} holdings rows / ${history.toLocaleString('en-US')} history rows`;
}

/**
 * @file ProShares static feed updater.
 *
 * Zero runtime dependencies: `node:fs/promises` + global `fetch` only, run with
 * Bun. Writes the deterministic `api/proshares/**` tree the browser app reads.
 *
 * Source ladder (see README "Data sources"):
 *   (a) official finder pages ........................ fund universe, name,
 *       /our-etfs/find-proshares-etfs ................ asset class, marketing
 *       /our-etfs/find-leveraged-and-inverse-etfs .... category, geared
 *                                                      strategy, index
 *   (b) official fund page ........................... CUSIP, expense ratio,
 *                                                      NAV, market price, 12M
 *                                                      yield, declared
 *                                                      frequency, exposures,
 *                                                      characteristics
 *   (c) official daily holdings file ................. every position of every
 *       accounts.profunds.com/etfdata/psdlyhld.csv     fund (SEDOL ids)
 *   (d) official NAV history file .................... daily NAV, shares
 *       …/ByFund/<TICKER>-historical_nav.csv           outstanding, net assets
 *   (e) official performance file .................... NAV + market price total
 *       …/etfdata/etf_performance.csv                  returns, month- and
 *                                                      quarter-end
 *   (f) official splits file ......................... split history (the
 *       …/etfdata/etf_splits.csv                       published NAV history is
 *                                                      not split-adjusted)
 *   (g) official distribution summary JSON ........... full distribution history
 *       /api/distributionsummary?fund=T&year=YYYY
 *   (h) Nasdaq Trader symbol directory ............... listing exchange
 *                                                      (Overview only)
 *
 * Every block is official and machine readable; there is no scraping of
 * documents, no headless browser and no third-party data vendor. A source that
 * fails leaves the previously published files untouched, so a partial run can
 * never empty the site.
 */
import { appendFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_ROOT = path.join(REPO_ROOT, 'api', 'proshares');

export const PROSHARES_SITE = 'https://www.proshares.com';
export const PROSHARES_DATA_HOST = 'https://accounts.profunds.com/etfdata';
export const STRATEGIC_FINDER_URL = `${PROSHARES_SITE}/our-etfs/find-proshares-etfs`;
export const GEARED_FINDER_URL = `${PROSHARES_SITE}/our-etfs/find-leveraged-and-inverse-etfs`;
export const HOLDINGS_ALL_URL = `${PROSHARES_DATA_HOST}/psdlyhld.csv`;
export const NAV_HISTORY_ALL_URL = `${PROSHARES_DATA_HOST}/historical_nav.csv`;
export const PERFORMANCE_URL = `${PROSHARES_DATA_HOST}/etf_performance.csv`;
export const SPLITS_URL = `${PROSHARES_DATA_HOST}/etf_splits.csv`;
export const NASDAQ_LISTED_URL = 'https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt';
export const NASDAQ_OTHER_LISTED_URL = 'https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt';
export const YAHOO_CHART_URL = 'https://query1.finance.yahoo.com/v8/finance/chart';

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// ---------------------------------------------------------------------------
// Text, number and date helpers (shared semantics with the sibling updaters)
// ---------------------------------------------------------------------------

export function cleanText(value: unknown): string {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#039;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&reg;': '®',
  '&trade;': '™',
  '&ndash;': '–',
  '&mdash;': '—',
  '&hellip;': '…',
  '&deg;': '°',
};

export function decodeEntities(value: string): string {
  return String(value ?? '')
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&[a-zA-Z#0-9]+;/g, entity => ENTITIES[entity.toLowerCase()] ?? entity);
}

export function stripTags(fragment: string): string {
  return decodeEntities(String(fragment ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Stored fund/security names keep no ® / ™ trailers and collapse whitespace. */
export function normalizeName(value: unknown): string {
  return cleanText(value).replace(/[®™]/g, '').replace(/\s+/g, ' ').trim();
}

/** "2.97E8" -> "297057744"; provider placeholders ("--", "N/A") -> "". */
export function normalizeNumberText(value: unknown): string {
  const text = cleanText(value).replace(/[$,%]/g, '').replace(/^\+/, '');
  if (!text) return '';
  const lowered = text.toLowerCase();
  if (['-', '--', '—', '–', 'n/a', 'na', 'none', 'null', 'nan'].includes(lowered)) return '';
  if (/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(text)) {
    const numeric = Number(text);
    // Provider denormal sentinels (SSGA-style 5e-324) are noise, not values.
    if (!Number.isFinite(numeric) || (numeric !== 0 && Math.abs(numeric) < 1e-290)) return '';
    return numeric.toFixed(0);
  }
  return text;
}

export function numberOrNull(value: unknown): number | null {
  const text = normalizeNumberText(value).replace(/,/g, '');
  if (!text) return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return null;
  // Provider denormal sentinels (SSGA-style) are noise, not measurements.
  if (parsed !== 0 && Math.abs(parsed) < 1e-290) return null;
  return parsed;
}

export function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function formatPercentText(value: number | null, digits = 2): string {
  return value === null || value === undefined ? '—' : `${round(value, digits).toFixed(digits)}%`;
}

export function formatMoneyText(value: number | null): string {
  if (value === null || value === undefined) return '—';
  const abs = Math.abs(value);
  if (abs >= 1e12) return `$${round(value / 1e12, 2).toFixed(2)}T`;
  if (abs >= 1e9) return `$${round(value / 1e9, 2).toFixed(2)}B`;
  if (abs >= 1e6) return `$${round(value / 1e6, 2).toFixed(2)}M`;
  return `$${round(value, 2).toFixed(2)}`;
}

export function formatAumDisplay(value: number | null): string {
  if (value === null || value === undefined) return '—';
  if (Math.abs(value) >= 1e9) return `$${round(value / 1e9, 2).toFixed(2)} B`;
  return `$${round(value / 1e6, 2).toFixed(2)} M`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_INDEX: Record<string, number> = MONTHS.reduce((acc, month, index) => {
  acc[month.toLowerCase()] = index + 1;
  return acc;
}, {} as Record<string, number>);

/** US "9/18/2026" or "09/18/2026" -> "Sep 18 2026" (the shared display format). */
export function formatUsDate(raw: unknown): string {
  const text = cleanText(raw);
  // The finder pages print 10/09/2013, the fund pages 10/9/13.
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(text);
  if (us) {
    const month = MONTHS[Number(us[1]) - 1];
    const year = us[3].length === 2 ? `20${us[3]}` : us[3];
    if (month) return `${month} ${us[2].padStart(2, '0')} ${year}`;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    const month = MONTHS[Number(iso[2]) - 1];
    if (month) return `${month} ${iso[3]} ${iso[1]}`;
  }
  const dashed = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(text);
  if (dashed) {
    const month = MONTHS[MONTH_INDEX[dashed[2].toLowerCase()] - 1];
    if (month) return `${month} ${dashed[1].padStart(2, '0')} ${dashed[3]}`;
  }
  return text || '—';
}

/** Any accepted date form -> "YYYY-MM-DD", for sorting and provenance. */
export function toIsoDate(raw: unknown): string {
  const text = cleanText(raw);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(text);
  if (us) {
    const year = us[3].length === 2 ? `20${us[3]}` : us[3];
    return `${year}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  }
  // "Sep 18 2026" (the shared display format the feed stores) and other calendar texts, never through the local time zone.
  return calendarIso(text) ?? text;
}

/** Epoch milliseconds of a calendar date (UTC midnight, shared calendar-dates block), NaN when the text is no date. */
export function calendarEpoch(raw: unknown): number {
  const iso = calendarIso(raw);
  return iso ? Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) : NaN;
}

/** Sorts "Sep 18 2026"-style display dates chronologically. */
export function compareDisplayDates(a: string, b: string): number {
  return calendarEpoch(a) - calendarEpoch(b);
}

/** ProShares security names are published upper-case; keep them as published. */
export function normalizeSecurityName(value: unknown): string {
  return cleanText(value).replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// CSV reader (quotes, CRLF, BOM, preamble) — same semantics as the siblings
// ---------------------------------------------------------------------------

export function parseCsvRecords(text: string): string[][] {
  const records: string[][] = [];
  let cells: string[] = [];
  let current = '';
  let quoted = false;
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ',') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    if (char === '\n') {
      cells.push(current.trim());
      records.push(cells);
      cells = [];
      current = '';
      continue;
    }
    if (char === '\r') continue;
    current += char;
  }
  cells.push(current.trim());
  records.push(cells);
  return records.filter(record => record.some(cell => cell !== ''));
}

export function parseCsvLine(text: string): string[] {
  return parseCsvRecords(String(text ?? '').replace(/\r?\n/g, ' '))[0] || [];
}

/** Maps a header row onto column indexes with normalized (punctuation-free) names. */
export function headerIndex(header: string[]): Map<string, number> {
  const map = new Map<string, number>();
  header.forEach((cell, index) => {
    const key = cleanText(cell).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (key && !map.has(key)) map.set(key, index);
  });
  return map;
}

export function cellAt(row: string[], index: Map<string, number>, ...names: string[]): string {
  for (const name of names) {
    const key = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const position = index.get(key);
    if (position === undefined) continue;
    const value = cleanText(row[position]);
    if (value !== '') return value;
  }
  return '';
}

/**
 * Throws when a column the parser reads is missing from the header row. A renamed column would otherwise turn every value of
 * it into null for every fund while the file still downloads; failing the file keeps the published funds instead.
 * Each entry lists the accepted spellings of one column.
 */
export function requireHeaders(index: Map<string, number>, file: string, columns: string[][]): void {
  const missing = columns.filter(names => !names.some(name => index.has(name.toLowerCase().replace(/[^a-z0-9]/g, ''))));
  if (missing.length) throw new Error(`${file}: missing column${missing.length > 1 ? 's' : ''} ${missing.map(names => `"${names[0]}"`).join(', ')}`);
}

// ---------------------------------------------------------------------------
// Configuration (identical env surface to the sibling updaters)
// ---------------------------------------------------------------------------

type Range = { min?: number; max?: number };
type ReturnPeriod = 'YTD' | '1Y' | '3Y' | '5Y' | '10Y';
const RETURN_PERIODS: readonly ReturnPeriod[] = ['YTD', '1Y', '3Y', '5Y', '10Y'];
type RangeMap = Partial<Record<ReturnPeriod, Range>>;

export type UpdaterConfig = {
  concurrency: number;
  requestSleep: number;
  maxFetches: number;
  holdingsPageSize: number;
  historyPageSize: number;
  historyRange: string;
  distributionYears: number;
  storeRawDownloads: boolean;
  maxRetries: number;
  tickers: string[];
  category: string;
  aumRange?: Range;
  terRange?: Range;
  dividendYieldRange?: Range;
  secYieldRange?: Range;
  performanceRanges: RangeMap;
  totalReturnRanges: RangeMap;
};

const AUM_PRESET_BOUNDS = {
  nano: { min: 0, max: 10_000_000 },
  micro: { min: 10_000_000, max: 300_000_000 },
  small: { min: 300_000_000, max: 2_000_000_000 },
  mid: { min: 2_000_000_000, max: 10_000_000_000 },
  large: { min: 10_000_000_000, max: undefined },
} as const;
type AumPreset = keyof typeof AUM_PRESET_BOUNDS;

const AMOUNT_SUFFIXES: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

export function envValue(env: Record<string, string | undefined>, name: string, aliases: string[] = []): string {
  for (const key of [name, ...aliases]) {
    const value = env[key];
    if (value !== undefined) return String(value).trim();
  }
  return '';
}

export function parsePositiveInt(raw: string, fallback: number): number {
  const parsed = Number.parseInt(cleanText(raw), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function parseNonNegativeInt(raw: string, fallback: number): number {
  const text = cleanText(raw);
  if (text === '') return fallback;
  const parsed = Number.parseInt(text, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function parseNonNegativeFloat(raw: string, fallback: number): number {
  const text = cleanText(raw);
  if (text === '') return fallback;
  const parsed = Number(text);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function parseBoolean(raw: string, fallback = false): boolean {
  const text = cleanText(raw).toLowerCase();
  if (text === '') return fallback;
  return ['1', 'true', 'yes', 'y', 'on'].includes(text);
}

/** AUM bounds accept plain amounts, K/M/B/T suffixes or a nano..large preset. */
export function parseAumBound(bound: string): { value?: number; preset?: AumPreset } {
  const text = cleanText(bound).replace(/[$,\s]/g, '').toLowerCase();
  if (text === '') return {};
  if (text in AUM_PRESET_BOUNDS) return { preset: text as AumPreset };
  const match = /^(-?\d+(?:\.\d+)?)([kmbt])?$/.exec(text);
  if (!match) throw new Error(`Invalid AUM bound "${bound}": use an amount (optionally with K/M/B/T) or a nano/micro/small/mid/large preset`);
  const amount = Number(match[1]) * (match[2] ? AMOUNT_SUFFIXES[match[2].toUpperCase()] : 1);
  if (!Number.isFinite(amount)) throw new Error(`Invalid AUM bound "${bound}"`);
  return { value: amount };
}

/**
 * Strict `min:max` parsing: exactly one colon, '' or ':' mean no restriction,
 * '$' and '%' are optional, and a min above the max is a usage error.
 */
export function parseRange(raw: string, label: string): Range | undefined {
  const text = cleanText(raw);
  if (text === '') return undefined;
  const parts = text.split(':');
  if (parts.length !== 2) throw new Error(`Invalid ${label} range "${raw}": use min:max (a single colon; '' or ':' means no restriction)`);
  const [rawMin, rawMax] = parts.map(part => part.replace(/[$%\s,]/g, ''));
  const min = rawMin === '' ? undefined : Number(rawMin);
  const max = rawMax === '' ? undefined : Number(rawMax);
  if (min !== undefined && !Number.isFinite(min)) throw new Error(`Invalid ${label} minimum "${rawMin}"`);
  if (max !== undefined && !Number.isFinite(max)) throw new Error(`Invalid ${label} maximum "${rawMax}"`);
  if (min !== undefined && max !== undefined && min > max) throw new Error(`Invalid ${label} range "${raw}": minimum is above maximum`);
  return { min, max };
}

export function parseAumRange(raw: string): Range | undefined {
  const text = cleanText(raw);
  if (text === '') return undefined;
  const parts = text.split(':');
  if (parts.length !== 2) throw new Error(`Invalid AUM range "${raw}": use min:max (a single colon; '' or ':' means no restriction)`);
  const lower = parseAumBound(parts[0]);
  const upper = parseAumBound(parts[1]);
  const min = lower.preset ? AUM_PRESET_BOUNDS[lower.preset].min : lower.value;
  const max = upper.preset ? AUM_PRESET_BOUNDS[upper.preset].max : upper.value;
  if (min !== undefined && max !== undefined && min > max) throw new Error(`Invalid AUM range "${raw}": minimum is above maximum`);
  return { min, max };
}

export function parseRanges(env: Record<string, string | undefined>, prefix: 'PERFORMANCE' | 'TOTAL_RETURN'): RangeMap {
  const ranges: RangeMap = {};
  for (const period of RETURN_PERIODS) {
    const raw = envValue(env, `${prefix}_${period}`);
    if (raw === '') continue;
    const parsed = parseRange(raw, `${prefix}_${period}`);
    if (parsed && (parsed.min !== undefined || parsed.max !== undefined)) ranges[period] = parsed;
  }
  return ranges;
}

export function matchesRange(value: number | null | undefined, range: Range | undefined): boolean {
  if (!range || (range.min === undefined && range.max === undefined)) return true;
  if (value === null || value === undefined || !Number.isFinite(value)) return false;
  if (range.min !== undefined && value < range.min) return false;
  if (range.max !== undefined && value > range.max) return false;
  return true;
}

/** A young fund without the requested tenor passes a return filter (nothing is invented). */
export function matchesReturnRange(value: number | null | undefined, range: Range | undefined): boolean {
  if (!range) return true;
  if (value === null || value === undefined || !Number.isFinite(value)) return true;
  if (range.min !== undefined && value < range.min) return false;
  if (range.max !== undefined && value > range.max) return false;
  return true;
}

export const USAGE = `
ProShares static feed updater (api/proshares/**).

Usage:
  ./scripts/update-data.ts [options]        # defaults: scripts/update-data.config.json; environment overrides

Precedence: config file < advanced JSON (workflow) < nonblank workflow inputs < environment

Environment variables
  MAX_FETCHES            0            Funds to process. 0 = full pass over the
                                      catalog; a positive value resumes after the
                                      cursor in api/proshares/update-state.json.
  TICKERS                ""           Space/comma separated ticker allowlist.
                                      ANDed with the other filters.
  CATEGORY               ""           Substring match on the ProShares asset class
                                      (Equity, Fixed Income, Commodity, ...).
  AUM                    ":"          Net-asset range min:max. Accepts plain
                                      amounts, K/M/B/T suffixes and the presets
                                      nano (<$10M), micro ($10M-$300M),
                                      small ($300M-$2B), mid ($2B-$10B),
                                      large (>=$10B).
  TER                    ":"          Expense-ratio range in % (min:max).
  DIVIDEND_YIELD         ":"          Official 12-Month Yield or computed indicated
                                      yield range in %, matching the feed.
  SEC_YIELD              ":"          Published SEC 30-Day Yield range in %;
                                      only funds whose pages publish a value
                                      match an active bound. ":" accepts all.
  PERFORMANCE_YTD|1Y|3Y|5Y|10Y  ""    Annualized-return ranges (min:max).
  TOTAL_RETURN_YTD|1Y|3Y|5Y|10Y ""    Cumulative-return ranges (min:max).
  CONCURRENCY            3            Parallel fund workers.
  REQUEST_SLEEP          2            Seconds between outgoing request starts.
  MAX_RETRIES            3            Retries after the initial request
                                      (408/425/429/403/5xx); at least 1.
  HOLDINGS_PAGE_SIZE     250          Rows per generated holdings JSON page.
  HISTORY_PAGE_SIZE      1000         Rows per generated history JSON page
                                      (alias HISTORICAL_PAGE_SIZE).
  HISTORY_RANGE          max          NAV-history window: max | 20y | 10y | 5y.
  DISTRIBUTION_YEARS     10           Calendar years of distribution history
                                      per fund (the endpoint is year-scoped).
                                      A fund with published distributions
                                      re-reads only the current and previous
                                      year (older rows are kept); a full walk
                                      runs when nothing is published or the
                                      published refreshedAt is 90+ days old.
  STORE_RAW_DOWNLOADS    ""           Keep one raw sample of each source under
                                      api/proshares/raw (1/true/yes/on).
  VERBOSE                ""           Print per-fund retry and fallback notices
                                      (1/true/yes/on).
  USE_SYSTEM_CA          auto         TLS trust store: auto restarts the updater
                                      once with Bun's --use-system-ca when a
                                      request fails with an untrusted-certificate
                                      error; true always uses the system CA
                                      store; false never restarts.

Examples
  MAX_FETCHES=10 ./scripts/update-data.ts
  TICKERS="NOBL TQQQ IGHG" ./scripts/update-data.ts
  CATEGORY=Commodity AUM="300M:" ./scripts/update-data.ts
  DISTRIBUTION_YEARS=20 HISTORY_RANGE=5y ./scripts/update-data.ts
`;

/** Ticker list: any entry that is not a plain ticker is an error, never silently dropped or widened to all funds. */
export function parseTickers(raw: string): string[] {
  const tokens = raw.split(/[\s,;]+/).filter(Boolean);
  for (const token of tokens) if (!/^[A-Za-z0-9.-]{1,10}$/.test(token)) throw new Error(`TICKERS: invalid ticker "${token}"`);
  return tokens.map(token => token.toUpperCase());
}

export function readConfig(env: Record<string, string | undefined> = Bun.env as Record<string, string | undefined>): UpdaterConfig {
  const config: UpdaterConfig = {
    concurrency: Math.max(1, parsePositiveInt(envValue(env, 'CONCURRENCY'), 3)),
    requestSleep: parseNonNegativeFloat(envValue(env, 'REQUEST_SLEEP'), 1.5),
    maxFetches: parseNonNegativeInt(envValue(env, 'MAX_FETCHES'), 0),
    holdingsPageSize: parsePositiveInt(envValue(env, 'HOLDINGS_PAGE_SIZE'), 250),
    historyPageSize: parsePositiveInt(envValue(env, 'HISTORY_PAGE_SIZE', ['HISTORICAL_PAGE_SIZE']), 1000),
    historyRange: envValue(env, 'HISTORY_RANGE') || 'max',
    distributionYears: Math.max(0, parseNonNegativeInt(envValue(env, 'DISTRIBUTION_YEARS'), 10)),
    storeRawDownloads: parseBoolean(envValue(env, 'STORE_RAW_DOWNLOADS')),
    maxRetries: parseNonNegativeInt(envValue(env, 'MAX_RETRIES'), 3),
    tickers: parseTickers(envValue(env, 'TICKERS', ['PROSHARES_TICKERS'])),
    category: envValue(env, 'CATEGORY'),
    performanceRanges: parseRanges(env, 'PERFORMANCE'),
    totalReturnRanges: parseRanges(env, 'TOTAL_RETURN'),
  };
  const aum = envValue(env, 'AUM', ['AUM_RANGE']);
  config.aumRange = aum === '' && envValue(env, 'AUM') === '' && envValue(env, 'AUM_RANGE') === '' ? undefined : parseAumRange(aum === '' ? ':' : aum);
  const ter = envValue(env, 'TER', ['EXPENSE_RATIO', 'TER_RANGE']);
  config.terRange = ter === '' ? undefined : parseRange(ter, 'TER');
  const dividendYield = envValue(env, 'DIVIDEND_YIELD');
  config.dividendYieldRange = dividendYield === '' ? undefined : parseRange(dividendYield, 'DIVIDEND_YIELD');
  const secYield = envValue(env, 'SEC_YIELD');
  config.secYieldRange = secYield === '' ? undefined : parseRange(secYield, 'SEC_YIELD');
  return config;
}

// File defaults and explicit overrides: allowlisted scalar controls only, so
// GitHub Actions can resolve them without interpolating user input into bash.
// Precedence: config file < advanced JSON < nonblank inputs < environment.
export const CONTROL_NAMES = [
  'MAX_FETCHES', 'REQUEST_SLEEP', 'CONCURRENCY', 'AUM', 'TER', 'DIVIDEND_YIELD', 'SEC_YIELD', 'TICKERS',
  'CATEGORY', 'HOLDINGS_PAGE_SIZE', 'HISTORY_PAGE_SIZE', 'HISTORY_RANGE', 'DISTRIBUTION_YEARS', 'MAX_RETRIES',
  'STORE_RAW_DOWNLOADS', 'VERBOSE', 'USE_SYSTEM_CA',
  ...['PERFORMANCE', 'TOTAL_RETURN'].flatMap(prefix => ['YTD', '1Y', '3Y', '5Y', '10Y'].map(period => `${prefix}_${period}`)),
] as const;
export type ControlName = (typeof CONTROL_NAMES)[number];
export const CONFIG_FILE_URL = new URL('./update-data.config.json', import.meta.url);

// Legacy environment aliases that keep working; the canonical name wins when both are set.
const CONTROL_ALIASES: Record<string, string[]> = {
  TICKERS: ['PROSHARES_TICKERS'],
  HISTORY_PAGE_SIZE: ['HISTORICAL_PAGE_SIZE'],
  AUM: ['AUM_RANGE'],
  TER: ['EXPENSE_RATIO', 'TER_RANGE'],
};

export function resolveControls(
  file: unknown = {},
  advanced: unknown = {},
  inputs: unknown = {},
  env: Record<string, string | undefined> = {},
): Record<string, string> {
  const result: Record<string, string> = {};
  const known = new Set<string>(CONTROL_NAMES);
  const apply = (value: unknown, skipEmpty = false): void => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Configuration must be a JSON object');
    for (const [key, raw] of Object.entries(value)) {
      if (!known.has(key)) throw new Error(`Unknown updater control: ${key}`);
      if (skipEmpty && (raw === '' || raw === undefined || raw === null)) continue;
      if (!['string', 'number', 'boolean'].includes(typeof raw)) throw new Error(`${key}: expected string, number or boolean`);
      const text = String(raw);
      if (/[\r\n\0]/.test(text)) throw new Error(`${key}: multiline/control characters are not allowed`);
      result[key] = text;
    }
  };
  apply(file);
  apply(advanced);
  apply(inputs, true);
  for (const key of CONTROL_NAMES) {
    const name = [key, ...(CONTROL_ALIASES[key] ?? [])].find(candidate => env[candidate] !== undefined);
    if (name !== undefined) apply({ [key]: env[name] });
  }
  const integerMin: Record<string, number> = { MAX_FETCHES: 0, MAX_RETRIES: 1, DISTRIBUTION_YEARS: 0, CONCURRENCY: 1, HOLDINGS_PAGE_SIZE: 1, HISTORY_PAGE_SIZE: 1 };
  for (const [key, min] of Object.entries(integerMin)) {
    const value = result[key];
    if (value === undefined || value.trim() === '') continue;
    if (!/^\d+$/.test(value.trim()) || !Number.isSafeInteger(Number(value)) || Number(value) < min) throw new Error(`${key}: expected integer >= ${min}`);
  }
  if (result.REQUEST_SLEEP?.trim() && (!Number.isFinite(Number(result.REQUEST_SLEEP)) || Number(result.REQUEST_SLEEP) < 0)) throw new Error('REQUEST_SLEEP: expected nonnegative seconds');
  for (const key of ['STORE_RAW_DOWNLOADS', 'VERBOSE']) {
    if (result[key]?.trim() && !/^(0|1|true|false|yes|no|y|n|on|off)$/i.test(result[key].trim())) throw new Error(`${key}: expected boolean`);
  }
  if (result.USE_SYSTEM_CA !== undefined) {
    const mode = result.USE_SYSTEM_CA.trim().toLowerCase();
    if (!['auto', 'true', 'false'].includes(mode)) throw new Error('USE_SYSTEM_CA: expected auto, true or false');
    result.USE_SYSTEM_CA = mode;
  }
  if (result.HISTORY_RANGE) historyRangeDays(result.HISTORY_RANGE);
  readConfig(result); // validate every min:max filter before any request or write
  return result;
}

export async function runtimeControls(env: Record<string, string | undefined> = process.env): Promise<Record<string, string>> {
  const file: unknown = JSON.parse(await readFile(CONFIG_FILE_URL, 'utf8'));
  return resolveControls(file, {}, {}, env);
}

// ---------------------------------------------------------------------------
// HTTP layer: polite pacing, bounded retries, optional raw-sample capture
// ---------------------------------------------------------------------------

const FETCH_TIMEOUT_MS = 45_000;
const RETRY_STATUS = new Set([403, 408, 425, 429, 500, 502, 503, 504]);

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// One pacing lane per concurrent worker. A single shared gate capped total
// throughput at one request per REQUEST_SLEEP no matter how high CONCURRENCY
// was set; CONCURRENCY workers now each get their own paced lane, so
// concurrency actually multiplies throughput as documented instead of only
// overlapping wait time. Resized lazily from config.concurrency since this
// function already receives config on every call.
let requestLanes: number[] = [0];

export async function paceRequests(config: UpdaterConfig): Promise<void> {
  const gap = Math.max(0, config.requestSleep) * 1000;
  const laneCount = Math.max(1, config.concurrency);
  if (requestLanes.length !== laneCount) requestLanes = new Array(laneCount).fill(0);
  let lane = 0;
  for (let i = 1; i < requestLanes.length; i++) if (requestLanes[i] < requestLanes[lane]) lane = i;
  // Reserve the slot synchronously, before any await, so concurrent callers never pick the same lane.
  const now = Date.now();
  const start = Math.max(now, requestLanes[lane] + gap);
  requestLanes[lane] = start;
  const wait = start - now;
  if (wait > 0) await sleep(wait);
}

export function browserHeaders(): Record<string, string> {
  return {
    'User-Agent': USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
  };
}

export function jsonHeaders(): Record<string, string> {
  return {
    'User-Agent': USER_AGENT,
    Accept: 'application/json,text/plain,*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'X-Requested-With': 'XMLHttpRequest',
  };
}

const rawSamples = new Map<string, string>();

export function recordRawSample(name: string, content: string): void {
  if (!rawSamples.has(name)) rawSamples.set(name, content);
}

export function rawSampleNames(): string[] {
  return [...rawSamples.keys()].sort();
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function fetchText(
  url: string,
  headers: Record<string, string>,
  config: UpdaterConfig,
  label = url,
  rawName = '',
): Promise<string> {
  let lastError = '';
  for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
    await paceRequests(config);
    let httpFailureStatus: number | null = null;
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (response.ok) {
        const text = await response.text();
        if (config.storeRawDownloads && rawName) recordRawSample(rawName, text);
        return text;
      }
      httpFailureStatus = response.status;
      lastError = `HTTP ${response.status} ${response.statusText}`;
    } catch (error) {
      lastError = errorMessage(error);
    }
    // A 4xx not in the retry list is permanent. A terminal 5xx/network error
    // must fail immediately too: never log a phantom retry or sleep again.
    if (httpFailureStatus !== null && !RETRY_STATUS.has(httpFailureStatus)) throw new Error(`${label}: ${lastError}`);
    // 403 is retried once at most (a WAF denial rarely clears), other transient failures up to MAX_RETRIES
    if (attempt === config.maxRetries || (httpFailureStatus === 403 && attempt >= 1)) throw new Error(`${label}: ${lastError}`);
    const backoff = Math.min(30_000, 15_000 * (attempt + 1));
    outputNote(formatRetry(label, lastError, Math.round(backoff / 1000), attempt + 1, config.maxRetries));
    await sleep(backoff);
  }
  throw new Error(`${label}: ${lastError}`);
}

// ---------------------------------------------------------------------------
// (a) Fund universe — the two official finder pages
// ---------------------------------------------------------------------------

export type CatalogFund = {
  ticker: string;
  name: string;
  slug: string;
  kind: 'strategic' | 'geared';
  fundPage: string;
  assetClass: string;
  marketingCategory: string;
  strategy: string;
  dailyObjective: string;
  benchmark: string;
  benchmarkTicker: string;
  netAssetsText: string;
  netAssetsValue: number | null;
  inceptionDateText: string;
};

function finderRows(html: string): { rowHtml: string; href: string; ticker: string }[] {
  const rows: { rowHtml: string; href: string; ticker: string }[] = [];
  const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match: RegExpExecArray | null;
  while ((match = rowPattern.exec(html))) {
    const rowHtml = match[1];
    const link = /<a[^>]+href="(\/our-etfs\/(?:strategic|leveraged-and-inverse)\/[a-z0-9-]+)"[^>]*>([^<]*)<\/a>/i.exec(rowHtml);
    if (!link) continue;
    const ticker = cleanText(link[2]).toUpperCase();
    if (!/^[A-Z0-9]{1,8}$/.test(ticker)) continue;
    rows.push({ rowHtml, href: link[1], ticker });
  }
  return rows;
}

/**
 * Parses one server-rendered finder table. The strategic page carries
 * `Ticker | Fund Name | Category | Asset Class | Net Assets | Inception Date`
 * and the geared page `Ticker | Fund Name | Fund Type | Daily Objective |
 * Asset Class | Net Assets | Index/Benchmark`; both end with a hidden
 * `td_category` cell holding the marketing category.
 */
export function parseFinderCatalogPage(html: string, kind: 'strategic' | 'geared'): CatalogFund[] {
  const funds: CatalogFund[] = [];
  for (const { rowHtml, href, ticker } of finderRows(html)) {
    const cells = [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => stripTags(cell[1]));
    const hidden = /<td[^>]*class="[^"]*td_category[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(rowHtml);
    const marketingCategory = hidden ? stripTags(hidden[1]) : '';
    const slug = href.split('/').pop() || ticker.toLowerCase();
    if (kind === 'strategic') {
      funds.push({
        ticker,
        name: normalizeName(cells[1] || ticker),
        slug,
        kind,
        fundPage: `${PROSHARES_SITE}${href}`,
        marketingCategory: marketingCategory || cleanText(cells[2]),
        assetClass: cleanText(cells[3]),
        strategy: '',
        dailyObjective: '',
        benchmark: '',
        benchmarkTicker: '',
        netAssetsText: cleanText(cells[4]),
        netAssetsValue: numberOrNull(cells[4]),
        inceptionDateText: formatUsDate(cells[5]),
      });
      continue;
    }
    const objective = cleanText(cells[3]).replace(/\s+/g, '').replace(/^\+-/, '-').replace(/^(\d)/, '+$1');
    const benchmarkCell = /<td[^>]*class="[^"]*benchmark[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(rowHtml);
    const symbolMatch = /<td[^>]*class="[^"]*benchmark[^"]*"[^>]*data-symbol="([^"]*)"/i.exec(rowHtml);
    const benchmark = cleanText(benchmarkCell ? stripTags(benchmarkCell[1]) : cells[6]);
    funds.push({
      ticker,
      name: normalizeName(cells[1] || ticker),
      slug,
      kind,
      fundPage: `${PROSHARES_SITE}${href}`,
      marketingCategory,
      assetClass: cleanText(cells[4]),
      strategy: cleanText(cells[2]),
      dailyObjective: objective,
      benchmark,
      benchmarkTicker: cleanText(symbolMatch ? symbolMatch[1] : ''),
      netAssetsText: cleanText(cells[5]),
      netAssetsValue: numberOrNull(cells[5]),
      inceptionDateText: '',
    });
  }
  return funds;
}

// ---------------------------------------------------------------------------
// (b) Official fund page
// ---------------------------------------------------------------------------

export type FundPageData = {
  cusip: string;
  expenseRatio: number | null;
  expenseRatioText: string;
  expenseRatioFootnote: string;
  grossExpenseRatio: number | null;
  grossExpenseRatioText: string;
  netExpenseRatio: number | null;
  netExpenseRatioText: string;
  inceptionDate: string;
  netAssetsText: string;
  netAssetsValue: number | null;
  nav: number | null;
  navText: string;
  marketPrice: number | null;
  marketPriceText: string;
  priceAsOf: string;
  distributionFrequency: string;
  twelveMonthYield: number | null;
  twelveMonthYieldText: string;
  sec30DayYield: number | null;
  sec30DayYieldText: string;
  distributionsAsOf: string;
  distributionsNote?: string;
  characteristics: Record<string, string>;
  characteristicsAsOf: string;
  indexStats: Record<string, string>;
  indexAsOf: string;
  exposures: { label: string; rows: Record<string, unknown>[] }[];
  returns: {
    monthEnd: Record<string, number | null> & { asOfDate?: string; inceptionDate?: string };
    quarterEnd: Record<string, number | null> & { asOfDate?: string; inceptionDate?: string };
  };
};

export function extractIdText(html: string, id: string): string {
  const pattern = new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)<`, 'i');
  const match = pattern.exec(html);
  return match ? stripTags(match[1]) : '';
}

function listItems(html: string, containerId: string): Record<string, string> {
  const start = html.search(new RegExp(`id="${containerId}"`, 'i'));
  if (start < 0) return {};
  const fragment = html.slice(start, start + 12_000);
  const items: Record<string, string> = {};
  const pattern = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(fragment))) {
    const itemHtml = match[1];
    const labelMatch = /class="[^"]*about-fund__list-label[^"]*"[^>]*>([\s\S]*?)<\//i.exec(itemHtml);
    const valueMatch = /class="[^"]*about-fund__list-value[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(itemHtml);
    const label = cleanText(stripTags(labelMatch ? labelMatch[1] : ''));
    if (!label) continue;
    items[label] = valueMatch ? cleanText(stripTags(valueMatch[1])) : '';
  }
  return items;
}

const RETURN_TENOR_KEYS: Record<string, string> = {
  '1m': 'mo1',
  '3m': 'mo3',
  '6m': 'mo6',
  ytd: 'ytd',
  '1y': 'yr1',
  '3y': 'yr3',
  '5y': 'yr5',
  '10y': 'yr10',
  'since inception': 'sinceInception',
};
const RETURN_TENOR_KEYS_BY_INDEX = [...Object.values(RETURN_TENOR_KEYS), 'inceptionDate'];

function parseReturnTables(html: string): FundPageData['returns'] {
  const labels = [...html.matchAll(/(Month-End|Quarter-End) Total Returns as of (\d{1,2}\/\d{1,2}\/\d{4})/gi)].map(match => ({
    period: match[1].toLowerCase().startsWith('month') ? 'monthEnd' : 'quarterEnd',
    asOf: formatUsDate(match[2]),
  }));
  const tables = [...html.matchAll(/<table[^>]*id="total-return-table"[^>]*>([\s\S]*?)<\/table>/gi)].map(match => match[1]);
  const result: FundPageData['returns'] = { monthEnd: {}, quarterEnd: {} };
  tables.forEach((table, index) => {
    const label = labels[index] || (index === 0 ? { period: 'monthEnd', asOf: '' } : { period: 'quarterEnd', asOf: '' });
    const headers = [...table.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(cell => cleanText(stripTags(cell[1])));
    // The site prints Fund + Index, 1m … Inception Date. Map by header label so
    // a changed column set cannot silently shift the tenors.
    let tenorColumns = headers
      .map((header, columnIndex) => ({ key: RETURN_TENOR_KEYS[header.toLowerCase()], columnIndex }))
      .filter(entry => entry.key !== undefined && entry.key !== 'inceptionDateLabel');
    let inceptionColumn = headers.findIndex(header => header.toLowerCase() === 'inception date');
    if (!tenorColumns.length) {
      tenorColumns = RETURN_TENOR_KEYS_BY_INDEX.map((key, index) => ({ key, columnIndex: index + 1 }));
      inceptionColumn = RETURN_TENOR_KEYS_BY_INDEX.length + 1;
    }
    const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch: RegExpExecArray | null;
    const target: Record<string, number | null | string> = result[label.period as 'monthEnd' | 'quarterEnd'];
    target.asOfDate = label.asOf;
    while ((rowMatch = rowPattern.exec(table))) {
      const cells = [...rowMatch[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => cleanText(stripTags(cell[1])));
      if (cells.length < 3) continue;
      const rowLabel = cells[0].toLowerCase();
      if (!/(nav|market price)\s*$/.test(rowLabel)) continue;
      if (rowLabel.includes('market') && target.marketPrice) continue;
      if (rowLabel.includes('nav') && target.nav) continue;
      const basis = rowLabel.includes('market') ? 'marketPrice' : 'nav';
      (target as Record<string, unknown>)[basis] = null;
      for (const { key, columnIndex } of tenorColumns) {
        if (!key) continue;
        (target as Record<string, number | null>)[`${basis === 'nav' ? '' : 'mp'}${key}`] = numberOrNull(cells[columnIndex]);
      }
      if (inceptionColumn >= 0) (target as Record<string, unknown>).inceptionDate = formatUsDate(cells[inceptionColumn]);
    }
  });
  return result;
}

function parseExposures(html: string): { label: string; rows: Record<string, unknown>[] }[] {
  const exposures: { label: string; rows: Record<string, unknown>[] }[] = [];
  const pattern = /"label":\s*"([^"]+)",\s*"tableData":\s*(\[[\s\S]*?\n\s*\])/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    const label = cleanText(match[1]);
    try {
      const rows = JSON.parse(match[2].replace(/,\s*([\]}])/g, '$1')) as Record<string, unknown>[];
      if (Array.isArray(rows) && rows.length) exposures.push({ label, rows });
    } catch {
      // A malformed exposure block is simply skipped: it is descriptive only.
    }
  }
  return exposures;
}

export function parseFundPage(html: string): FundPageData {
  const snapshot = listItems(html, 'aboutthefund');
  const characteristics: Record<string, string> = {};
  const characteristicIds: Record<string, string> = {
    numberOfHoldings: 'Number of Holdings',
    priceEarningsRatio: 'Price/Earnings Ratio',
    priceBookRatio: 'Price/Book Ratio',
    avgMarketCap: 'Avg. Market Cap',
    weightedAverageYieldMaturity: 'Weighted Average Yield to Maturity',
    weightedaverageyieldtomaturity: 'Weighted Average Yield to Maturity',
  };
  for (const [id, label] of Object.entries(characteristicIds)) {
    const value = extractIdText(html, `characteristics-${id}`);
    if (value) characteristics[label] = value;
  }
  const navText = extractIdText(html, 'price-nav');
  const marketPriceText = extractIdText(html, 'price-marketPrice');
  const netAssetsText = extractIdText(html, 'snapshot-netAssets');
  // Equity and bond pages publish one ratio ("Expense Ratio"); the geared pages
  // publish two ("Gross Expense Ratio" / "Net Expense Ratio").
  const grossExpenseRatioText = extractIdText(html, 'snapshot-grossExpenseRatio') || cleanText(snapshot['Gross Expense Ratio'] || '');
  const netExpenseRatioText = extractIdText(html, 'snapshot-netExpenseRatio') || cleanText(snapshot['Net Expense Ratio'] || '');
  const expenseRatioText = extractIdText(html, 'snapshot-expenseRatio')
    || netExpenseRatioText
    || cleanText(snapshot['Expense Ratio'] || '');
  const twelveMonthYieldText = extractIdText(html, 'distributions-12MonthYield');
  // Present on some strategic fund pages, including equity and bond funds;
  // geared pages can omit this id even when they pay distributions.
  const sec30DayYieldText = extractIdText(html, 'distributions-sec30DayYield');
  const sec30DayYield = ratioValue(sec30DayYieldText);
  const indexStats: Record<string, string> = {};
  const indexStart = html.search(/id="index"/i);
  if (indexStart >= 0) {
    const fragment = html.slice(indexStart, indexStart + 14_000);
    const pattern = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(fragment))) {
      const text = cleanText(stripTags(match[1]));
      const split = /^(.*?)\s*(\$?[\d,]+(?:\.\d+)?\s*(?:billion|million|%)?)$/i.exec(text);
      if (split) indexStats[cleanText(split[1])] = cleanText(split[2]);
    }
  }
  return {
    cusip: extractIdText(html, 'snapshot-cusip') || cleanText(snapshot.CUSIP || ''),
    expenseRatio: ratioValue(expenseRatioText),
    expenseRatioText: cleanRatioText(expenseRatioText) || '—',
    expenseRatioFootnote: /[*\u2020\u2021\u00b0]\s*$/.test(expenseRatioText) ? expenseRatioText.trim().slice(-1) : '',
    // A single published ratio is both gross and net (no waiver is published).
    grossExpenseRatio: ratioValue(grossExpenseRatioText || netExpenseRatioText || expenseRatioText),
    grossExpenseRatioText: cleanRatioText(grossExpenseRatioText || netExpenseRatioText || expenseRatioText) || '—',
    netExpenseRatio: ratioValue(netExpenseRatioText || expenseRatioText),
    netExpenseRatioText: cleanRatioText(netExpenseRatioText || expenseRatioText) || '—',
    inceptionDate: formatUsDate(extractIdText(html, 'snapshot-inceptionDate') || snapshot['Inception Date'] || ''),
    netAssetsText: netAssetsText || cleanText(snapshot['Net Assets'] || ''),
    netAssetsValue: numberOrNull(netAssetsText || snapshot['Net Assets'] || ''),
    nav: numberOrNull(navText),
    navText: navText || '—',
    marketPrice: numberOrNull(marketPriceText),
    marketPriceText: marketPriceText || '—',
    priceAsOf: formatUsDate((extractIdText(html, 'price-asOfDate') || '').replace(/^as of\s*/i, '')),
    distributionFrequency: extractIdText(html, 'distributions-distributionFrequency') || extractIdText(html, 'snapshot-distributions'),
    twelveMonthYield: ratioValue(twelveMonthYieldText),
    twelveMonthYieldText: twelveMonthYieldText || '—',
    sec30DayYield,
    sec30DayYieldText: sec30DayYield === null ? '—' : sec30DayYieldText,
    distributionsAsOf: formatUsDate((extractIdText(html, 'distributions-asOfDate') || '').replace(/^as of\s*/i, '')),
    // The fund page states this itself when a fund never distributed.
    distributionsNote: /This fund has not made any distributions\s*\./i.test(html) ? 'This fund has not made any distributions.' : '',
    characteristics,
    characteristicsAsOf: formatUsDate((extractIdText(html, 'characteristics-asOfDate') || '').replace(/^as of\s*/i, '')),
    indexStats,
    indexAsOf: formatUsDate((extractIdText(html, 'index-asOfDate') || '').replace(/^as of\s*/i, '')),
    exposures: parseExposures(html),
    returns: parseReturnTables(html),
  };
}

// ---------------------------------------------------------------------------
// (c) Official daily holdings file (psdlyhld.csv)
// ---------------------------------------------------------------------------

export type HoldingsRow = {
  name: string;
  ticker: string;
  identifier: string;
  coupon: string;
  maturity: string;
  shares: string;
  exposure: string;
  marketValue: string;
};

export type HoldingsFile = {
  asOf: string;
  asOfIso: string;
  funds: Map<string, { name: string; rows: HoldingsRow[] }>;
};

/**
 * The file starts with a preamble (`PORTFOLIO HOLDINGS INFORMATION`,
 * `AS OF <date>`, a blank line) and then the real header. Non-equity positions
 * carry an empty Security Ticker and a SEDOL identifier; futures and swaps an
 * empty Market Value and a filled Exposure Value.
 */
export function parseHoldingsFile(text: string): HoldingsFile {
  const records = parseCsvRecords(text);
  let asOf = '';
  let headerPosition = -1;
  for (let i = 0; i < records.length; i++) {
    const first = cleanText(records[i][0] || '');
    if (!asOf && /^as of\b/i.test(first)) asOf = formatUsDate(first.replace(/^as of\s*/i, ''));
    if (cleanText(records[i][0] || '').toLowerCase() === 'fund ticker') {
      headerPosition = i;
      break;
    }
  }
  if (headerPosition < 0) throw new Error('holdings file: no "Fund Ticker" header row found');
  const index = headerIndex(records[headerPosition]);
  requireHeaders(index, 'holdings file', [
    ['Fund Ticker'], ['Fund Name'], ['Security Ticker'], ['Security Sedol', 'Security SEDOL'], ['Security Description'], ['Coupon'],
    ['Maturity Date'], ['Shares/Contracts', 'Shares Contracts'], ['Exposure Value (Notional + G/L)', 'Exposure Value'], ['Market Value'],
  ]);
  const funds = new Map<string, { name: string; rows: HoldingsRow[] }>();
  for (let i = headerPosition + 1; i < records.length; i++) {
    const row = records[i];
    const ticker = cleanText(cellAt(row, index, 'Fund Ticker')).toUpperCase();
    if (!/^[A-Z0-9]{1,8}$/.test(ticker)) continue;
    const name = normalizeName(cellAt(row, index, 'Fund Name'));
    const holding: HoldingsRow = {
      name: normalizeSecurityName(cellAt(row, index, 'Security Description')),
      ticker: cleanText(cellAt(row, index, 'Security Ticker')),
      identifier: cleanText(cellAt(row, index, 'Security Sedol', 'Security SEDOL')),
      coupon: cleanText(cellAt(row, index, 'Coupon')),
      maturity: cellAt(row, index, 'Maturity Date'),
      shares: cleanText(cellAt(row, index, 'Shares/Contracts', 'Shares Contracts')),
      exposure: cleanText(cellAt(row, index, 'Exposure Value (Notional + G/L)', 'Exposure Value')),
      marketValue: cleanText(cellAt(row, index, 'Market Value')),
    };
    const bucket = funds.get(ticker) || { name, rows: [] };
    if (!bucket.name && name) bucket.name = name;
    bucket.rows.push(holding);
    funds.set(ticker, bucket);
  }
  return { asOf, asOfIso: toIsoDate(asOf), funds };
}

/**
 * The holdings file carries no weight column, so the updater reproduces the
 * "Exposure Weight" column the fund pages render: the position value (market
 * value, or notional exposure for futures and swaps) divided by the fund's
 * total net assets as reported in that same official file — the sum of its
 * market values, which includes the "Net Other Assets (Liabilities)" line.
 * Verified against the live fund pages: TQQQ NVDA 3.11% and the Barclays swap
 * 29.64%, AGQ Silver DEC26 77.04%, NOBL BDX 1.73%, IGHG Morgan Stanley 1.62%.
 * Cash and payable lines carry no weight on the fund pages and stay blank.
 */
/**
 * The fund pages mark a ratio with a footnote marker when a fee waiver
 * applies ("1.17%*"). The marker is kept in the verbatim display strings and
 * stripped before parsing, so the value is still a number.
 */
export function ratioValue(raw: unknown): number | null {
  return numberOrNull(cleanText(raw).replace(/[*\u2020\u2021\u00b0]/g, ''));
}

/** Removes the fund page's footnote markers from a display string. */
export function cleanRatioText(raw: unknown): string {
  return cleanText(raw).replace(/\s*[*\u2020\u2021\u00b0]\s*$/, '');
}

export function holdingWeight(row: HoldingsRow, totalNetAssets: number): string {
  if (isWeightlessRow(row)) return '—';
  const value = numberOrNull(row.marketValue) ?? numberOrNull(row.exposure);
  if (value === null || !totalNetAssets) return '—';
  return round((value / totalNetAssets) * 100, 10).toFixed(10);
}

/** The "Net Other Assets (Liabilities)" / "Net Other Assets / Cash" line. */
export function isOtherAssetsRow(row: HoldingsRow): boolean {
  return /net\s+other\s+assets/i.test(row.name);
}

/**
 * Rows the fund pages render without a weight: the residual net-other-assets
 * line and its cash equivalents (Treasury bills and the ProShares money-market
 * fund it holds). Every other position — equities, bonds, futures and swaps —
 * carries the page's own number.
 */
export function isWeightlessRow(row: HoldingsRow): boolean {
  return isOtherAssetsRow(row)
    || /^treasury\s+bill/i.test(row.name)
    || /genius\s+mny\s+mkt/i.test(row.name);
}

/** Total net assets a holdings file implies: the sum of its market values. */
export function holdingsNetAssets(rows: HoldingsRow[]): number {
  return rows.reduce((sum, row) => sum + (numberOrNull(row.marketValue) ?? 0), 0);
}

/** Funds whose holdings legitimately fail a holdingsGuard check (futures, look-through, top-N lists): ticker, or '*' for every fund -> relaxed checks. */
// Per fund, from the guard run over every published sheet of 2026-10-23 (173 funds: 23 pass every check, 150 fail one or both of
// these two). The sum check of a leveraged or inverse fund is relaxed by its catalog objective (isGearedObjective), not by this
// table, so a newly launched geared fund is published without an entry here; every other fund gets every check unless it is
// listed. The column and row-count checks stay on for all.
export const HOLDINGS_GUARD_RELAX: Record<string, string[]> = {};
// numeric: a few swap or futures lines next to cash lines that carry no weight by design (Net Other Assets, Treasury bills, the
// money market fund), so fewer than 80% of the rows have one (geared and inverse swap funds, autocallable, crypto, VIX and oil
// futures funds)
for (const tickers of [
  'ACQQ ACRT ACSP AGQ BETE BETH BITI BITO BOIL DOG DUG DXD EET EETH EEV EFO EFZ EPV EUM EUO EWV EZJ GLL KOLD KRYP',
  'OILK PSQ PST QID QQDN REK RWM SCO SDD SDOW SDS SETH SH SJB SLON SPXU SQQQ SRS SRTY TBF TBT TBX UBT UCO UGL UJB',
  'ULE UPV UST UXRP VIXM VIXY XPP YCL YCS ZSL',
]) for (const ticker of tickers.split(' ')) HOLDINGS_GUARD_RELAX[ticker] = ['numeric'];
// sum: hedged funds (HDG, HYHG, IGHG) net their short futures out, option-income funds
for (const tickers of [
  'FB HDG HYHG IGHG IQQQ ISPY ITWO QB RB',
]) for (const ticker of tickers.split(' ')) HOLDINGS_GUARD_RELAX[ticker] = ['sum'];
// numeric and sum: VIX futures funds outside the geared catalog (SVXY, UVXY), RINF and the money market fund IQMM (only Treasury
// bills, no weights)
for (const tickers of [
  'IQMM RINF SVXY UVXY',
]) for (const ticker of tickers.split(' ')) HOLDINGS_GUARD_RELAX[ticker] = ['numeric', 'sum'];
/** SEC 497 of 2026-09-28 (Plan of Liquidation): October 12, 2026 is each fund's last full day of trading, distribution on October 27, 2026. */
const LIQUIDATION_2026_10_12 = 'https://www.sec.gov/Archives/edgar/data/1174610/000117461026001069/f46317d1.htm';
/** Funds the issuer closed, each confirmed from an SEC filing or the issuer notice (`source`): never fetched or guarded, last published data kept, index row marked closed. */
export const CLOSED_FUNDS: ClosedFund[] = [
  { ticker: 'ANEW', closed: '2026-10-12', source: LIQUIDATION_2026_10_12 },
  { ticker: 'CLIX', closed: '2026-10-12', source: LIQUIDATION_2026_10_12 },
  { ticker: 'CTEX', closed: '2026-10-12', source: LIQUIDATION_2026_10_12 },
  { ticker: 'DAT', closed: '2026-10-12', source: LIQUIDATION_2026_10_12 },
  { ticker: 'MAKX', closed: '2026-10-12', source: LIQUIDATION_2026_10_12 },
  { ticker: 'OND', closed: '2026-10-12', source: LIQUIDATION_2026_10_12 },
  { ticker: 'SUPL', closed: '2026-10-12', source: LIQUIDATION_2026_10_12 },
  { ticker: 'TINT', closed: '2026-10-12', source: LIQUIDATION_2026_10_12 },
  // the issuer went on publishing its NAV until 2026-10-23, trading ended with the others
  { ticker: 'UCYB', closed: '2026-10-12', source: LIQUIDATION_2026_10_12 },
  { ticker: 'VERS', closed: '2026-10-12', source: LIQUIDATION_2026_10_12 },
];

/** True for a leveraged or inverse daily objective from the geared finder page (+2x, -1x, -3x); +1x and blank are not geared. */
export function isGearedObjective(dailyObjective: string): boolean {
  const match = /^([+-]?)(\d+(?:\.\d+)?)x$/i.exec(cleanText(dailyObjective).replace(/\s+/g, ''));
  if (!match) return false;
  return match[1] === '-' || Number(match[2]) > 1;
}

/** The checks the holdings guard skips for one fund: its table entry plus 'sum' when the catalog marks it leveraged or inverse. */
export function holdingsGuardRelax(ticker: string, dailyObjective = ''): string[] {
  const relax = HOLDINGS_GUARD_RELAX[ticker] ?? HOLDINGS_GUARD_RELAX['*'] ?? [];
  return isGearedObjective(dailyObjective) && !relax.includes('sum') ? [...relax, 'sum'] : relax;
}

export function holdingsHeaders(rows: HoldingsRow[]): string[] {
  const headers = ['Name', 'Ticker', 'Identifier', 'Weight', 'Market Value', 'Shares Held'];
  if (rows.some(row => row.exposure !== '')) headers.push('Exposure Value');
  if (rows.some(row => row.coupon !== '')) headers.push('Coupon');
  if (rows.some(row => row.maturity !== '')) headers.push('Maturity Date');
  return headers;
}

/** Words that say nothing about which company a name means. */
const NAME_FILLER = new Set(['INC', 'CORP', 'CORPORATION', 'CO', 'COMPANY', 'LTD', 'LIMITED', 'PLC', 'SA', 'AG', 'NV', 'SE', 'SPA', 'ASA', 'AB', 'OYJ', 'GROUP',
  'HOLDING', 'HOLDINGS', 'THE', 'AND', 'COMMON', 'STOCK', 'SHARES', 'SHARE', 'CLASS', 'CL', 'ORDINARY', 'REG', 'ADR', 'ADS', 'SPON', 'SP', 'AMERICAN',
  'AMERICA', 'INTERNATIONAL', 'GLOBAL', 'NATIONAL', 'UNITED', 'FIRST', 'GENERAL', 'DEPOSITARY', 'REPRESENTING', 'EACH', 'ONE']);

function nameWords(name: string): string[] {
  return cleanText(name).toUpperCase().replace(/&/g, ' ').replace(/[^A-Z0-9 ]+/g, '').split(/\s+/).filter(word => word && !NAME_FILLER.has(word));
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
  const initials = cleanText(holding).toUpperCase().replace(/&/g, ' ').replace(/[^A-Z0-9 ]+/g, '').split(/\s+/)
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
export function holdingTicker(row: HoldingsRow, usListings: ReadonlyMap<string, string> | null, fund = ''): string {
  const ticker = cleanText(row.ticker);
  if (!ticker || row.exposure !== '' || row.coupon !== '' || row.maturity !== '') return '-';
  if ((TICKER_EXCEPTIONS[fund.toUpperCase()] ?? []).indexOf(cleanText(row.name).toUpperCase()) >= 0) return '-';
  if (!usListings) return ticker;
  const listed = usListings.get(ticker.toUpperCase().replace(/[/ ]/g, '.'));
  if (listed === undefined) return '-';
  return /^2[0-9A-Z]{6}$/.test(cleanText(row.identifier)) || sameCompanyName(row.name, listed, ticker) ? ticker : '-';
}

export function holdingsRowsForCsv(rows: HoldingsRow[], headers: string[], usListings: ReadonlyMap<string, string> | null = null, fund = ''): Record<string, string>[] {
  const totalNetAssets = holdingsNetAssets(rows);
  return rows.map(row => {
    const value: Record<string, string> = {
      Name: row.name || '—',
      Ticker: holdingTicker(row, usListings, fund),
      Identifier: row.identifier || '—',
      Weight: holdingWeight(row, totalNetAssets),
      'Market Value': row.marketValue || '—',
      'Shares Held': row.shares || '—',
    };
    if (headers.includes('Exposure Value')) value['Exposure Value'] = row.exposure || '—';
    if (headers.includes('Coupon')) value.Coupon = row.coupon || '—';
    if (headers.includes('Maturity Date')) value['Maturity Date'] = row.maturity || '—';
    return value;
  });
}

// ---------------------------------------------------------------------------
// (d) Official NAV history file (ByFund/<TICKER>-historical_nav.csv)
// ---------------------------------------------------------------------------

export type NavRow = {
  date: string;
  nav: number | null;
  sharesOutstanding: number | null;
  netAssets: number | null;
};

export function holdingsUrl(ticker: string): string {
  return `${PROSHARES_DATA_HOST}/ByFund/${ticker}-psdlyhld.csv`;
}

export function navHistoryUrl(ticker: string): string {
  return `${PROSHARES_DATA_HOST}/ByFund/${ticker}-historical_nav.csv`;
}

/** NAV rows per ticker of a NAV history file (the per-fund file and the all-funds file share one layout), in file order. */
export function parseNavHistoryAll(text: string): Map<string, NavRow[]> {
  const records = parseCsvRecords(text);
  const map = new Map<string, NavRow[]>();
  if (!records.length) return map;
  const index = headerIndex(records[0]);
  requireHeaders(index, 'NAV history file', [
    ['Date'], ['Ticker'], ['NAV'], ['Shares Outstanding (000)', 'Shares Outstanding 000'], ['Assets Under Management', 'AUM'],
  ]);
  for (let i = 1; i < records.length; i++) {
    const row = records[i];
    const ticker = cleanText(cellAt(row, index, 'Ticker')).toUpperCase();
    if (!/^[A-Z0-9]{1,8}$/.test(ticker)) continue;
    const date = formatUsDate(cellAt(row, index, 'Date'));
    if (!date || date === '—') continue;
    const sharesText = cellAt(row, index, 'Shares Outstanding (000)', 'Shares Outstanding 000');
    const shares = numberOrNull(sharesText);
    const list = map.get(ticker) || [];
    list.push({
      date,
      nav: numberOrNull(cellAt(row, index, 'NAV')),
      // The file publishes shares outstanding in thousands.
      sharesOutstanding: shares === null ? null : round(shares * 1000, 0),
      netAssets: numberOrNull(cellAt(row, index, 'Assets Under Management', 'AUM')),
    });
    map.set(ticker, list);
  }
  return map;
}

export function parseNavHistoryFile(text: string, ticker: string): NavRow[] {
  return parseNavHistoryAll(text).get(ticker) || [];
}

/**
 * The bulk NAV file is only a fallback for the per-fund file. For a fund that already publishes history it is used only when it
 * reaches back at least as far as the published history (`publishedFirst`, the first date of history page 1); a shorter slice
 * would rewrite the history pages without their oldest years. Returns the reason to keep the fund, or null.
 */
export function navFallbackProblem(rows: NavRow[], publishedFirst: string | null): string | null {
  if (!rows.length || !publishedFirst) return null;
  const first = rows.reduce((oldest, row) => (compareDisplayDates(row.date, oldest) < 0 ? row.date : oldest), rows[0].date);
  return compareDisplayDates(first, publishedFirst) > 0 ? `bulk NAV history starts ${first}, after the published ${publishedFirst}` : null;
}

/** Rows of the first published page of a sheet block from meta.json (`history`, `holdings`); [] when there is none or it is unreadable. */
export async function firstPublishedRows(directory: string, block: unknown): Promise<Record<string, unknown>[]> {
  const page = (block as { pages?: unknown } | null | undefined)?.pages;
  const first = Array.isArray(page) ? page[0] : undefined;
  if (typeof first !== 'string' || !first) return [];
  try {
    const rows = JSON.parse(await readFile(path.join(directory, first), 'utf8')).rows;
    return Array.isArray(rows) ? rows.filter(row => row && typeof row === 'object' && !Array.isArray(row)) : [];
  } catch {
    return [];
  }
}

/** True when at least one holdings row carries a numeric Weight (cash-only funds such as IQMM publish none at all). */
export function hasNumericWeight(rows: ReadonlyArray<Record<string, unknown>>): boolean {
  return rows.some(row => numberOrNull(row.Weight) !== null);
}

const RETURN_METRIC_KEYS = ['ytd', 'tr1y', 'tr3y', 'tr5y', 'tr10y', 'siAnn'];

/**
 * Value sets a fresh row would turn from published numbers into all-null: the expense ratio (a renamed `snapshot-expenseRatio`
 * id) and the official returns (a renamed performance column, a fund missing from the file). Honest nulls stay possible for a
 * fund that never had the value; the caller keeps a fund that would lose one.
 */
export function lostValueSets(previous: Record<string, any>, next: Record<string, any>): string[] {
  const lost: string[] = [];
  if (numberOrNull(previous.terValue) !== null && numberOrNull(next.terValue) === null) lost.push('expense ratio');
  const returns = (row: Record<string, any>): (number | null)[] => RETURN_METRIC_KEYS.map(key => numberOrNull(row.metrics?.[key]));
  if (returns(previous).some(value => value !== null) && returns(next).every(value => value === null)) lost.push('returns');
  return lost;
}

export function historyRangeDays(range: string): number | null {
  const text = cleanText(range).toLowerCase();
  if (!text || text === 'max' || text === 'all' || text === '0') return null;
  const match = /^(\d+)\s*(y|yr|year|years|m|mo|month|months|d|day|days)?$/.exec(text);
  if (!match) throw new Error(`Invalid HISTORY_RANGE "${range}": use max, <N>y, <N>m or <N>d`);
  const amount = Number(match[1]);
  if (amount <= 0) throw new Error(`Invalid HISTORY_RANGE "${range}": the window must be at least 1 (use max for everything)`);
  const unit = (match[2] || 'y').toLowerCase();
  if (unit.startsWith('y')) return amount * 365;
  if (unit.startsWith('m') && unit !== 'max') return amount * 30;
  return amount;
}

export function applyHistoryRange(rows: NavRow[], range: string): NavRow[] {
  const days = historyRangeDays(range);
  if (!days) return rows;
  const newest = rows[rows.length - 1];
  if (!newest) return rows;
  const cutoff = calendarEpoch(newest.date) - days * 86_400_000;
  return rows.filter(row => calendarEpoch(row.date) >= cutoff);
}

/**
 * HISTORY_RANGE shortens what a run refreshes, never the published history (Q29, as First-Trust FT-4): published rows dated
 * before the window's first day are kept in front of it. The join is honest only when the published history has that first
 * day with the same NAV (the history file has no market price); otherwise (a gap, a revised or split-adjusted NAV) it returns
 * null and the caller keeps the fund as published. Rows come back in the published text, so an unchanged run writes nothing.
 */
export function withOlderNavRows(windowRows: NavRow[], published: ReadonlyArray<Record<string, unknown>>): NavRow[] | null {
  const first = windowRows[0];
  if (!first) return windowRows;
  const dated = published.filter(row => Number.isFinite(calendarEpoch(row.Date)));
  const older = dated.filter(row => compareDisplayDates(cleanText(row.Date), first.date) < 0);
  if (!older.length) return windowRows;
  const joint = dated.find(row => cleanText(row.Date) === first.date);
  const nav = joint ? numberOrNull(joint.NAV) : null;
  if (!joint || nav === null || first.nav === null || Math.abs(nav - first.nav) > 1e-9) return null;
  return older
    .sort((a, b) => compareDisplayDates(cleanText(a.Date), cleanText(b.Date)))
    .map(row => ({
      date: cleanText(row.Date),
      nav: numberOrNull(row.NAV),
      sharesOutstanding: numberOrNull(row['Shares Outstanding']),
      netAssets: numberOrNull(row['Total Net Assets']),
    }))
    .concat(windowRows);
}

/** Every row of a published sheet block, pages in order; null when a listed page is unreadable (the caller keeps the fund). */
export async function publishedSheetRows(directory: string, block: unknown): Promise<Record<string, unknown>[] | null> {
  const pages = (block as { pages?: unknown } | null | undefined)?.pages;
  if (!Array.isArray(pages)) return [];
  const rows: Record<string, unknown>[] = [];
  for (const page of pages) {
    try {
      const pageRows = JSON.parse(await readFile(path.join(directory, String(page)), 'utf8')).rows;
      if (!Array.isArray(pageRows)) return null;
      pageRows.forEach((row: unknown) => { if (row && typeof row === 'object' && !Array.isArray(row)) rows.push(row as Record<string, unknown>); });
    } catch {
      return null;
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// (e) Official performance file (etf_performance.csv)
// ---------------------------------------------------------------------------

export type PerformanceRow = {
  basis: 'NAV' | 'MARKET';
  period: 'MONTH' | 'QUARTER';
  asOfDate: string;
  inceptionDate: string;
  mo1: number | null;
  mo3: number | null;
  mo6: number | null;
  ytd: number | null;
  yr1: number | null;
  yr3: number | null;
  yr5: number | null;
  yr10: number | null;
  sinceInception: number | null;
};

export function parsePerformanceFile(text: string): Map<string, PerformanceRow> {
  const records = parseCsvRecords(text);
  const map = new Map<string, PerformanceRow>();
  if (!records.length) return map;
  const index = headerIndex(records[0]);
  requireHeaders(index, 'performance file', [
    ['Fund Symbol'], ['Return Type'], ['Data Period'], ['Return Effective Date'], ['Inception Date'],
    ['1-Month Return', '1 Month Return'], ['3-Month Return', '3 Month Return'], ['6-Month Return', '6 Month Return'],
    ['Year-To-Date Return', 'Year To Date Return'], ['1-Year Return', '1 Year Return'], ['3-Year Return', '3 Year Return'],
    ['5-Year Return', '5 Year Return'], ['10-Year Return', '10 Year Return'], ['Return Since Inception'],
  ]);
  for (let i = 1; i < records.length; i++) {
    const row = records[i];
    const symbol = cleanText(cellAt(row, index, 'Fund Symbol')).toUpperCase();
    const basis = cleanText(cellAt(row, index, 'Return Type')).toUpperCase();
    const period = cleanText(cellAt(row, index, 'Data Period')).toUpperCase();
    if (!symbol || !['NAV', 'MARKET'].includes(basis) || !['MONTH', 'QUARTER'].includes(period)) continue;
    map.set(`${symbol}|${basis}|${period}`, {
      basis: basis as 'NAV' | 'MARKET',
      period: period as 'MONTH' | 'QUARTER',
      asOfDate: formatUsDate(cellAt(row, index, 'Return Effective Date')),
      inceptionDate: formatUsDate(cellAt(row, index, 'Inception Date')),
      mo1: numberOrNull(cellAt(row, index, '1-Month Return', '1 Month Return')),
      mo3: numberOrNull(cellAt(row, index, '3-Month Return', '3 Month Return')),
      mo6: numberOrNull(cellAt(row, index, '6-Month Return', '6 Month Return')),
      ytd: numberOrNull(cellAt(row, index, 'Year-To-Date Return', 'Year To Date Return')),
      yr1: numberOrNull(cellAt(row, index, '1-Year Return', '1 Year Return')),
      yr3: numberOrNull(cellAt(row, index, '3-Year Return', '3 Year Return')),
      yr5: numberOrNull(cellAt(row, index, '5-Year Return', '5 Year Return')),
      yr10: numberOrNull(cellAt(row, index, '10-Year Return', '10 Year Return')),
      sinceInception: numberOrNull(cellAt(row, index, 'Return Since Inception')),
    });
  }
  return map;
}

/** ProShares publishes annualized tenors; the cumulative twin is derived. */
export function cumulativeFromAnnualized(annualized: number | null, years: number): number | null {
  if (annualized === null || !Number.isFinite(annualized)) return null;
  const factor = (1 + annualized / 100) ** years;
  if (!Number.isFinite(factor)) return null;
  return round((factor - 1) * 100, 4);
}

// ---------------------------------------------------------------------------
// (f) Official splits file
// ---------------------------------------------------------------------------

export type SplitRow = { date: string; splitType: string; ratio: number | null; preSplitCusip: string; postSplitCusip: string };

export function parseSplitsFile(text: string): Map<string, SplitRow[]> {
  const records = parseCsvRecords(text);
  const map = new Map<string, SplitRow[]>();
  if (!records.length) return map;
  const index = headerIndex(records[0]);
  for (let i = 1; i < records.length; i++) {
    const row = records[i];
    const symbol = cleanText(cellAt(row, index, 'Symbol')).toUpperCase();
    if (!symbol) continue;
    const list = map.get(symbol) || [];
    list.push({
      date: formatUsDate(cellAt(row, index, 'Date of Split')),
      splitType: cleanText(cellAt(row, index, 'Split Type')),
      ratio: numberOrNull(cellAt(row, index, 'Ratio')),
      preSplitCusip: cleanText(cellAt(row, index, 'Pre Split Cusip')),
      postSplitCusip: cleanText(cellAt(row, index, 'Post Split Cusip')),
    });
    map.set(symbol, list);
  }
  for (const list of map.values()) list.sort((a, b) => compareDisplayDates(b.date, a.date));
  return map;
}

// ---------------------------------------------------------------------------
// (g) Official distribution summary JSON
// ---------------------------------------------------------------------------

export type DistributionRow = {
  exDate: string;
  recordDate: string;
  payableDate: string;
  dividend: number | null;
  shortTermCapGains: number | null;
  longTermCapGains: number | null;
  returnOfCapital: number | null;
  special: number | null;
  other: number | null;
};

export function distributionSummaryUrl(ticker: string, year: number): string {
  return `${PROSHARES_SITE}/api/distributionsummary?fund=${encodeURIComponent(ticker)}&year=${year}`;
}

/**
 * The endpoint answers `[]` (HTTP 200, JSON) for a year without payouts, also before inception (checked live 2026-10-26: COIA,
 * launched 2025, asked for 2015). An empty body is an empty year too. Anything else that is not a JSON array (an HTML block
 * page, an error object) throws, so the year counts as failed and the published rows are kept instead of dropped.
 */
export function parseDistributionSummary(text: string): DistributionRow[] {
  const body = String(text ?? '').trim();
  if (!body) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error(`distribution summary is not JSON: ${cleanText(stripTags(body)).slice(0, 60) || 'markup only'}`);
  }
  if (!Array.isArray(parsed)) throw new Error('distribution summary is not a JSON array');
  return parsed
    .map(entry => {
      const record = entry as Record<string, unknown>;
      return {
        exDate: formatUsDate(record.ExDate),
        recordDate: formatUsDate(record.RecordDate),
        payableDate: formatUsDate(record.PayableDate),
        dividend: numberOrNull(record.Dividend ?? record.CashDividendPerShare),
        shortTermCapGains: numberOrNull(record.ShortTermCapGains),
        longTermCapGains: numberOrNull(record.LongTermCapGains),
        returnOfCapital: numberOrNull(record.ReturnOfCapital),
        special: numberOrNull(record.SpecialPerShare),
        other: numberOrNull(record.OtherPerShare),
      } satisfies DistributionRow;
    })
    .filter(row => row.exDate !== '—' || row.dividend !== null)
    .sort((a, b) => compareDisplayDates(a.exDate, b.exDate));
}

export const DISTRIBUTION_HEADERS = [
  'Ex-Date',
  'Record Date',
  'Payable Date',
  'Dividend',
  'ST Cap Gains',
  'LT Cap Gains',
  'Return of Capital',
];

function moneyCell(value: number | null): string {
  return value === null ? '—' : value.toFixed(6);
}

function dateCell(value: string): string {
  if (!value || value === '—') return '—';
  const iso = calendarIso(value);
  if (!iso) return value;
  return `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;
}

export function distributionRowsForCsv(rows: DistributionRow[]): Record<string, string>[] {
  return rows.map(row => ({
    'Ex-Date': dateCell(row.exDate),
    'Record Date': dateCell(row.recordDate),
    'Payable Date': dateCell(row.payableDate),
    Dividend: moneyCell(row.dividend),
    'ST Cap Gains': moneyCell(row.shortTermCapGains),
    'LT Cap Gains': moneyCell(row.longTermCapGains),
    'Return of Capital': moneyCell(row.returnOfCapital),
  }));
}

// Older distribution years are immutable history. A fund that already publishes distributions re-reads only the
// current and the previous calendar year; the older published rows are kept and merged. A full walk of every year
// happens when nothing is published yet, when a published row cannot be read back, or when the published
// `distributions.refreshedAt` is older than DISTRIBUTION_REFRESH_DAYS plus a per-ticker stagger of up to
// DISTRIBUTION_REFRESH_STAGGER_DAYS (so the funds do not all refresh in the same run).
export const DISTRIBUTION_REFRESH_DAYS = 90;
export const DISTRIBUTION_REFRESH_STAGGER_DAYS = 30;

/** Published CSV rows (`26-Dec-2017`, `0.212820`, `—`) back to DistributionRow; null when any row is unreadable. */
export function readPublishedDistributions(rows: unknown): DistributionRow[] | null {
  if (!Array.isArray(rows)) return null;
  const money = (cell: unknown): number | null => (cell === '—' || cell === undefined || cell === null ? null : numberOrNull(cell));
  const out: DistributionRow[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const exDate = formatUsDate(row?.['Ex-Date']);
    if (exDate === '—' || Number.isNaN(calendarEpoch(exDate))) return null;
    out.push({
      exDate,
      recordDate: formatUsDate(row['Record Date']),
      payableDate: formatUsDate(row['Payable Date']),
      dividend: money(row.Dividend),
      shortTermCapGains: money(row['ST Cap Gains']),
      longTermCapGains: money(row['LT Cap Gains']),
      returnOfCapital: money(row['Return of Capital']),
      special: null,
      other: null,
    });
  }
  return out;
}

export function distributionRefreshDue(ticker: string, refreshedAt: unknown, now: Date): boolean {
  const refreshed = typeof refreshedAt === 'string' ? Date.parse(`${refreshedAt.slice(0, 10)}T00:00:00Z`) : NaN;
  if (Number.isNaN(refreshed)) return false; // unknown stamp on a published feed: backfilled by the caller, not a reason for a full walk
  const stagger = [...ticker].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % DISTRIBUTION_REFRESH_STAGGER_DAYS, 0);
  return now.getTime() - refreshed >= (DISTRIBUTION_REFRESH_DAYS + stagger) * 86_400_000;
}

export type DistributionFetch = { rows: DistributionRow[]; failed: boolean; full: boolean; requests: number; refreshedAt: string | null };

/**
 * Distribution history of one fund. `published` is the previous meta.distributions block (rows + refreshedAt) or null.
 * Full walk: every year down to DISTRIBUTION_YEARS, stopping after two empty years. Recent mode: current and previous
 * year from the endpoint. In both modes the published rows older than the last year asked are merged back.
 */
export async function fetchDistributions(
  ticker: string,
  config: UpdaterConfig,
  published: { rows?: unknown; refreshedAt?: unknown } | null,
  now: Date = new Date(),
): Promise<DistributionFetch> {
  const currentYear = now.getUTCFullYear();
  const today = now.toISOString().slice(0, 10);
  const kept = published ? readPublishedDistributions(published.rows) : null;
  const previousStamp = typeof published?.refreshedAt === 'string' && published.refreshedAt ? published.refreshedAt : null;
  const recent = Boolean(kept && kept.length > 0 && !distributionRefreshDue(ticker, previousStamp, now));
  const span = recent ? Math.min(1, config.distributionYears) : config.distributionYears;
  const rows: DistributionRow[] = [];
  let failed = false;
  let requests = 0;
  let emptyYears = 0;
  let lastYear = currentYear;
  for (let year = currentYear; year >= currentYear - span; year--) {
    lastYear = year;
    requests++;
    try {
      const text = await fetchText(
        distributionSummaryUrl(ticker, year),
        jsonHeaders(),
        config,
        `${ticker} distributions ${year}`,
        rows.length === 0 && year === currentYear ? `distributions-${ticker}-${year}.json` : '',
      );
      const parsed = parseDistributionSummary(text);
      if (parsed.length) {
        emptyYears = 0;
        rows.push(...parsed);
      } else {
        emptyYears++;
      }
    } catch (error) {
      outputNote(`${ticker}: distributions ${year} failed - ${errorMessage(error)}`);
      failed = true;
      emptyYears++;
    }
    if (!recent && emptyYears >= 2) break;
  }
  // Published years older than the last year asked are history the endpoint was not asked about: kept in both modes (a full
  // walk stops after two empty years, so a fund that paid only years ago would otherwise lose its whole table).
  if (kept) {
    const oldest = currentYear - config.distributionYears;
    for (const row of kept) {
      const year = Number((calendarIso(row.exDate) ?? '').slice(0, 4));
      if (year < lastYear && year >= oldest) rows.push(row);
    }
  }
  rows.sort((a, b) => compareDisplayDates(a.exDate, b.exDate));
  // The stamp moves only with a full walk; a recent-only run keeps it, or backfills it once for a feed built by full walks.
  const refreshedAt = recent ? previousStamp ?? today : failed ? previousStamp : today;
  return { rows, failed, full: !recent, requests, refreshedAt };
}

const FREQUENCY_PAYMENTS: Record<string, number> = {
  weekly: 52,
  monthly: 12,
  quarterly: 4,
  'semi-annual': 2,
  semiannually: 2,
  'semi-annually': 2,
  semiannual: 2,
  annual: 1,
  annually: 1,
};

export function normalizeDistributionFrequency(label: unknown): string {
  const raw = cleanText(label);
  const normalized = raw.toLowerCase().replace(/[‐‑‒–—]/g, '-').replace(/\s+/g, ' ');
  if (!normalized) return '—';
  if (normalized === 'weekly') return 'Weekly';
  if (normalized === 'monthly') return 'Monthly';
  if (normalized === 'quarterly') return 'Quarterly';
  if (['semi-annual', 'semi-annually', 'semiannual'].includes(normalized)) return 'Semi-annually';
  if (['annual', 'annually'].includes(normalized)) return 'Annually';
  if (normalized === 'none') return 'None';
  if (normalized === 'irregular') return 'Irregular';
  if (normalized === 'unknown') return 'Unknown';
  return raw;
}

export function paymentsPerYear(frequency: string): number | null {
  return FREQUENCY_PAYMENTS[cleanText(frequency).toLowerCase()] ?? null;
}

/** Indicated yield: latest distribution x payments per year / NAV (labelled). */
export function indicatedYield(latest: number | null, frequency: string, nav: number | null): number | null {
  if (latest === null || nav === null || nav <= 0) return null;
  const payments = paymentsPerYear(frequency);
  if (!payments) return null;
  return round(((latest * payments) / nav) * 100, 4);
}

/** Same published-or-indicated basis for the feed AND its DIVIDEND_YIELD filter. */
export function resolveDividendYield(published: number | null, latest: number | null, frequency: string, nav: number | null): { indicated: number | null; effective: number | null } {
  const indicated = indicatedYield(latest, frequency, nav);
  return { indicated, effective: published ?? indicated };
}

// ---------------------------------------------------------------------------
// (h) Nasdaq Trader symbol directory (listing exchange, Overview only)
// ---------------------------------------------------------------------------

export function parseSymbolDirectory(text: string, exchangeByCode: Record<string, string>): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const cells = line.split('|');
    if (cells.length < 3) continue;
    const ticker = cleanText(cells[0]).toUpperCase();
    if (!ticker || ticker === 'ACT SYMBOL' || ticker.startsWith('File Creation Time')) continue;
    const exchange = exchangeByCode[cleanText(cells[2]).toUpperCase()] || cleanText(cells[2]);
    if (exchange && !map.has(ticker)) map.set(ticker, exchange);
  }
  return map;
}

/** Security names of a Nasdaq Trader symbol directory file (nasdaqlisted.txt or otherlisted.txt): ticker -> name, CQS dots kept. */
export function parseSymbolNames(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const cells = line.split('|');
    if (cells.length < 3) continue;
    const ticker = cleanText(cells[0]).toUpperCase();
    if (!ticker || ticker === 'ACT SYMBOL' || ticker === 'SYMBOL' || ticker.startsWith('FILE CREATION TIME')) continue;
    if (!map.has(ticker)) map.set(ticker, cleanText(cells[1]));
  }
  return map;
}

// ---------------------------------------------------------------------------
// Deterministic writes (content-compare before touching a file)
// ---------------------------------------------------------------------------

export function serialize(value: unknown): string {
  return `${JSON.stringify(value, null, 1)}\n`;
}

export async function writeIfChanged(file: string, contents: string): Promise<'written' | 'unchanged'> {
  if (existsSync(file)) {
    const previous = await readFile(file, 'utf8');
    if (previous === contents) return 'unchanged';
  }
  await atomicWrite(file, contents);
  return 'written';
}

/** tmp file + rename, so a killed run never leaves a truncated JSON file. */
export async function atomicWrite(file: string, contents: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, contents, 'utf8');
  await rename(tmp, file);
}

// catalogReadAt/generatedAt are freshly stamped every run, so a raw text
// comparison (writeIfChanged) would rewrite a fund's meta.json on every run
// even when its actual data is identical. catalogReadAt lives nested inside
// meta.source, not at the top level, so the exclusion has to recurse — same
// as outputStable() already does for the console's unchanged/updated label.
export function samePublishedContent(previous: string, value: unknown): boolean {
  const withoutRunTimestamp = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(withoutRunTimestamp);
    if (!item || typeof item !== 'object') return item;
    const { generatedAt, catalogReadAt, savedAt, ...content } = item as Record<string, unknown>;
    return Object.fromEntries(Object.entries(content).map(([key, val]) => [key, withoutRunTimestamp(val)]));
  };
  try {
    return JSON.stringify(withoutRunTimestamp(JSON.parse(previous))) === JSON.stringify(withoutRunTimestamp(value));
  } catch { return false; }
}

export async function writeJsonIfChanged(file: string, value: unknown): Promise<'written' | 'unchanged'> {
  const text = serialize(value);
  if (existsSync(file)) {
    const previous = await readFile(file, 'utf8');
    if (previous === text || samePublishedContent(previous, value)) return 'unchanged';
  }
  await atomicWrite(file, text);
  return 'written';
}

export function pageName(page: number): string {
  return `${String(page).padStart(3, '0')}.json`;
}

export type SheetWriteResult = { manifest: { pages: string[]; pageSize: number; totalRows: number }; written: number; removed: number };

/**
 * Writes `holdings/001.json…` pages only when their bytes change and removes
 * pages the current row count no longer needs, so an unchanged run leaves the
 * working tree alone.
 */
export async function writeSheetPages(
  fundDirectory: string,
  sheet: 'holdings' | 'history',
  ticker: string,
  headers: string[],
  rows: Record<string, string>[],
  pageSize: number,
  prune = true,
): Promise<SheetWriteResult> {
  const directory = path.join(fundDirectory, sheet);
  const pageCount = Math.max(0, Math.ceil(rows.length / pageSize));
  let written = 0;
  let removed = 0;
  const pages: string[] = [];
  for (let page = 1; page <= pageCount; page++) {
    const slice = rows.slice((page - 1) * pageSize, page * pageSize);
    const envelope = {
      ticker,
      page,
      pageSize,
      totalRows: rows.length,
      headers,
      rows: slice,
    };
    const relative = `./${sheet}/${pageName(page)}`;
    const result = await writeIfChanged(path.join(directory, pageName(page)), serialize(envelope));
    if (result === 'written') written++;
    pages.push(relative);
  }
  if (prune) removed = await pruneSheetPages(directory, pageCount);
  return { manifest: { pages, pageSize, totalRows: rows.length }, written, removed };
}

/** Removes pages beyond the current page count; called only after the new meta.json is written. */
export async function pruneSheetPages(directory: string, pageCount: number): Promise<number> {
  let removed = 0;
  if (!existsSync(directory)) return removed;
  for (const file of await readdir(directory)) {
    const match = /^(\d{3})\.json$/.exec(file);
    if (!match) continue;
    if (Number(match[1]) <= pageCount) continue;
    await rm(path.join(directory, file));
    removed++;
  }
  return removed;
}

// ---------------------------------------------------------------------------
// Feed assembly
// ---------------------------------------------------------------------------

export type FundArtifacts = {
  entry: Record<string, unknown>;
  meta: Record<string, unknown>;
  holdingsHeaders: string[];
  holdingsRows: Record<string, string>[];
  historyHeaders: string[];
  historyRows: Record<string, string>[];
  changed: boolean;
};

function documentsFor(ticker: string): Record<string, string> {
  const lower = ticker.toLowerCase();
  const viewer = (label: string) => `${PROSHARES_SITE}/regulatory-document-viewer-page?ticker=${ticker}&document-label=${label}`;
  return {
    factSheet: `${PROSHARES_SITE}/globalassets/proshares/fact-sheet/prosharesfactsheet${lower}.pdf`,
    fundProfile: `${PROSHARES_SITE}/globalassets/proshares/fund-profile/proshares_profile_${lower}.pdf`,
    summaryProspectus: viewer('summary-prospectus'),
    statutoryProspectus: viewer('statutory-prospectus'),
    sai: viewer('statement-of-additional-information'),
    annualReport: viewer('annual-report'),
    semiAnnualReport: viewer('semi-annual-report'),
  };
}

function performanceBlock(row: PerformanceRow | undefined): Record<string, unknown> {
  if (!row) {
    return { asOfDate: '—', mo1: null, qtd: null, ytd: null, yr1: null, yr3: null, yr5: null, yr10: null, sinceInception: null };
  }
  const block: Record<string, unknown> = {
    asOfDate: row.asOfDate || '—',
    inceptionDate: row.inceptionDate || '—',
    mo1: row.mo1,
    mo3: row.mo3,
    mo6: row.mo6,
    ytd: row.ytd,
    yr1: row.yr1,
    yr3: row.yr3,
    yr5: row.yr5,
    yr10: row.yr10,
    sinceInception: row.sinceInception,
    mo1Text: formatPercentText(row.mo1),
    ytdText: formatPercentText(row.ytd),
    yr1Text: formatPercentText(row.yr1),
    yr3Text: formatPercentText(row.yr3),
    yr5Text: formatPercentText(row.yr5),
    yr10Text: formatPercentText(row.yr10),
    sinceInceptionText: formatPercentText(row.sinceInception),
  };
  return block;
}

/**
 * A horizon is published only when the fund is at least that old at the table date (a young fund must show null,
 * never a placeholder 0): the shared calendar-anniversary rule (fundAgeAtLeast, inclusive). Unknown inception or table
 * date keeps the provider value.
 */
export function tenorAvailable(row: PerformanceRow | undefined, years: number): boolean {
  return Boolean(row) && fundAgeAtLeast(row?.inceptionDate, row?.asOfDate, years);
}

/** ISO date of the official month-end performance table row (not the NAV date), or null when unknown. */
export function performanceAsOfIso(row: PerformanceRow | undefined): string | null {
  const iso = toIsoDate(row?.asOfDate && row.asOfDate !== '—' ? row.asOfDate : '');
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

export function buildFeed(inputs: {
  fund: CatalogFund;
  page: FundPageData;
  performanceNavMonth: PerformanceRow | undefined;
  performanceMarketMonth: PerformanceRow | undefined;
  performanceNavQuarter: PerformanceRow | undefined;
  performanceMarketQuarter: PerformanceRow | undefined;
  navRows: NavRow[];
  holdingsRows: HoldingsRow[];
  holdingsAsOf: string;
  holdingsSourceLabel: string;
  distributions: DistributionRow[];
  distributionsRefreshedAt?: string | null;
  exchange: string;
  exchangeSource: string;
  /** U.S. listings of the Nasdaq Trader symbol directory (ticker -> name), null when it failed this run. */
  usListings?: ReadonlyMap<string, string> | null;
  splits: SplitRow[];
  config: UpdaterConfig;
  catalogReadAt: string;
}): FundArtifacts {
  const {
    fund, page, performanceNavMonth, performanceNavQuarter, performanceMarketMonth, performanceMarketQuarter,
    navRows, holdingsRows, holdingsAsOf, holdingsSourceLabel, distributions, distributionsRefreshedAt, exchange, exchangeSource, splits, config, catalogReadAt,
  } = inputs;

  const orderedNavRows = [...navRows].sort((a, b) => compareDisplayDates(a.date, b.date));
  const latest = orderedNavRows.length ? orderedNavRows[orderedNavRows.length - 1] : null;
  const netAssets = latest?.netAssets ?? page.netAssetsValue ?? fund.netAssetsValue ?? null;
  const nav = numberOrNull(page.navText) ?? latest?.nav ?? null;
  const marketPrice = page.marketPrice ?? null;
  const premiumDiscountValue = nav && marketPrice ? round(((marketPrice - nav) / nav) * 100, 4) : null;
  const asOfDate = page.priceAsOf && page.priceAsOf !== '—' ? page.priceAsOf : latest?.date || '—';
  const frequency = normalizeDistributionFrequency(page.distributionFrequency);
  const latestDistribution = distributions.length ? distributions[distributions.length - 1] : null;
  const payments = paymentsPerYear(frequency);
  // The Yield the site publishes: the official 12-Month Yield where ProShares
  // prints one (strategic pages), otherwise the indicated yield computed from
  // the latest official distribution. Funds that never distributed keep '—'.
  const publishedYield = page.twelveMonthYield;
  const { indicated, effective: effectiveYield } = resolveDividendYield(publishedYield, latestDistribution?.dividend ?? null, frequency, nav);
  const effectiveYieldBasis = publishedYield !== null
    ? 'official ProShares 12-Month Yield (page distributions block)'
    : indicated !== null
      ? 'indicated yield computed by the updater from the latest official distribution (ProShares publishes no 12-Month Yield for this fund)'
      : distributions.length
        ? payments === null
          ? 'not published by ProShares; official distributions exist but no payment frequency is published (cannot annualize without guessing)'
          : 'not published by ProShares; no usable recent dividend amount to annualize (data limitation)'
        : 'not published by ProShares and no distributions yet (data limitation)';
  const secYieldKind = page.sec30DayYield === null
    ? 'not published on this fund page (data limitation)'
    : 'official ProShares SEC 30-Day Yield (page distributions block)';
  const holdingsCsvHeaders = holdingsHeaders(holdingsRows);
  const holdingsCsvRows = holdingsRowsForCsv(holdingsRows, holdingsCsvHeaders, inputs.usListings ?? null, fund.ticker);

  const historyHeaders = ['Date', 'NAV', 'Shares Outstanding', 'Total Net Assets'];
  const historyRows = orderedNavRows.map(row => ({
    Date: row.date,
    NAV: row.nav === null ? '—' : String(row.nav),
    'Shares Outstanding': row.sharesOutstanding === null ? '—' : String(row.sharesOutstanding),
    'Total Net Assets': row.netAssets === null ? '—' : String(row.netAssets),
  }));

  const distributionCsvRows = distributionRowsForCsv(distributions);
  const navMonth = performanceBlock(performanceNavMonth);
  const navQuarter = performanceBlock(performanceNavQuarter);
  const marketMonth = performanceBlock(performanceMarketMonth);
  const marketQuarter = performanceBlock(performanceMarketQuarter);

  const tenor = (value: number | null | undefined, years: number): number | null => (tenorAvailable(performanceNavMonth, years) ? value ?? null : null);
  const metrics = {
    ytd: performanceNavMonth?.ytd ?? null,
    tr1y: tenor(performanceNavMonth?.yr1, 1),
    tr3y: cumulativeFromAnnualized(tenor(performanceNavMonth?.yr3, 3), 3),
    tr5y: cumulativeFromAnnualized(tenor(performanceNavMonth?.yr5, 5), 5),
    tr10y: cumulativeFromAnnualized(tenor(performanceNavMonth?.yr10, 10), 10),
    cagr3y: tenor(performanceNavMonth?.yr3, 3),
    cagr5y: tenor(performanceNavMonth?.yr5, 5),
    cagr10y: tenor(performanceNavMonth?.yr10, 10),
    siAnn: tenorAvailable(performanceNavMonth, 1) ? performanceNavMonth?.sinceInception ?? null : null,
    dividendYield: effectiveYield,
    dividendYieldText: formatPercentText(effectiveYield),
    dividendYieldBasis: dividendYieldBasisCode(publishedYield, indicated),
    dividendYieldBasisText: effectiveYieldBasis,
    dividendYieldComputed: publishedYield === null && indicated !== null,
    secYield: page.sec30DayYield,
    secYieldText: page.sec30DayYieldText,
    secYieldKind,
    returnsBasis: 'official ProShares performance file (etf_performance.csv, NAV total return, month-end)',
    performanceAsOf: performanceAsOfIso(performanceNavMonth),
  };

  const entry: Record<string, unknown> = {
    ticker: fund.ticker,
    name: fund.name,
    category: fund.assetClass || 'ETF',
    marketingCategory: fund.marketingCategory,
    strategy: fund.strategy,
    dailyObjective: fund.dailyObjective,
    benchmark: fund.benchmark,
    fundPage: fund.fundPage,
    dataFile: `./funds/${fund.ticker}/meta.json`,
    cusip: page.cusip || null,
    isin: null,
    ter: page.netExpenseRatioText || page.expenseRatioText || '—',
    terValue: page.netExpenseRatio ?? page.expenseRatio,
    terGross: page.grossExpenseRatioText || page.netExpenseRatioText || page.expenseRatioText || '—',
    terGrossValue: page.grossExpenseRatio ?? page.netExpenseRatio ?? page.expenseRatio,
    terNet: page.netExpenseRatioText || page.expenseRatioText || '—',
    terNetValue: page.netExpenseRatio ?? page.expenseRatio,
    nav: nav === null ? '—' : `$${nav.toFixed(2)}`,
    navValue: nav,
    aum: formatAumDisplay(netAssets),
    aumValue: netAssets,
    asOfDate,
    netAssetsAsOf: latest?.netAssets != null ? latest.date : page.priceAsOf || '—',
    inceptionDate: page.inceptionDate || fund.inceptionDateText || '—',
    exchange: exchange || '—',
    closePrice: marketPrice === null ? '—' : `$${marketPrice.toFixed(2)}`,
    closePriceValue: marketPrice,
    premiumDiscount: premiumDiscountValue === null ? '—' : `${premiumDiscountValue.toFixed(2)}%`,
    premiumDiscountValue,
    distributions: {
      frequency: frequency === '—' ? '—' : frequency,
      note: page.distributionsNote || null,
      exDate: latestDistribution?.exDate && latestDistribution.exDate !== '—' ? latestDistribution.exDate : '—',
      dividend: latestDistribution?.dividend === null || latestDistribution?.dividend === undefined
        ? '—'
        : latestDistribution.dividend.toFixed(4),
    },
    distributionFrequency: frequency,
    returns: {
      monthEnd: { ...navMonth, marketPrice: marketMonth },
      quarterEnd: { ...navQuarter, marketPrice: marketQuarter },
    },
    metrics,
    holdings: holdingsCsvRows.length,
    history: historyRows.length,
  };

  const meta: Record<string, unknown> = {
    ticker: fund.ticker,
    name: fund.name,
    category: fund.assetClass || 'ETF',
    categoryPath: [fund.assetClass, fund.marketingCategory || fund.strategy].filter(Boolean).join(' > '),
    source: {
      fundPage: fund.fundPage,
      fundFinder: fund.kind === 'strategic' ? STRATEGIC_FINDER_URL : GEARED_FINDER_URL,
      holdingsDownload: `${PROSHARES_DATA_HOST}/ByFund/${fund.ticker}-psdlyhld.csv`,
      holdingsAll: HOLDINGS_ALL_URL,
      historyDownload: navHistoryUrl(fund.ticker),
      historyAll: NAV_HISTORY_ALL_URL,
      performanceFile: PERFORMANCE_URL,
      splitsFile: SPLITS_URL,
      distributionsApi: distributionSummaryUrl(fund.ticker, new Date().getUTCFullYear()),
      exchangeSource,
      holdingsSource: holdingsSourceLabel,
      historySource: `official ProShares NAV history file (ByFund/${fund.ticker}-historical_nav.csv)`,
      provider: 'ProShares public fund pages and the official ProShares/ProFunds data host',
      catalogReadAt,
      secYield: secYieldKind,
    },
    identifiers: {
      cusip: page.cusip || null,
      isin: null,
      indexTicker: fund.benchmarkTicker || null,
      indexName: fund.benchmark || null,
      sedolNote: 'positions identify by SEDOL (Security Sedol) in the official holdings file',
    },
    expenseRatio: {
      display: page.netExpenseRatioText || page.expenseRatioText || '—',
      value: page.netExpenseRatio ?? page.expenseRatio,
      gross: { display: page.grossExpenseRatioText || '—', value: page.grossExpenseRatio },
      net: { display: page.netExpenseRatioText || '—', value: page.netExpenseRatio },
      footnote: page.expenseRatioFootnote || null,
      note: page.grossExpenseRatio !== null && page.grossExpenseRatio !== page.netExpenseRatio
        ? 'ProShares publishes a gross and a net expense ratio for this fund; the feed headline is the net ratio'
        : 'ProShares publishes a single expense ratio for this fund',
    },
    nav: { display: nav === null ? '—' : `$${nav.toFixed(2)}`, value: nav, asOfDate },
    marketPrice: { display: marketPrice === null ? '—' : `$${marketPrice.toFixed(2)}`, value: marketPrice, asOfDate },
    premiumDiscount: {
      display: premiumDiscountValue === null ? '—' : `${premiumDiscountValue.toFixed(2)}%`,
      value: premiumDiscountValue,
      computed: true,
      formula: '(market price − NAV) / NAV',
    },
    aum: {
      display: formatAumDisplay(netAssets),
      value: netAssets,
      asOfDate: latest?.netAssets != null ? latest.date : page.priceAsOf || '—',
      source: latest?.netAssets != null ? 'official ProShares NAV history file (Assets Under Management); display and value share this one source and date' : 'fund page Net Assets (the NAV history file had no value)',
    },
    yields: {
      dividendYield: page.twelveMonthYield,
      dividendYieldText: page.twelveMonthYieldText,
      dividendYieldKind: 'official ProShares 12-Month Yield (sum of the last 12 months of dividends / the last month\'s NAV plus capital-gain distributions)',
      effectiveYield,
      effectiveYieldText: formatPercentText(effectiveYield),
      effectiveYieldBasis,
      effectiveYieldBasisCode: dividendYieldBasisCode(publishedYield, indicated),
      effectiveYieldComputed: publishedYield === null && indicated !== null,
      distributionYield: null,
      distributionYieldText: null,
      yield12M: page.twelveMonthYield,
      yield12MText: page.twelveMonthYieldText,
      indicatedYield: indicated,
      indicatedYieldText: formatPercentText(indicated),
      secYield: page.sec30DayYield,
      secYieldText: page.sec30DayYieldText,
      secYieldKind,
    },
    returns: {
      derivedFrom: 'official ProShares performance file (etf_performance.csv); cumulative tenors derived as (1 + annualized)^n − 1; market-price basis kept alongside',
      monthEnd: { ...navMonth, marketPrice: marketMonth },
      quarterEnd: { ...navQuarter, marketPrice: marketQuarter },
    },
    distributions: {
      frequency,
      paymentsPerYear: payments,
      headers: DISTRIBUTION_HEADERS,
      rows: distributionCsvRows,
      ...(distributionsRefreshedAt ? { refreshedAt: distributionsRefreshedAt } : {}),
      asOfDate: page.distributionsAsOf || '—',
      source: `${PROSHARES_SITE}/api/distributionsummary (official, year-scoped)`,
    },
    holdings: {
      pageSize: config.holdingsPageSize,
      totalRows: holdingsCsvRows.length,
      asOfDate: holdingsAsOf || '—',
      asOf: holdingsAsOf ? toIsoDate(holdingsAsOf) : '—',
      headers: holdingsCsvHeaders,
      source: holdingsSourceLabel,
      weightNote: 'Weight reproduces the fund page weight column: the position value (market value, or notional exposure for futures and swaps) divided by the fund total net assets in the same official file. The residual Net Other Assets line and its cash equivalents (Treasury bills, the ProShares money-market fund) carry no weight on the fund pages and stay blank.',
    },
    history: {
      pageSize: config.historyPageSize,
      totalRows: historyRows.length,
      asOf: latest?.date || '—',
      asOfDate: latest?.date || '—',
      headers: historyHeaders,
      source: `official ProShares NAV history file (ByFund/${fund.ticker}-historical_nav.csv)`,
    },
    officialMetrics: {
      characteristics: page.characteristics,
      characteristicsAsOf: page.characteristicsAsOf,
      index: page.indexStats,
      indexAsOf: page.indexAsOf,
      geared: { strategy: fund.strategy, dailyObjective: fund.dailyObjective, benchmark: fund.benchmark },
      splits,
      exposures: fund.ticker ? page.exposures : [],
    },
    documents: documentsFor(fund.ticker),
  };

  return {
    entry,
    meta,
    holdingsHeaders: holdingsCsvHeaders,
    holdingsRows: holdingsCsvRows,
    historyHeaders,
    historyRows,
    changed: false,
  };
}

// ---------------------------------------------------------------------------
// main()
// ---------------------------------------------------------------------------

type Stats = { updated: number; unchanged: number; skipped: number; failed: number; filtered: number };

/** Stable catalog position, even when concurrent workers finish out of order. */
export function progressLabel(ticker: string, position: number, total: number): string {
  return `[${String(position).padStart(Math.max(3, String(total).length) + 1)}/${total}] ${ticker}`;
}

export function formatElapsed(milliseconds: number): string {
  return `${(Math.max(0, milliseconds) / 1000).toFixed(1)}s`;
}

export function formatRetry(label: string, error: string, backoffSeconds: number, attempt: number, maxRetries: number): string {
  return `[ retry     ] ${label} → ${error}, backoff ${backoffSeconds}s (attempt ${attempt}/${maxRetries})`;
}

/** Presentation only: never alter the entry/metadata written to the static feed. */
export function formatFundProgress(label: string, entry: Record<string, unknown>, changed: boolean, milliseconds: number): string {
  const visible = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value !== '—';
  const metrics = entry.metrics as Record<string, unknown> | undefined;
  const fields: string[] = [];
  if (visible(entry.nav)) fields.push(`NAV ${entry.nav}`);
  const aum = numberOrNull(entry.aumValue);
  if (aum !== null) fields.push(`AUM ${formatMoneyText(aum)}`);
  if (visible(entry.ter)) fields.push(`TER ${entry.ter}`);
  if (visible(metrics?.dividendYieldText)) fields.push(`DivYld ${metrics.dividendYieldText}`);
  if (visible(entry.distributionFrequency) && entry.distributionFrequency !== '00 - None') {
    fields.push(`Freq ${entry.distributionFrequency}`);
  }
  fields.push(`holdings ${entry.holdings ?? 0}`, `history ${entry.history ?? 0}`, formatElapsed(milliseconds));
  return `${label} ok${changed ? '' : ' (unchanged)'} · ${fields.join(' · ')}`;
}

const EXCHANGE_CODES: Record<string, string> = {
  A: 'NYSE American',
  N: 'NYSE',
  P: 'NYSE Arca',
  Z: 'Cboe BZX',
  V: 'IEX',
  Q: 'Nasdaq',
  G: 'Nasdaq',
  S: 'Nasdaq',
};

export async function readPreviousIndex(): Promise<{ generatedAt: string; funds: Record<string, Record<string, unknown>> }> {
  const indexFile = path.join(API_ROOT, 'index.json');
  if (!existsSync(indexFile)) return { generatedAt: '', funds: {} };
  try {
    const parsed = JSON.parse(await readFile(indexFile, 'utf8')) as Record<string, unknown>;
    const funds: Record<string, Record<string, unknown>> = {};
    for (const fund of (parsed.funds as Record<string, unknown>[]) || []) {
      if (fund && typeof fund.ticker === 'string') funds[fund.ticker] = fund.metrics && typeof fund.metrics === 'object' ? { ...fund, metrics: migrateYieldBasis(fund.metrics as Record<string, any>) } : fund;
    }
    return { generatedAt: String(parsed.generatedAt || ''), funds };
  } catch {
    return { generatedAt: '', funds: {} };
  }
}

/** Identity of the catalog-level selection a cursor belongs to (a cursor from another selection is ignored). */
export function cursorScope(config: Pick<UpdaterConfig, 'tickers' | 'category' | 'aumRange'>): string {
  return JSON.stringify({ tickers: [...config.tickers].sort(), category: config.category.toLowerCase(), aum: config.aumRange ?? null });
}

export type DividendYieldBasis = 'official-trailing-12m' | 'official-distribution-rate' | 'official-other' | 'computed-trailing-12m' | 'indicated';

/** Short code for the definition behind dividendYield; null exactly when there is no yield. */
export function dividendYieldBasisCode(published: number | null, indicated: number | null): DividendYieldBasis | null {
  if (published !== null) return 'official-trailing-12m'; // the page 12-Month Yield
  return indicated !== null ? 'indicated' : null;
}

/**
 * Rows written before the code existed held the free text under dividendYieldBasis. Moves it to
 * dividendYieldBasisText and derives the code from it, so a kept row never pairs a yield with a wrong code.
 */
export function migrateYieldBasis(metrics: Record<string, any>): Record<string, any> {
  const raw = metrics.dividendYieldBasis;
  const codes: readonly string[] = ['official-trailing-12m', 'official-distribution-rate', 'official-other', 'computed-trailing-12m', 'indicated'];
  const text = typeof metrics.dividendYieldBasisText === 'string' ? metrics.dividendYieldBasisText : typeof raw === 'string' && !codes.includes(raw) ? raw : null;
  let code: string | null = typeof raw === 'string' && codes.includes(raw) ? raw : null;
  if (code === null && numberOrNull(metrics.dividendYield) !== null) {
    const t = String(text ?? '');
    code = t.startsWith('official ProShares 12-Month Yield') ? 'official-trailing-12m'
      : t.startsWith('indicated yield computed') || metrics.dividendYieldComputed === true ? 'indicated'
      : 'official-other';
  }
  if (numberOrNull(metrics.dividendYield) === null) code = null;
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(metrics)) {
    if (key === 'dividendYieldBasisText') continue;
    out[key] = key === 'dividendYieldBasis' ? code : value;
    if (key === 'dividendYieldBasis') out.dividendYieldBasisText = text;
  }
  if (!('dividendYieldBasis' in metrics)) Object.assign(out, { dividendYieldBasis: code, dividendYieldBasisText: text });
  return out;
}

/** Index row rebuilt from a published meta.json, for funds that have files but no index row. */
export function rowFromMeta(meta: Record<string, any>): Record<string, unknown> {
  const ticker = String(meta.ticker);
  const monthEnd = meta.returns?.monthEnd ?? {};
  const num = (value: unknown): number | null => numberOrNull(value);
  const total = (value: unknown, years: number): number | null => cumulativeFromAnnualized(num(value), years);
  const geared = meta.officialMetrics?.geared ?? {};
  const asOf = toIsoDate(monthEnd.asOfDate && monthEnd.asOfDate !== '—' ? monthEnd.asOfDate : '');
  return {
    ticker,
    name: meta.name,
    category: meta.category || 'ETF',
    marketingCategory: String(meta.categoryPath || '').split(' > ')[1] || '',
    strategy: geared.strategy || '',
    dailyObjective: geared.dailyObjective || '',
    benchmark: geared.benchmark || '',
    fundPage: meta.source?.fundPage,
    dataFile: `./funds/${ticker}/meta.json`,
    cusip: meta.identifiers?.cusip || null,
    isin: null,
    ter: meta.expenseRatio?.display ?? '—',
    terValue: num(meta.expenseRatio?.value),
    terGross: meta.expenseRatio?.gross?.display ?? '—',
    terGrossValue: num(meta.expenseRatio?.gross?.value),
    terNet: meta.expenseRatio?.net?.display ?? '—',
    terNetValue: num(meta.expenseRatio?.net?.value),
    nav: meta.nav?.display ?? '—',
    navValue: num(meta.nav?.value),
    aum: meta.aum?.display ?? '—',
    aumValue: num(meta.aum?.value),
    asOfDate: meta.nav?.asOfDate ?? '—',
    netAssetsAsOf: meta.aum?.asOfDate ?? '—',
    inceptionDate: monthEnd.inceptionDate ?? '—',
    exchange: meta.source?.exchangeSource ?? '—',
    closePrice: meta.marketPrice?.display ?? '—',
    closePriceValue: num(meta.marketPrice?.value),
    premiumDiscount: meta.premiumDiscount?.display ?? '—',
    premiumDiscountValue: num(meta.premiumDiscount?.value),
    distributions: { frequency: meta.distributions?.frequency ?? '—', note: meta.distributions?.note ?? null, exDate: meta.distributions?.rows?.[meta.distributions.rows.length - 1]?.['Ex-Date'] ?? '—', dividend: '—' },
    distributionFrequency: meta.distributions?.frequency ?? '—',
    returns: meta.returns,
    metrics: migrateYieldBasis({
      ytd: num(monthEnd.ytd), tr1y: num(monthEnd.yr1), tr3y: total(monthEnd.yr3, 3), tr5y: total(monthEnd.yr5, 5), tr10y: total(monthEnd.yr10, 10),
      cagr3y: num(monthEnd.yr3), cagr5y: num(monthEnd.yr5), cagr10y: num(monthEnd.yr10), siAnn: num(monthEnd.sinceInception),
      dividendYield: num(meta.yields?.effectiveYield), dividendYieldText: meta.yields?.effectiveYieldText ?? '—',
      dividendYieldBasis: meta.yields?.effectiveYieldBasisCode ?? null, dividendYieldBasisText: meta.yields?.effectiveYieldBasis ?? null, dividendYieldComputed: meta.yields?.effectiveYieldComputed ?? null,
      secYield: num(meta.yields?.secYield), secYieldText: meta.yields?.secYieldText ?? '—', secYieldKind: meta.yields?.secYieldKind ?? null,
      returnsBasis: 'official ProShares performance file (etf_performance.csv, NAV total return, month-end)',
      performanceAsOf: /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : null,
    }),
    holdings: num(meta.holdings?.totalRows) ?? 0,
    history: num(meta.history?.totalRows) ?? 0,
  };
}

/**
 * Index row of a catalog fund without published data (new, and its first read failed or its holdings failed the guard):
 * catalog fields only, `dataFile: null`, holdings and history 0, the full metrics key set with nulls.
 */
export function catalogOnlyRow(fund: CatalogFund): Record<string, unknown> {
  return {
    ticker: fund.ticker,
    name: fund.name,
    category: fund.assetClass || 'ETF',
    marketingCategory: fund.marketingCategory,
    strategy: fund.strategy,
    dailyObjective: fund.dailyObjective,
    benchmark: fund.benchmark,
    fundPage: fund.fundPage,
    dataFile: null,
    cusip: null,
    isin: null,
    ter: '—', terValue: null, terGross: '—', terGrossValue: null, terNet: '—', terNetValue: null,
    nav: '—', navValue: null,
    aum: formatAumDisplay(fund.netAssetsValue), aumValue: fund.netAssetsValue,
    asOfDate: '—', netAssetsAsOf: '—',
    inceptionDate: fund.inceptionDateText || '—',
    exchange: '—',
    closePrice: '—', closePriceValue: null, premiumDiscount: '—', premiumDiscountValue: null,
    distributions: { frequency: '—', note: null, exDate: '—', dividend: '—' },
    distributionFrequency: '—',
    returns: {},
    metrics: {
      ytd: null, tr1y: null, tr3y: null, tr5y: null, tr10y: null, cagr3y: null, cagr5y: null, cagr10y: null, siAnn: null,
      dividendYield: null, dividendYieldText: '—', dividendYieldBasis: null, dividendYieldBasisText: null, dividendYieldComputed: null,
      secYield: null, secYieldText: '—', secYieldKind: null,
      returnsBasis: 'no published data yet: official ProShares performance file (etf_performance.csv) once the fund is read',
      performanceAsOf: null,
    },
    holdings: 0,
    history: 0,
  };
}

/** Funds with a published meta.json that the index does not list (rows rebuilt offline). */
export async function readMissingRows(listed: Set<string>): Promise<Record<string, Record<string, unknown>>> {
  const rows: Record<string, Record<string, unknown>> = {};
  const root = path.join(API_ROOT, 'funds');
  if (!existsSync(root)) return rows;
  for (const dir of (await readdir(root)).sort()) {
    if (listed.has(dir)) continue;
    try {
      const meta = JSON.parse(await readFile(path.join(root, dir, 'meta.json'), 'utf8')) as Record<string, any>;
      if (meta?.ticker === dir) rows[dir] = rowFromMeta(meta);
    } catch { /* no meta.json: not a published fund */ }
  }
  return rows;
}

export async function readCursor(scope: string | null = null): Promise<string | null> {
  const file = path.join(API_ROOT, 'update-state.json');
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    if (scope !== null && parsed.scope !== scope) return null;
    return parsed.cursor ? String(parsed.cursor) : null;
  } catch {
    return null;
  }
}

/** Batch of at most `maxFetches` funds that continues after `cursor` and wraps around the sorted list. */
export function selectBatch<T extends { ticker: string }>(candidates: T[], maxFetches: number, cursor: string | null): T[] {
  if (maxFetches <= 0) return candidates;
  const sorted = [...candidates].sort((a, b) => a.ticker.localeCompare(b.ticker));
  const after = cursor ? sorted.filter(fund => fund.ticker.localeCompare(cursor) > 0) : sorted;
  const ordered = cursor ? [...after, ...sorted.filter(fund => fund.ticker.localeCompare(cursor) <= 0)] : sorted;
  return ordered.slice(0, maxFetches);
}

/**
 * ISO date a published index row is refreshed up to (the latest of its dated fields),
 * or null when the fund has no published data yet.
 */
export function publishedAsOf(row: Record<string, unknown> | null | undefined): string | null {
  if (!row || row.dataFile === null) return null;
  const metrics = row.metrics as Record<string, unknown> | undefined;
  const dates = [row.asOfDate, row.netAssetsAsOf, metrics?.performanceAsOf]
    .map(value => toIsoDate(value))
    .filter(value => /^\d{4}-\d{2}-\d{2}$/.test(value));
  return dates.length ? dates.sort()[dates.length - 1] : null;
}

/**
 * Run order of an unbounded run: funds without published data first, then the stalest
 * published as-of, ties alphabetical. A run cut short by the soft deadline therefore
 * leaves the freshest funds for last, and the next run starts where this one stopped.
 */
export function stalestFirst<T extends { ticker: string }>(funds: T[], published: Record<string, Record<string, unknown>>): T[] {
  const key = (fund: T): string => publishedAsOf(published[fund.ticker]) ?? '';
  return [...funds].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.ticker.localeCompare(b.ticker)));
}

/** One line for the log and the step summary: what a deadline-truncated run left behind. */
export function deadlineSummary(attempted: number, total: number, remaining: Array<{ ticker: string }>, published: Record<string, Record<string, unknown>>): string {
  const ordered = stalestFirst(remaining, published);
  const oldest = ordered.length ? `${publishedAsOf(published[ordered[0].ticker]) ?? 'never published'} (${ordered[0].ticker})` : 'none';
  return `${attempted} of ${total} funds refreshed, ${remaining.length} keep their published files, oldest remaining published as-of: ${oldest}`;
}

/** Soft deadline: the run stops taking new funds well before the 30 minute workflow timeout. */
export const SOFT_DEADLINE_MS = 25 * 60_000;

async function writeRawSamples(config: UpdaterConfig): Promise<void> {
  if (!config.storeRawDownloads) return;
  for (const [name, content] of rawSamples) {
    await writeIfChanged(path.join(API_ROOT, 'raw', name), content);
  }
}

export async function mapWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>, stopAt = Infinity): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (true) {
      if (Date.now() >= stopAt) return;
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function loadCatalogs(config: UpdaterConfig, stats: Stats): Promise<{ funds: CatalogFund[]; catalogReadAt: string }> {
  const catalogReadAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const pages: { url: string; kind: 'strategic' | 'geared' }[] = [
    { url: STRATEGIC_FINDER_URL, kind: 'strategic' },
    { url: GEARED_FINDER_URL, kind: 'geared' },
  ];
  const funds: CatalogFund[] = [];
  for (const page of pages) {
    try {
      const html = await fetchText(page.url, browserHeaders(), config, `${page.kind} finder page`, `finder-${page.kind}.html`);
      const parsed = parseFinderCatalogPage(html, page.kind);
      if (!parsed.length) throw new Error(`no fund rows found on ${page.url}`);
      funds.push(...parsed);
      console.log(`[ catalog   ] ${parsed.length} ${page.kind} funds from ${page.url}`);
    } catch (error) {
      console.error(`[ catalog   ] ${page.kind} finder page failed — ${errorMessage(error)}`);
      stats.failed++;
    }
  }
  const unique = new Map<string, CatalogFund>();
  for (const fund of funds) if (!unique.has(fund.ticker)) unique.set(fund.ticker, fund);
  return { funds: [...unique.values()].sort((a, b) => a.ticker.localeCompare(b.ticker)), catalogReadAt };
}

// --- TLS trust store (identical in every ETF repo) ---
const SYSTEM_CA_MARKER = 'ETF_UPDATER_SYSTEM_CA';
const CERT_ERROR = /UNABLE_TO_GET_ISSUER_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT|CERT_HAS_EXPIRED|unable to get (?:local )?issuer certificate|self[- ]signed certificate|certificate has expired/i;

export function isCertError(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown; cause?: unknown } | null;
  return CERT_ERROR.test(`${String(e?.code ?? '')} ${String(e?.message ?? '')}`) || (e?.cause ? isCertError(e.cause) : false);
}

export function systemCaActive(env: Record<string, string | undefined> = process.env, execArgv: string[] = process.execArgv): boolean {
  return execArgv.includes('--use-system-ca') || env.NODE_USE_SYSTEM_CA === '1' || env[SYSTEM_CA_MARKER] === '1';
}

export function reexecWithSystemCa(): never {
  const child = Bun.spawnSync([process.execPath, '--use-system-ca', ...process.argv.slice(1)], {
    env: { ...process.env, [SYSTEM_CA_MARKER]: '1' },
    stdio: ['inherit', 'inherit', 'inherit'],
  });
  process.exit(child.exitCode ?? 1);
}

/** mode: auto (restart once on an untrusted-certificate error), true (restart now), false (never). */
export function installSystemCa(mode: string, reexec: () => never = reexecWithSystemCa, active: boolean = systemCaActive()): void {
  if (mode === 'false' || active) return;
  if (mode === 'true') reexec();
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
    try { return await realFetch(...args); }
    catch (error) {
      if (!isCertError(error)) throw error;
      console.error('[ notice    ] TLS certificate not trusted; restarting once with --use-system-ca');
      return reexec();
    }
  }) as typeof fetch;
}

export async function main(config?: UpdaterConfig): Promise<void> {
  if (!config) {
    const controls = await runtimeControls();
    if (controls.VERBOSE !== undefined) process.env.VERBOSE = controls.VERBOSE;
    installSystemCa(controls.USE_SYSTEM_CA);
    config = readConfig(controls);
  }
  outputPrintConfig('ProShares', config);
  const runStartedAt = Date.now();
  const stopAt = runStartedAt + SOFT_DEADLINE_MS;
  await mkdir(path.join(API_ROOT, 'funds'), { recursive: true });
  const stats: Stats = { updated: 0, unchanged: 0, skipped: 0, failed: 0, filtered: 0 };
  const previousIndex = await readPreviousIndex();
  const previousFunds = previousIndex.funds;
  // The index must list every fund that has a meta.json, even when an earlier run shrank it.
  for (const [ticker, row] of Object.entries(await readMissingRows(new Set(Object.keys(previousFunds))))) previousFunds[ticker] = row;
  // The published rows as they were before this run (Q28 compares the final index with them).
  const previousRows = Object.values(previousFunds).slice();

  // --- catalog --------------------------------------------------------------
  const loaded = await loadCatalogs(config, stats);
  let catalog: CatalogFund[] = loaded.funds;
  const catalogReadAt = loaded.catalogReadAt;
  const catalogSource = catalog.length ? 'ProShares strategic + geared finder pages' : 'previously published index';
  // Q27: the live catalog (null when only the published feed is known); a TICKERS entry outside it and the published funds
  // (closed ones included) stops the run before any other request
  const live = catalog.length ? catalog.map(fund => fund.ticker) : null;
  assertKnownTickers(config.tickers.length ? config.tickers : null, knownTickers(live, previousRows), 'the ProShares catalog or published feed');
  if (!catalog.length) {
    const fallback = Object.values(previousFunds).map(fund => ({
      ticker: String(fund.ticker),
      name: String(fund.name || fund.ticker),
      slug: String(fund.ticker).toLowerCase(),
      kind: 'strategic' as const,
      fundPage: String(fund.fundPage || ''),
      assetClass: String(fund.category || 'ETF'),
      marketingCategory: String(fund.marketingCategory || ''),
      strategy: String(fund.strategy || ''),
      dailyObjective: String(fund.dailyObjective || ''),
      benchmark: String(fund.benchmark || ''),
      benchmarkTicker: String(fund.benchmarkTicker || ''),
      netAssetsText: String(fund.aum || ''),
      netAssetsValue: numberOrNull(fund.aumValue),
      inceptionDateText: String(fund.inceptionDate || ''),
    }));
    if (!fallback.length) throw new Error('catalog unavailable and no previously published index.json to fall back to');
    console.warn(`[ catalog   ] falling back to the previously published catalog (${fallback.length} funds)`);
    catalog = fallback;
  }

  // --- bulk official files --------------------------------------------------
  let holdingsFile: HoldingsFile = { asOf: '', asOfIso: '', funds: new Map() };
  let performance = new Map<string, PerformanceRow>();
  let splits = new Map<string, SplitRow[]>();
  let navHistoryAll: Map<string, NavRow[]> = new Map();
  let navHistoryAllLoaded = false;
  let exchanges = new Map<string, string>();
  let usListings: Map<string, string> | null = null;
  let exchangeSource = '—';

  try {
    const text = await fetchText(HOLDINGS_ALL_URL, browserHeaders(), config, 'holdings file', 'psdlyhld.csv');
    holdingsFile = parseHoldingsFile(text);
    console.log(`[ holdings  ] ${holdingsFile.funds.size} funds as of ${holdingsFile.asOf} from ${HOLDINGS_ALL_URL}`);
  } catch (error) {
    console.error(`[ holdings  ] holdings file failed — ${errorMessage(error)}`);
    stats.failed++;
  }
  try {
    const text = await fetchText(PERFORMANCE_URL, browserHeaders(), config, 'performance file', 'etf_performance.csv');
    performance = parsePerformanceFile(text);
    console.log(`[ perf      ] ${performance.size} rows from ${PERFORMANCE_URL}`);
  } catch (error) {
    console.error(`[ perf      ] performance file failed — ${errorMessage(error)}`);
    stats.failed++;
  }
  try {
    const text = await fetchText(SPLITS_URL, browserHeaders(), config, 'splits file', 'etf_splits.csv');
    splits = parseSplitsFile(text);
    console.log(`[ splits    ] ${splits.size} symbols from ${SPLITS_URL}`);
  } catch (error) {
    console.error(`[ splits    ] splits file failed — ${errorMessage(error)}`);
    stats.failed++;
  }
  {
    try {
      const [listed, other] = await Promise.all([
        fetchText(NASDAQ_LISTED_URL, browserHeaders(), config, 'nasdaqlisted symbol directory', 'nasdaq-nasdaqlisted.txt').catch(() => ''),
        fetchText(NASDAQ_OTHER_LISTED_URL, browserHeaders(), config, 'otherlisted symbol directory', 'nasdaq-otherlisted.txt').catch(() => ''),
      ]);
      const merged = new Map<string, string>();
      for (const [ticker, exchange] of parseSymbolDirectory(other, EXCHANGE_CODES)) merged.set(ticker, exchange);
      for (const [ticker, exchange] of parseSymbolDirectory(listed, { ...EXCHANGE_CODES, Q: 'Nasdaq' })) merged.set(ticker, exchange);
      if (merged.size) {
        exchanges = merged;
        // both files answered: their names tell a U.S. listing from a local exchange code (holdingTicker)
        if (listed && other) usListings = new Map(Array.from(parseSymbolNames(other)).concat(Array.from(parseSymbolNames(listed))));
        exchangeSource = 'Nasdaq Trader symbol directory (nasdaqlisted.txt + otherlisted.txt)';
        console.log(`[ exchange  ] ${exchanges.size} symbols resolved`);
      }
    } catch (error) {
      console.error(`[ exchange  ] symbol directory failed — ${errorMessage(error)}`);
    }
  }

  console.log(`[ catalog   ] ${catalog.length} ProShares ETFs (${catalogSource})`);

  const loadNavHistoryAll = async (): Promise<Map<string, NavRow[]>> => {
    if (!navHistoryAllLoaded) {
      navHistoryAllLoaded = true;
      try {
        const text = await fetchText(NAV_HISTORY_ALL_URL, browserHeaders(), config, 'NAV history file', 'historical_nav.csv');
        navHistoryAll = parseNavHistoryAll(text);
      } catch (error) {
        outputNote(`[ history   ] bulk NAV history failed — ${errorMessage(error)}`);
      }
    }
    return navHistoryAll;
  };

  // --- candidate selection (catalog-level filters, then the bounded cursor) --
  const catalogFiltersActive = Boolean(config.tickers.length || config.category || config.aumRange);
  // A closed fund leaves the queue here, before the batch: it is never fetched, guarded or reported and spends no MAX_FETCHES budget.
  let candidates = withoutClosedFunds(catalog.filter(fund => {
    if (config.tickers.length && !config.tickers.includes(fund.ticker)) return false;
    if (config.category && !(fund.assetClass || '').toLowerCase().includes(config.category.toLowerCase())) return false;
    if (config.aumRange && !matchesRange(fund.netAssetsValue, config.aumRange)) return false;
    return true;
  }), fund => fund.ticker, CLOSED_FUNDS);
  const beforeBatch = candidates.length;
  // A TICKERS run is a one-off selection: it never reads, writes or deletes the batch cursor.
  const useCursor = config.tickers.length === 0;
  const scope = cursorScope(config);
  const cursor = config.maxFetches > 0 && useCursor ? await readCursor(scope) : null;
  // A bounded run walks the alphabetical cursor; an unbounded run goes stalest first.
  candidates = config.maxFetches > 0 ? selectBatch(candidates, config.maxFetches, cursor) : stalestFirst(candidates, previousFunds);
  stats.skipped += beforeBatch - candidates.length;
  let fundFailures = 0;
  const completed: string[] = [];
  // the funds that got a fresh entry this run (not failed, not filtered): the swing block reads their Yahoo charts
  const freshTickers: string[] = [];
  outputPrintFilter(beforeBatch, catalog.length, outputHasOutputFilters({ ...config, tickers: [] }));
  const output = outputCreateReporter(API_ROOT, candidates.length);

  // --- per-fund processing --------------------------------------------------
  const results = await mapWithConcurrency(candidates, config.concurrency, async (fund, index) => {
    completed.push(fund.ticker);
    const before = await output.before(fund.ticker);
    const startedAt = Date.now();
    const directory = path.join(API_ROOT, 'funds', fund.ticker);
    // A catalog-only row (dataFile null) is not published data: the fund is still new.
    const previousRow = previousFunds[fund.ticker];
    const previous = previousRow && previousRow.dataFile !== null ? previousRow : undefined;
    try {
      const page = parseFundPage(await fetchText(fund.fundPage, browserHeaders(), config, `${fund.ticker} fund page`, `fund-${fund.ticker}.html`));

      // Filter checks that need published fund-page values.
      if (config.terRange && !matchesRange(page.expenseRatio, config.terRange)) {
        stats.filtered++;
        await output.result(fund.ticker, before, 'skipped', 'data filter');
        return;
      }
      if (config.secYieldRange && !matchesRange(page.sec30DayYield, config.secYieldRange)) {
        stats.filtered++;
        await output.result(fund.ticker, before, 'skipped', 'data filter');
        return;
      }

      const performanceNavMonth = performance.get(`${fund.ticker}|NAV|MONTH`);
      if (
        config.performanceRanges['1Y'] && !matchesReturnRange(performanceNavMonth?.yr1, config.performanceRanges['1Y']) ||
        config.performanceRanges['3Y'] && !matchesReturnRange(performanceNavMonth?.yr3, config.performanceRanges['3Y']) ||
        config.performanceRanges['5Y'] && !matchesReturnRange(performanceNavMonth?.yr5, config.performanceRanges['5Y']) ||
        config.performanceRanges['10Y'] && !matchesReturnRange(performanceNavMonth?.yr10, config.performanceRanges['10Y']) ||
        config.performanceRanges.YTD && !matchesReturnRange(performanceNavMonth?.ytd, config.performanceRanges.YTD)
      ) {
        stats.filtered++;
        await output.result(fund.ticker, before, 'skipped', 'data filter');
        return;
      }
      if (
        config.totalReturnRanges['1Y'] && !matchesReturnRange(performanceNavMonth?.yr1, config.totalReturnRanges['1Y']) ||
        config.totalReturnRanges['3Y'] && !matchesReturnRange(cumulativeFromAnnualized(performanceNavMonth?.yr3 ?? null, 3), config.totalReturnRanges['3Y']) ||
        config.totalReturnRanges['5Y'] && !matchesReturnRange(cumulativeFromAnnualized(performanceNavMonth?.yr5 ?? null, 5), config.totalReturnRanges['5Y']) ||
        config.totalReturnRanges['10Y'] && !matchesReturnRange(cumulativeFromAnnualized(performanceNavMonth?.yr10 ?? null, 10), config.totalReturnRanges['10Y']) ||
        config.totalReturnRanges.YTD && !matchesReturnRange(performanceNavMonth?.ytd, config.totalReturnRanges.YTD)
      ) {
        stats.filtered++;
        await output.result(fund.ticker, before, 'skipped', 'data filter');
        return;
      }

      let previousMeta: Record<string, any> | null = null;
      if (previous) {
        try {
          previousMeta = JSON.parse(await readFile(path.join(directory, 'meta.json'), 'utf8'));
        } catch {
          previousMeta = null;
        }
      }

      // NAV history: the per-fund file reaches inception and is preferred; the bulk slice is the fallback (it reached SSO's
      // June 2006 inception on 2026-10-26, older notes said it starts in 2011), used for a published fund only when it reaches
      // back as far as the published history.
      let navRows: NavRow[] = [];
      let navProblem: string | null = null;
      try {
        const text = await fetchText(navHistoryUrl(fund.ticker), browserHeaders(), config, `${fund.ticker} NAV history`, '');
        navRows = parseNavHistoryFile(text, fund.ticker);
      } catch (error) {
        outputNote(`${fund.ticker}: per-fund NAV history failed (${errorMessage(error)}); using the bulk file`);
      }
      if (!navRows.length) {
        const bulk = await loadNavHistoryAll();
        navRows = bulk.get(fund.ticker) || [];
        if (previousMeta && Number(previous?.history || 0) > 0) {
          const firstPage = await firstPublishedRows(directory, previousMeta.history);
          navProblem = navFallbackProblem(navRows, firstPage.length ? cleanText(firstPage[0].Date) || null : null);
        }
      }
      navRows.sort((a, b) => compareDisplayDates(a.date, b.date));
      navRows = applyHistoryRange(navRows, config.historyRange);
      // a window refreshes its own days and keeps the published older rows, only when it joins them on its first day (Q29)
      if (historyRangeDays(config.historyRange) && navRows.length && previousMeta && Number(previous?.history || 0) > 0) {
        const published = await publishedSheetRows(directory, previousMeta.history);
        const joined = published ? withOlderNavRows(navRows, published) : null;
        if (joined) navRows = joined;
        else navProblem = navProblem || `HISTORY_RANGE=${config.historyRange} window does not join the published NAV history on ${navRows[0].date}`;
      }

      // Distribution history (official endpoint): current + previous year when rows are already published.
      let distributions: DistributionRow[] = [];
      let distributionsFailed = false;
      let distributionsRefreshedAt: string | null = null;
      const publishedBlock: Record<string, any> | null = previousMeta?.distributions ?? null;
      const fetched = await fetchDistributions(fund.ticker, config, publishedBlock);
      distributions = fetched.rows;
      distributionsFailed = fetched.failed;
      distributionsRefreshedAt = fetched.refreshedAt;

      // DIVIDEND_YIELD filters the same official-or-indicated value the feed
      // writes. An unpublished 12-Month Yield can still have a real indicated
      // yield, but that value is only known after fetching official payouts.
      if (config.dividendYieldRange) {
        const nav = numberOrNull(page.navText) ?? navRows[navRows.length - 1]?.nav ?? null;
        const latestDividend = distributions[distributions.length - 1]?.dividend ?? null;
        const effective = resolveDividendYield(page.twelveMonthYield, latestDividend, normalizeDistributionFrequency(page.distributionFrequency), nav).effective;
        if (!matchesRange(effective, config.dividendYieldRange)) {
          stats.filtered++;
          await output.result(fund.ticker, before, 'skipped', 'data filter');
          return;
        }
      }

      // The per-fund download is what the fund page itself offers and the only
      // official file that keeps the SEDOL identifiers for equity positions;
      // the all-funds file is the fallback when it is unavailable.
      let holdings = holdingsFile.funds.get(fund.ticker);
      let holdingsAsOf = holdingsFile.asOf;
      let holdingsSourceLabel = `official ProShares daily holdings file (psdlyhld.csv, as of ${holdingsFile.asOf || '—'})`;
      try {
        const text = await fetchText(
          holdingsUrl(fund.ticker),
          browserHeaders(),
          config,
          `${fund.ticker} holdings file`,
          `${fund.ticker}-psdlyhld.csv`,
        );
        const perFund = parseHoldingsFile(text);
        const bucket = perFund.funds.get(fund.ticker);
        if (bucket && bucket.rows.length) {
          holdings = bucket;
          holdingsAsOf = perFund.asOf || holdingsAsOf;
          holdingsSourceLabel = `official ProShares daily holdings download (ByFund/${fund.ticker}-psdlyhld.csv, as of ${perFund.asOf || '—'})`;
        }
      } catch (error) {
        outputNote(`${fund.ticker}: per-fund holdings download failed — ${errorMessage(error)} · using the all-funds file`);
      }
      // Fund-level consistency: when a required source failed for an already published fund, keep its previous
      // complete state instead of publishing fresh columns next to stale ones.
      if (previous) {
        if (!performance.size) throw new Error('performance file unavailable - kept the published fund');
        if (!navRows.length && Number(previous.history || 0) > 0) throw new Error('NAV history unavailable - kept the published fund');
        if (navProblem) throw new Error(`${navProblem} - kept the published fund`);
        if (distributionsFailed) throw new Error('distribution history unavailable - kept the published fund');
        if (!(holdings && holdings.rows.length) && Number(previous.holdings || 0) > 0) throw new Error('holdings unavailable - kept the published fund');
      }
      // A new fund that no source answered (a block page answered with HTTP 200 and every file without the fund) is never
      // published as an empty meta.json: it fails and keeps a catalog-only index row.
      const pageAnswered = Boolean(page.cusip || page.nav !== null || page.marketPrice !== null || page.expenseRatio !== null || page.netAssetsValue !== null);
      if (!previousMeta && !pageAnswered && !performanceNavMonth && !navRows.length && !(holdings && holdings.rows.length) && !distributions.length) {
        throw new Error('no source answered; no data published for this fund yet');
      }
      const splitRows = splits.get(fund.ticker) || [];
      const artifacts = buildFeed({
        fund,
        page,
        performanceNavMonth,
        performanceMarketMonth: performance.get(`${fund.ticker}|MARKET|MONTH`),
        performanceNavQuarter: performance.get(`${fund.ticker}|NAV|QUARTER`),
        performanceMarketQuarter: performance.get(`${fund.ticker}|MARKET|QUARTER`),
        navRows,
        holdingsRows: holdings ? holdings.rows : [],
        holdingsAsOf,
        holdingsSourceLabel,
        distributions,
        distributionsRefreshedAt,
        exchange: exchanges.get(fund.ticker) || '',
        exchangeSource: exchanges.get(fund.ticker) ? exchangeSource : '—',
        usListings,
        splits: splitRows,
        config,
        catalogReadAt,
      });
      // A freshly downloaded holdings sheet (per-fund or all-funds file) that looks broken never replaces the published one:
      // the fund keeps its previous complete state and is counted as failed.
      // No relax lets an all-non-numeric weight sheet replace a published sheet with numeric weights (Q24).
      const publishedRows = holdings && previousMeta ? await firstPublishedRows(directory, previousMeta.holdings) : [];
      const publishedWeights = publishedRows.length ? holdingsWeightCount(Object.keys(publishedRows[0]), publishedRows) : null;
      const holdingsProblem = holdings ? holdingsGuard(artifacts.holdingsHeaders, artifacts.holdingsRows, numberOrNull(previous?.holdings), holdingsGuardRelax(fund.ticker, fund.dailyObjective), publishedWeights) : null;
      if (holdingsProblem) throw new Error(`holdings guard: ${holdingsProblem}; ${previous ? 'kept the published fund' : 'no data published for this fund yet'}`);
      // A renamed page id or column empties a whole value set while every source still answers: never publish that over good data.
      if (previous) {
        const lost = lostValueSets(previous, artifacts.entry);
        // the published sheet counts as weighted only when at least half of its rows carry a weight (holdingsWeightCount of the
        // shared guard; review B6: IQMM's money market sheet has one stray weight in 13 rows and failed every run from 2026-10-28)
        const weighted = await firstPublishedRows(directory, previousMeta?.holdings);
        if (
          artifacts.holdingsRows.length && !hasNumericWeight(artifacts.holdingsRows) &&
          weighted.length > 0 && holdingsWeightCount(Object.keys(weighted[0]), weighted) > 0
        ) lost.push('holdings weights');
        if (lost.length) throw new Error(`${lost.join(', ')} turned all-null (renamed page id or column?) - kept the published fund`);
      }

      await mkdir(directory, { recursive: true });
      const holdingsWrite = await writeSheetPages(directory, 'holdings', fund.ticker, artifacts.holdingsHeaders, artifacts.holdingsRows, config.holdingsPageSize, false);
      const historyWrite = await writeSheetPages(directory, 'history', fund.ticker, artifacts.historyHeaders, artifacts.historyRows, config.historyPageSize, false);
      const meta = {
        ...artifacts.meta,
        holdings: { ...(artifacts.meta.holdings as Record<string, unknown>), ...holdingsWrite.manifest },
        history: { ...(artifacts.meta.history as Record<string, unknown>), ...historyWrite.manifest },
      };
      const metaResult = await writeJsonIfChanged(path.join(directory, 'meta.json'), await dividendHeldMeta(path.join(directory, 'meta.json'), meta));
      holdingsWrite.removed = await pruneSheetPages(path.join(directory, 'holdings'), holdingsWrite.manifest.pages.length);
      historyWrite.removed = await pruneSheetPages(path.join(directory, 'history'), historyWrite.manifest.pages.length);
      artifacts.changed = metaResult === 'written' || holdingsWrite.written > 0 || historyWrite.written > 0 || holdingsWrite.removed > 0 || historyWrite.removed > 0;
      if (artifacts.changed) stats.updated++;
      else stats.unchanged++;
      previousFunds[fund.ticker] = artifacts.entry;
      freshTickers.push(fund.ticker);
      await output.result(fund.ticker, before);
    } catch (error) {
      stats.failed++;
      fundFailures++;
      await output.result(fund.ticker, before, 'failed', errorMessage(error));
      // A new fund whose source failed or whose holdings the guard rejected is still listed, catalog fields only.
      if (!previousFunds[fund.ticker]) previousFunds[fund.ticker] = previous ?? catalogOnlyRow(fund);
    }
  }, stopAt);
  if (completed.length < candidates.length) {
    const doneTickers = new Set(completed);
    const line = `soft deadline reached: ${deadlineSummary(completed.length, candidates.length, candidates.filter(fund => !doneTickers.has(fund.ticker)), previousFunds)}; the next run starts with them`;
    console.warn(`[ deadline  ] ${line}`);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`, 'utf8');
  }

  // --- index.json -----------------------------------------------------------
  const indexFile = path.join(API_ROOT, 'index.json');
  // A catalog-only row the live catalog no longer lists (an old mistyped TICKERS entry) is dropped; rows with data stay.
  // the 52-week range of every row from its published history pages (shared range-52w block); the swing and dividend
  // dividend and benchmark metrics from the Yahoo daily chart of the funds this run updated, the others keep their published ones
  // (shared swing, dividends and benchmark blocks, one request: the dividend and the benchmark metrics, the price ranges of ranges.json and the candles of candles.json read the
  // swing chart); the SPY and QQQ charts are read once per run before any fund chart.
  // ProShares has no Yahoo helper: the chart goes through fetchText (pacing, retries, timeout) with the browser User-Agent.
  // Past the soft deadline no chart is read, so the run stays inside the 30-minute job timeout
  const chartFetch = (url: string, ticker: string) => fetchText(url, { 'User-Agent': USER_AGENT, Accept: 'application/json' }, config, `${ticker} Yahoo swing chart`);
  const deadlineHit = Date.now() >= stopAt;
  const benchmarks = deadlineHit ? {} : await benchmarkLoad(chartFetch, (ticker, error) => outputNote(`[ bench     ] ${ticker}: ${errorMessage(error)}; published ${ticker} benchmark metrics kept`));
  const candleRows = candlesTap(chartFetch);
  const rangeRows = priceRangesTap(candleRows.fetchChart);
  const dividendCharts = dividendsTap(rangeRows.fetchChart);
  const benchRows = benchmarkTap(dividendCharts.fetchChart, benchmarks);
  const funds = await withBenchmark(API_ROOT, await withDividends(API_ROOT, await withSwing(API_ROOT, await withRange52w(API_ROOT, markClosedFunds(withoutStalePlaceholders(Object.values(previousFunds), live).sort((a, b) => String(a.ticker).localeCompare(String(b.ticker))), CLOSED_FUNDS)), {
    fetchChart: benchRows.fetchChart,
    tickers: deadlineHit ? [] : freshTickers, previous: previousRows, concurrency: config.concurrency,
    onError: (ticker, error) => outputNote(`[ swing     ] ${ticker}: ${errorMessage(error)}; published swing metrics kept`),
  }), {
    charts: dividendCharts.seen, previous: previousRows,
    onError: (ticker, error) => outputNote(`[ dividend  ] ${ticker}: ${errorMessage(error)}; published dividend metrics kept`),
  }), {
    rows: deadlineHit ? {} : benchRows.seen, previous: previousRows,
    onError: (ticker, error) => outputNote(`[ bench     ] ${ticker}: ${errorMessage(error)}; published benchmark metrics kept`),
  });
  const counts = {
    funds: funds.length,
    holdings: funds.reduce((sum, fund) => sum + Number(fund.holdings || 0), 0),
    history: funds.reduce((sum, fund) => sum + Number(fund.history || 0), 0),
  };
  const index = {
    // generatedAt and catalogReadAt are stamps: writeJsonIfChanged ignores them, so an unchanged feed leaves the file untouched.
    generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    source: {
      provider: 'ProShares Trust / ProShare Advisors LLC (US ETFs and geared ETFs)',
      market: 'us',
      site: PROSHARES_SITE,
      catalog: STRATEGIC_FINDER_URL,
      catalogGeared: GEARED_FINDER_URL,
      catalogNote: 'Server-rendered ProShares finder tables: asset class, marketing category, geared strategy, index/benchmark and net assets.',
      fundPages: `${PROSHARES_SITE}/our-etfs/strategic/<ticker> and ${PROSHARES_SITE}/our-etfs/leveraged-and-inverse/<ticker>`,
      holdings: HOLDINGS_ALL_URL,
      holdingsPerFund: `${PROSHARES_DATA_HOST}/ByFund/<TICKER>-psdlyhld.csv`,
      history: `${PROSHARES_DATA_HOST}/ByFund/<TICKER>-historical_nav.csv`,
      historyAll: NAV_HISTORY_ALL_URL,
      performance: PERFORMANCE_URL,
      splits: SPLITS_URL,
      distributions: `${PROSHARES_SITE}/api/distributionsummary?fund=<TICKER>&year=<YYYY>`,
      exchange: exchangeSource,
      catalogReadAt,
    },
    counts,
    funds,
  };
  await writeJsonIfChanged(indexFile, index);
  await writePriceRanges(API_ROOT, funds, { rows: deadlineHit ? {} : rangeRows.seen, onError: (ticker, error) => outputNote(`[ ranges    ] ${ticker}: ${errorMessage(error)}; published price ranges kept`) });
  await writeCandles(API_ROOT, funds, { rows: deadlineHit ? {} : candleRows.seen, onError: (ticker, error) => outputNote(`[ candles   ] ${ticker}: ${errorMessage(error)}; published candles kept`) });
  await reportStaleNav(funds); // stale-nav block: a brand whose newest NAV date stands still is a warning in the run
  // Q28: a fund is announced on its first successful publish (a catalog-only row is not published), new catalog-only rows as pending
  const newFunds = newFundsLines(newFundsReport(previousRows, funds));
  for (const line of newFunds) console.log(line);
  if (newFunds.length && process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `### NEW FUNDS\n\n${newFunds.join('\n')}\n`, 'utf8');

  // --- cursor & raw samples -------------------------------------------------
  const stateFile = path.join(API_ROOT, 'update-state.json');
  if (useCursor) {
    const lastDone = candidates.filter(fund => completed.includes(fund.ticker)).pop();
    if (config.maxFetches > 0 && lastDone) {
      await writeJsonIfChanged(stateFile, { scope, cursor: lastDone.ticker, savedAt: new Date().toISOString() });
    } else if (config.maxFetches === 0 && existsSync(stateFile)) {
      await rm(stateFile);
    }
  }
  await writeRawSamples(config);

  if (stats.failed > 0) console.warn(`[ failed    ] ${stats.failed} step(s) failed; previously published files were kept for those funds`);
  console.log(output.summary(runStartedAt));
  console.log(outputCounts(counts.funds, counts.holdings, counts.history));
  if (candidates.length > 0 && fundFailures === completed.length) process.exitCode = 1;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes('-h') || args.includes('--help')) {
    console.log(USAGE.trim());
    process.exit(0);
  }
  main().catch(error => {
    console.error(errorMessage(error));
    process.exit(1);
  });
}

// <holdings-guard> shared block of .claude/tools/etfs/etf-std/holdings-guard.block.ts, applied by apply-holdings-guard.ts: never edit it in one repo
/**
 * Sanity check of a fund's new holdings before they replace the published ones. Returns why they must be rejected
 * (the caller then keeps the fund's previous state and reports it as failed), or null when they may be written.
 * An empty sheet passes only when nothing was published before. Otherwise a Name and a weight column (Weight,
 * Weight (%) or Market Weight) are required, >= 80% of the rows carry a numeric weight, the weights add up to
 * 50..150 and the sheet keeps >= 50% of the previously published rows. `relax` switches off the checks a fund
 * legitimately fails: 'numeric' and 'sum' (geared, inverse, futures, look-through, top-N lists) and 'count'. No relax lets
 * a sheet without a single numeric weight replace a published sheet that had numeric weights (`previousWeights`: how many
 * rows of the published sheet carry a numeric weight, see holdingsWeightCount, which counts them only when they are at least
 * half of its rows; open-items etfs Q24, review B6).
 * Rows are arrays in header order or objects keyed by the header text. A fund in the brand's CLOSED_FUNDS never reaches the guard.
 */
export function holdingsGuard(headers: ReadonlyArray<string>, rows: ReadonlyArray<unknown>, previousRows: number | null | undefined, relax: ReadonlyArray<string> = [], previousWeights: number | null = null): string | null {
  const previous = Number(previousRows) > 0 ? Number(previousRows) : 0;
  if (!rows.length) return previous ? `no holdings rows (${previous} published)` : null;
  const names = headers.map((header) => String(header).trim().toLowerCase());
  const nameAt = names.indexOf('name');
  let weightAt = names.indexOf('weight');
  if (weightAt < 0) weightAt = names.indexOf('weight (%)');
  if (weightAt < 0) weightAt = names.indexOf('market weight');
  if (nameAt < 0 || weightAt < 0) return `no ${nameAt < 0 ? 'Name' : 'weight'} column (headers: ${headers.join(', ') || 'none'})`;
  const weights = holdingsGuardWeights(headers, rows, weightAt);
  const numeric = weights.count;
  const sum = weights.sum;
  if (numeric === 0 && Number(previousWeights) > 0) return `no row has a numeric weight, the published sheet had ${Number(previousWeights)}`;
  if (relax.indexOf('numeric') < 0 && numeric < rows.length * 0.8) return `only ${numeric} of ${rows.length} rows have a numeric weight`;
  if (relax.indexOf('sum') < 0 && (sum < 50 || sum > 150)) return `weights add up to ${sum.toFixed(2)}, outside 50..150`;
  if (relax.indexOf('count') < 0 && previous && rows.length < previous * 0.5) return `${rows.length} rows, less than half of the ${previous} published`;
  return null;
}

/**
 * How many rows carry a numeric weight (Weight, Weight (%) or Market Weight column): pass it for the published sheet as
 * holdingsGuard's previousWeights. 0 without such a column and when fewer than half of the rows carry one: a stray weight in a
 * sheet that has none by design (ProShares IQMM, a money market fund: 1 of 13 rows, failed every run from 2026-10-28; review
 * B6) is no weighted sheet the next one must match.
 */
export function holdingsWeightCount(headers: ReadonlyArray<string>, rows: ReadonlyArray<unknown>): number {
  const names = headers.map((header) => String(header).trim().toLowerCase());
  let weightAt = names.indexOf('weight');
  if (weightAt < 0) weightAt = names.indexOf('weight (%)');
  if (weightAt < 0) weightAt = names.indexOf('market weight');
  const count = weightAt < 0 ? 0 : holdingsGuardWeights(headers, rows, weightAt).count;
  return count * 2 >= rows.length ? count : 0;
}

/** Count and sum of the numeric weights in column weightAt; rows are arrays in header order or objects keyed by the header text. */
function holdingsGuardWeights(headers: ReadonlyArray<string>, rows: ReadonlyArray<unknown>, weightAt: number): { count: number; sum: number } {
  let count = 0;
  let sum = 0;
  for (let i = 0; i < rows.length; i++) {
    const row: any = rows[i];
    const weight = holdingsGuardNumber(Array.isArray(row) ? row[weightAt] : row && typeof row === 'object' ? row[headers[weightAt]] : undefined);
    if (weight !== null) {
      count++;
      sum += weight;
    }
  }
  return { count, sum };
}

/** A weight cell as a number: %, $, commas and spaces are ignored, (x) is negative; null when it is no plain number (a zero-width character inside counts as broken). */
function holdingsGuardNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = String(value === null || value === undefined ? '' : value).replace(/[ \t ,%$]/g, '').replace(/−/g, '-');
  const negative = /^\(.*\)$/.test(text);
  if (negative) text = text.slice(1, -1);
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text)) return null;
  return negative ? -Number(text) : Number(text);
}

/** A fund its issuer closed (liquidated, delisted or merged away), confirmed from an official source: an SEC filing or the issuer's notice. */
export type ClosedFund = { ticker: string; closed: string; source: string };

/**
 * The brand's CLOSED_FUNDS entry for a ticker, or null. A closed fund is never fetched, never guarded and never reported failed: it keeps
 * its last published data and its index row carries `status: 'closed'`, `closedDate` and `closedSource`. A malformed entry throws, so a
 * typo (no ISO date, no https source) never ships.
 */
export function closedFund(list: ReadonlyArray<ClosedFund>, ticker: unknown): ClosedFund | null {
  const wanted = String(ticker === null || ticker === undefined ? '' : ticker).trim().toUpperCase();
  let found: ClosedFund | null = null;
  for (let i = 0; i < list.length; i++) {
    const fund = list[i];
    if (!/^[A-Z0-9][A-Z0-9.-]{0,9}$/.test(fund.ticker) || !/^\d{4}-\d{2}-\d{2}$/.test(fund.closed) || !/^https:\/\/\S+$/.test(fund.source)) throw new Error(`CLOSED_FUNDS: ${fund.ticker} needs an upper-case ticker, an ISO closing date and an https source`);
    if (fund.ticker === wanted) found = fund;
  }
  return found;
}

/** The index rows with every closed fund marked (`status: 'closed'`, `closedDate`, `closedSource`); other rows are returned as they are. */
export function markClosedFunds<T extends object>(rows: ReadonlyArray<T>, list: ReadonlyArray<ClosedFund>): T[] {
  return rows.map((row) => {
    const fund = closedFund(list, (row as { ticker?: unknown }).ticker);
    return fund ? ({ ...row, status: 'closed', closedDate: fund.closed, closedSource: fund.source } as T) : row;
  });
}

/** A run's queue without the closed funds, which are named once in the log: they are neither fetched nor counted as failed. */
export function withoutClosedFunds<T>(queue: ReadonlyArray<T>, tickerOf: (item: T) => string, list: ReadonlyArray<ClosedFund>): T[] {
  const closed: string[] = [];
  const open: T[] = [];
  for (let i = 0; i < queue.length; i++) {
    if (closedFund(list, tickerOf(queue[i]))) closed.push(tickerOf(queue[i]));
    else open.push(queue[i]);
  }
  if (closed.length) console.log(`[ closed    ] ${closed.join(', ')}: closed by the issuer, published data kept`);
  return open;
}
// </holdings-guard>

// <calendar-dates> shared block of .claude/tools/etfs/etf-std/calendar-dates.block.ts, applied by apply-block.ts: never edit it in one repo
/**
 * A calendar date as ISO `YYYY-MM-DD`, or null. Pure text work, never `Date.parse` or local getters, so a run in Tokyo
 * publishes the same day as CI (open-items etfs ETF-H4). Accepts ISO (`2026-10-24`, with a time the date part is kept as
 * written), `2026/10/24`, U.S. `10/24/2026` and `10-24-26` (two-digit years up to 69 are 20xx), month names in either order
 * (`Oct 24, 2026`, `October 24 2026`, `Sept. 30, 2026`, `24 Oct 2026`, `24-Oct-26`), an optional weekday or `as of` in front.
 * A day that does not exist (`02/30/2026`) is null.
 */
export function calendarIso(value: unknown): string | null {
  const text = String(value === null || value === undefined ? '' : value).replace(/[\s ]+/g, ' ').trim()
    .replace(/^as of:? /i, '').replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,? /i, '');
  const year = (raw: string): number => (raw.length === 2 ? (Number(raw) <= 69 ? 2000 : 1900) + Number(raw) : Number(raw));
  const month = (raw: string): number => {
    const word = raw.toLowerCase();
    const names = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    for (let i = 0; i < names.length; i++) if (word.length >= 3 && names[i].indexOf(word) === 0) return i + 1;
    return 0;
  };
  let y = 0, m = 0, d = 0, match: RegExpExecArray | null;
  if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(text)) || (match = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(text))) {
    y = Number(match[1]); m = Number(match[2]); d = Number(match[3]);
  } else if ((match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(text))) {
    y = year(match[3]); m = Number(match[1]); d = Number(match[2]);
  } else if ((match = /^([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/.exec(text))) {
    y = Number(match[3]); m = month(match[1]); d = Number(match[2]);
  } else if ((match = /^(\d{1,2})(?:st|nd|rd|th)?[ -]([A-Za-z]{3,9})\.?,?[ -](\d{4}|\d{2})$/.exec(text))) {
    y = year(match[3]); m = month(match[2]); d = Number(match[1]);
  } else {
    return null;
  }
  const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (y < 1900 || y > 2999 || m < 1 || m > 12 || d < 1 || d > days[m - 1]) return null;
  return `${y}-${m < 10 ? '0' : ''}${m}-${d < 10 ? '0' : ''}${d}`;
}

/**
 * Is the fund at least `years` old on `asOf`? Calendar anniversary, inclusive: a fund started 2025-10-24 is one year old on
 * 2026-10-24 (a 29 February start on 1 March). Unknown or unreadable dates answer true, so a value is never dropped for want
 * of a date. The shared "younger than one year" rule: since-inception returns are annualized only from one year on.
 */
export function fundAgeAtLeast(inception: unknown, asOf: unknown, years: number): boolean {
  const start = calendarIso(inception), end = calendarIso(asOf);
  if (!start || !end) return true;
  return end >= `${Number(start.slice(0, 4)) + years}${start.slice(4)}`;
}

/**
 * The returns with every horizon the fund is too young for set to null: `horizons` maps a key of `returns` to the years it
 * needs (`{ yr1: 1, cagr3y: 3, siAnn: 1 }`). Keys that are absent or already null stay as they are; the object is copied.
 */
export function withoutYoungReturns<T extends object>(returns: T, inception: unknown, asOf: unknown, horizons: Record<string, number>): T {
  const out: Record<string, unknown> = { ...(returns as Record<string, unknown>) };
  const keys = Object.keys(horizons);
  for (let i = 0; i < keys.length; i++) {
    if (out[keys[i]] !== undefined && out[keys[i]] !== null && !fundAgeAtLeast(inception, asOf, horizons[keys[i]])) out[keys[i]] = null;
  }
  return out as T;
}
// </calendar-dates>

// <fund-selection> shared block of .claude/tools/etfs/etf-std/fund-selection.block.ts, applied by apply-block.ts: never edit it in one repo
/** An index row as far as these helpers read it: the ticker and whether it has published data (`dataFile`, null for a catalog-only row). */
export type FundSelectionRow = { ticker?: unknown; dataFile?: unknown };

function fundSelectionTicker(row: FundSelectionRow): string {
  return String(row.ticker === null || row.ticker === undefined ? '' : row.ticker).trim().toUpperCase();
}

/**
 * The tickers a TICKERS entry may name: the live catalog plus every fund with published data (closed funds included). When
 * the live catalog could not be read (`live` null) every previous index row counts, since nothing tells a real catalog-only
 * row from a stale one. A catalog-only row from an earlier mistyped TICKERS run is therefore not "known" (open-items etfs Q27).
 */
export function knownTickers(live: ReadonlyArray<string> | null, previous: ReadonlyArray<FundSelectionRow>): string[] {
  const out: string[] = [];
  const add = (ticker: string): void => { if (ticker && out.indexOf(ticker) < 0) out.push(ticker); };
  if (live) for (let i = 0; i < live.length; i++) add(String(live[i]).trim().toUpperCase());
  for (let i = 0; i < previous.length; i++) if (!live || previous[i].dataFile) add(fundSelectionTicker(previous[i]));
  return out;
}

/** Throws before any fund request when TICKERS names a fund outside `known` (see knownTickers): a clear error, nothing fetched or written. */
export function assertKnownTickers(selected: ReadonlyArray<string> | null, known: ReadonlyArray<string>, where: string): void {
  const unknown = (selected || []).map((ticker) => String(ticker).trim().toUpperCase()).filter((ticker) => ticker && known.indexOf(ticker) < 0);
  if (unknown.length) throw new Error(`TICKERS: ${unknown.join(', ')} not in ${where}; nothing was fetched or written`);
}

/**
 * The index rows without stale catalog-only rows: a row with no published data whose ticker the live catalog no longer lists
 * (an earlier mistyped TICKERS entry, a fund withdrawn before launch). Rows with data always stay; nothing is dropped when the
 * live catalog could not be read (`live` null).
 */
export function withoutStalePlaceholders<T extends FundSelectionRow>(rows: ReadonlyArray<T>, live: ReadonlyArray<string> | null): T[] {
  if (!live) return rows.slice();
  const listed = live.map((ticker) => String(ticker).trim().toUpperCase());
  return rows.filter((row) => Boolean(row.dataFile) || listed.indexOf(fundSelectionTicker(row)) >= 0);
}

/**
 * New funds of a run (open-items etfs Q28): `published` - first published in this run (the previous index had no row for it,
 * or only a catalog-only one), so a fund whose first read failed is announced when it finally succeeds; `pending` - new in the
 * catalog this run but not published yet. Nothing is reported on a first run (empty previous index).
 */
export function newFundsReport(previous: ReadonlyArray<FundSelectionRow>, next: ReadonlyArray<FundSelectionRow>): { published: string[]; pending: string[] } {
  const report = { published: [] as string[], pending: [] as string[] };
  if (!previous.length) return report;
  const before = new Map<string, boolean>();
  for (let i = 0; i < previous.length; i++) before.set(fundSelectionTicker(previous[i]), Boolean(previous[i].dataFile));
  for (let i = 0; i < next.length; i++) {
    const ticker = fundSelectionTicker(next[i]);
    if (!ticker || before.get(ticker)) continue;
    if (next[i].dataFile) report.published.push(ticker);
    else if (!before.has(ticker)) report.pending.push(ticker);
  }
  report.published.sort();
  report.pending.sort();
  return report;
}

/** The log and step-summary lines of a newFundsReport: `NEW FUNDS: A, B` and `NEW FUNDS (not published yet): C`; none when empty. */
export function newFundsLines(report: { published: ReadonlyArray<string>; pending: ReadonlyArray<string> }): string[] {
  const lines: string[] = [];
  if (report.published.length) lines.push(`NEW FUNDS: ${report.published.join(', ')}`);
  if (report.pending.length) lines.push(`NEW FUNDS (not published yet): ${report.pending.join(', ')}`);
  return lines;
}
// </fund-selection>

// <range-52w> shared block of .claude/tools/etfs/etf-std/range-52w.block.ts, applied by apply-block.ts: never edit it in one repo
export type Range52w = {
  week52Low: number | null; week52High: number | null; range52w: number | null; range52wClose: number | null; range52wAsOf: string | null;
  range52wSince: string | null; range52wBasis: string | null;
};

/**
 * The price columns of a history sheet, tried in this order: the market close first, NAV only when no market price is
 * published. A function, not a const: the block sits at the end of update-data.ts, after the top-level `await main()`.
 */
export function range52wColumns(): string[] {
  return ['Close', 'Market Price', 'NAV', 'NAV per Share'];
}

/** The split-adjusted 1Y range of one fund in ranges.json (price-ranges block) */
export type Range52wAdjusted = { asOf: string; close: number; low: number; high: number };

/** The 1Y window of `ticker` in a parsed ranges.json; null without the file, the entry or a full year of bars */
export function range52wAdjusted(doc: unknown, ticker: unknown): Range52wAdjusted | null {
  const file = doc && typeof doc === 'object' ? (doc as { windows?: unknown; ranges?: unknown }) : {};
  const at = Array.isArray(file.windows) ? file.windows.indexOf('1Y') : -1;
  const ranges = file.ranges && typeof file.ranges === 'object' ? (file.ranges as Record<string, unknown>) : {};
  const entry = typeof ticker === 'string' && Object.prototype.hasOwnProperty.call(ranges, ticker) ? (ranges[ticker] as Record<string, unknown> | null) : null;
  if (at < 0 || !entry || !Array.isArray(entry.low) || !Array.isArray(entry.high)) return null;
  const asOf = calendarIso(entry.asOf), close = entry.close, low: unknown = entry.low[at], high: unknown = entry.high[at];
  if (!asOf || typeof close !== 'number' || typeof low !== 'number' || typeof high !== 'number' || !(close > 0 && low > 0 && high >= low)) return null;
  return { asOf, close, low, high };
}

/** The seven `metrics` keys of the 52-week range, all null: a catalog-only row and a fund without history carry this. */
export function range52wEmpty(): Range52w {
  return { week52Low: null, week52High: null, range52w: null, range52wClose: null, range52wAsOf: null, range52wSince: null, range52wBasis: null };
}

/**
 * The 52-week range from the closes of a fund's published history sheet (owner, 2026-10-29: closes, not intraday highs and
 * lows; no extra requests). `headers` are the sheet headers, `rows` objects keyed by header or arrays in header order.
 * - Price column: the first of range52wColumns() with at least two numeric values (`$1,234.50` reads as 1234.5); the date
 *   column is `Date`, else `As Of`, else the first header. Dates go through calendarIso, so every published format works
 * - Window: the last dated close and every close up to 52 weeks (364 days) before it. `week52Low` and `week52High` are the
 *   lowest and highest close of the window, `range52w` the position of the last close between them in percent
 *   (0 = at the low, 100 = at the high, 2 decimals). The last close is part of the window, so it never falls outside;
 *   `range52wClose` and `range52wAsOf` are that close and its date (it can differ from the row's closePrice source)
 * - A fund with less than 52 weeks of history gets the range since its first published close, and `range52wSince` names
 *   that date (owner: "alternative" - the range since launch with a note); a full window has `range52wSince: null`
 * - `range52wBasis` names the column used. Fewer than two closes give range52wEmpty(); a flat window (high = low) keeps
 *   low and high but `range52w: null`, never a made-up 0 or 50
 * - Splits (review B-7, IWF 4 for 1 in October 2025): a provider history keeps the prices before a split as they were, so
 *   the window mixes two scales. `adjusted` is the split-adjusted 1Y range of ranges.json (range52wAdjusted); it is asked
 *   only when two neighbour closes of the window differ 1.4 times or more. The same low and high there (within 1.2 times):
 *   a real price move, the history stays. Else its close is on the scale of the last close and at most 14 days away: the
 *   whole range, close and date come from it (basis `Close`). Else (no entry, a fund under a year old, or on the split day
 *   an entry from before the split): a jump of more than 3 times leaves the days on the scale of the last close
 *   (onOneScale, review B-21) and `range52wSince` names the first of them; a jump of 1.8 times or more that is still there
 *   (a split of 2 for 1 and up) makes low, high and position null, never a mix, and the close and its date stay; a
 *   smaller one is left as a real move (young leveraged funds)
 */
export function range52wMetrics(headers: string[], rows: unknown[], adjusted?: Range52wAdjusted | null): Range52w {
  const list = Array.isArray(headers) ? headers.map((h) => String(h)) : [];
  const dateHeader = list.indexOf('Date') >= 0 ? 'Date' : list.indexOf('As Of') >= 0 ? 'As Of' : list[0];
  const cell = (row: unknown, header: string): unknown => {
    if (Array.isArray(row)) return row[list.indexOf(header)];
    return row && typeof row === 'object' ? (row as Record<string, unknown>)[header] : undefined;
  };
  const price = (value: unknown): number | null => {
    if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
    const text = String(value === null || value === undefined ? '' : value).replace(/[$,\s]/g, '');
    if (!/^\d+(\.\d+)?$/.test(text)) return null;
    const number = Number(text);
    return number > 0 ? number : null;
  };
  const all = Array.isArray(rows) ? rows : [], columns = range52wColumns();
  for (let c = 0; c < columns.length; c++) {
    const column = columns[c];
    if (list.indexOf(column) < 0 || !dateHeader) continue;
    const points: Array<{ date: string; close: number }> = [];
    for (let i = 0; i < all.length; i++) {
      const date = calendarIso(cell(all[i], dateHeader)), close = price(cell(all[i], column));
      if (date && close !== null) points.push({ date, close });
    }
    if (points.length < 2) continue;
    points.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const last = points[points.length - 1];
    const end = Date.UTC(Number(last.date.slice(0, 4)), Number(last.date.slice(5, 7)) - 1, Number(last.date.slice(8, 10)));
    const start = new Date(end - 364 * 86400000).toISOString().slice(0, 10);
    let window = points.filter((p) => p.date >= start);
    if (window.length < 2) continue;
    let low = 0, high = 0, jump = 1, since = points[0].date > start ? points[0].date : null;
    const round = (value: number, digits: number): number => Number(value.toFixed(digits));
    const apart = (a: number, b: number): number => Math.max(a, b) / Math.min(a, b);
    const measure = (): void => {
      low = high = window[0].close;
      jump = 1;
      for (let i = 1; i < window.length; i++) {
        low = Math.min(low, window[i].close); high = Math.max(high, window[i].close);
        jump = Math.max(jump, apart(window[i].close, window[i - 1].close));
      }
    };
    measure();
    if (jump >= 1.4 && !(adjusted && apart(low, adjusted.low) < 1.2 && apart(high, adjusted.high) < 1.2)) {
      const usable = adjusted && apart(last.close, adjusted.close) < 1.2 && Math.abs(Date.parse(`${adjusted.asOf}T00:00:00Z`) - end) <= 14 * 86400000 ? adjusted : null;
      const kept = !usable && jump > 3 ? onOneScale(points) : [];
      if (kept.length > 1) {
        window = kept.filter((p) => p.date >= start);
        since = kept[0].date > start ? kept[0].date : null;
        measure();
      }
      if (!usable && jump >= 1.8) return { ...range52wEmpty(), range52wClose: round(last.close, 4), range52wAsOf: last.date, range52wBasis: column };
      if (usable) return {
        week52Low: usable.low, week52High: usable.high,
        range52w: usable.high > usable.low ? round(((usable.close - usable.low) / (usable.high - usable.low)) * 100, 2) : null,
        range52wClose: usable.close, range52wAsOf: usable.asOf, range52wSince: null, range52wBasis: 'Close',
      };
    }
    return {
      week52Low: round(low, 4), week52High: round(high, 4),
      range52w: high > low ? round(((last.close - low) / (high - low)) * 100, 2) : null, range52wClose: round(last.close, 4), range52wAsOf: last.date,
      range52wSince: since,
      range52wBasis: column,
    };
  }
  return range52wEmpty();
}
/**
 * The index rows with the five 52-week keys in every `metrics`, computed from each fund's published history pages
 * (`funds/<T>/history/*.json` under `feedRoot`, the folder of index.json). Call it on the final rows right before
 * index.json is written: updated, unchanged and kept funds all get the range of the history they publish, a row without
 * `dataFile` or without history pages gets range52wEmpty(). A row without a `metrics` object is left as it is. The seven
 * keys go in front of `returnsBasis` and `performanceAsOf`, so those two stay the last keys of `metrics`. The published
 * ranges.json of `feedRoot` (written by the run before, writePriceRanges comes later) settles a split inside the window.
 */
export async function withRange52w<T>(feedRoot: URL | string, funds: T[]): Promise<T[]> {
  const fs = await import('node:fs/promises');
  const { pathToFileURL } = await import('node:url');
  const root = feedRoot instanceof URL ? new URL(feedRoot.href.replace(/\/?$/, '/')) : new URL(pathToFileURL(String(feedRoot).replace(/\/?$/, '/')).href); // global URL, also with older @types/node (Amplify)
  const adjusted: unknown = await fs.readFile(new URL('ranges.json', root), 'utf8').then((text) => JSON.parse(text)).catch(() => null);
  const out: T[] = [];
  for (const fund of Array.isArray(funds) ? funds : []) {
    const row = fund as unknown as Record<string, unknown>;
    if (!row || typeof row !== 'object' || !row.metrics || typeof row.metrics !== 'object') { out.push(fund); continue; }
    let range = range52wEmpty();
    const dataFile = typeof row.dataFile === 'string' ? row.dataFile : '';
    if (dataFile) {
      const dir = new URL(`${dataFile.replace(/^\.\//, '').replace(/[^/]*$/, '')}history/`, root);
      const names = (await fs.readdir(dir).catch(() => [] as string[])).filter((name) => /\.json$/.test(name)).sort();
      let headers: string[] = [];
      const rows: unknown[] = [];
      for (const name of names) {
        const page = await fs.readFile(new URL(name, dir), 'utf8').then((text) => JSON.parse(text)).catch(() => null);
        if (!page || !Array.isArray(page.rows)) continue;
        if (!headers.length && Array.isArray(page.headers)) headers = page.headers;
        for (const item of page.rows) rows.push(item);
      }
      range = range52wMetrics(headers, rows, range52wAdjusted(adjusted, row.ticker));
    }
    // the range keys go in front of returnsBasis and performanceAsOf, which stay the last two keys (metrics contract)
    const metrics: Record<string, unknown> = {}, old = row.metrics as Record<string, unknown>, tail = ['returnsBasis', 'performanceAsOf'];
    for (const key of Object.keys(old)) if (tail.indexOf(key) < 0 && !(key in range)) metrics[key] = old[key];
    Object.assign(metrics, range);
    for (const key of tail) if (key in old) metrics[key] = old[key];
    out.push({ ...row, metrics } as unknown as T);
  }
  return out;
}
// </range-52w>

// <swing> shared block of .claude/tools/etfs/etf-std/swing.block.ts, applied by apply-block.ts: never edit it in one repo
// The formulas are those of investments/Stocks/scripts/metrics/swing.ts (screener plan 1.5 and 1.6), rewritten without
// top-level consts: the block sits after the top-level `await main()` of update-data.ts, so a const would not exist yet
// while main() runs. etf-std/blocks.test.ts runs both on one price set and expects identical output.
export type SwingDay = { date: string; close: number };

export type SwingMetrics = {
  athPrice: number | null; // highest close of the series
  athDate: string | null; // date of that close (the earliest one on a tie)
  athBasis: string | null; // which history the ATH covers: `daily closes since <first date>`
  pctFromAth: number | null; // (price / athPrice - 1) × 100
  volatility1y: number | null; // sample stdev of the last 252 daily log returns × √252 × 100
  sigmaFromMean60d: number | null; // (price - mean of the last 60 closes) / sample stdev of those closes
  high60d: number | null; // highest of the last 60 closes
  low60d: number | null; // lowest of the last 60 closes
};

/** The nine swing keys of an index row's `metrics`: pctFrom52wHigh plus SwingMetrics */
export type SwingRow = { pctFrom52wHigh: number | null } & SwingMetrics;

/** Sessions in a trading year: volatility1y uses this many daily returns (one more close) */
export function swingYearSessions(): number {
  return 252;
}

/** Closes behind sigmaFromMean60d, high60d and low60d */
export function swingWindow(): number {
  return 60;
}

function swingRoundTo(value: number, digits: number): number | null {
  if (!Number.isFinite(value)) return null;
  const f = Math.pow(10, digits);
  return Math.round(value * f) / f;
}

function swingIsPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Sample standard deviation (n - 1); null below 2 values or when every value is equal */
export function sampleStdev(values: number[]): number | null {
  if (values.length < 2) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) sum += values[i];
  const mean = sum / values.length;
  let squares = 0;
  for (let i = 0; i < values.length; i += 1) squares += (values[i] - mean) * (values[i] - mean);
  const sd = Math.sqrt(squares / (values.length - 1));
  return sd > 0 && Number.isFinite(sd) ? sd : null;
}

/** (price / reference - 1) × 100, 2 decimals; null when a value is missing or not positive */
export function pctFrom(price: unknown, reference: unknown): number | null {
  return swingIsPositive(price) && swingIsPositive(reference) ? swingRoundTo((price / reference - 1) * 100, 2) : null;
}

/** pctFrom52wHigh = (price / week52High - 1) × 100 */
export function pctFrom52wHigh(price: unknown, week52High: unknown): number | null {
  return pctFrom(price, week52High);
}

/** Highest close and its first date; null for an empty series */
export function allTimeHigh(days: SwingDay[]): { price: number; date: string } | null {
  let best: SwingDay | null = null;
  for (let i = 0; i < days.length; i += 1) if (swingIsPositive(days[i].close) && (!best || days[i].close > best.close)) best = days[i];
  return best ? { price: best.close, date: best.date } : null;
}

/** Annualized volatility in percent from the last 252 daily log returns (253 closes); null with fewer closes */
export function volatility1y(closes: number[]): number | null {
  const sessions = swingYearSessions();
  if (closes.length < sessions + 1) return null;
  const tail = closes.slice(closes.length - sessions - 1);
  const returns: number[] = [];
  for (let i = 1; i < tail.length; i += 1) {
    if (!swingIsPositive(tail[i]) || !swingIsPositive(tail[i - 1])) return null;
    returns.push(Math.log(tail[i] / tail[i - 1]));
  }
  const sd = sampleStdev(returns);
  return sd === null ? null : swingRoundTo(sd * Math.sqrt(sessions) * 100, 2);
}

/** Distance of the price from the mean of the last 60 closes in sample standard deviations; null with fewer closes or no spread */
export function sigmaFromMean(price: unknown, closes: number[], window?: number): number | null {
  const size = window === undefined ? swingWindow() : window;
  if (!swingIsPositive(price) || closes.length < size) return null;
  const tail = closes.slice(closes.length - size);
  const sd = sampleStdev(tail);
  if (sd === null) return null;
  let sum = 0;
  for (let i = 0; i < tail.length; i += 1) sum += tail[i];
  return swingRoundTo((price - sum / tail.length) / sd, 2);
}

/** Every swing metric of one security. `price` is the last price (the last close when the quote has none) */
export function swingMetrics(days: SwingDay[], price: unknown): SwingMetrics {
  const closes = days.map((d) => d.close);
  const ath = allTimeHigh(days);
  const size = swingWindow();
  const tail = closes.length >= size ? closes.slice(closes.length - size) : [];
  return {
    athPrice: ath ? swingRoundTo(ath.price, 4) : null,
    athDate: ath ? ath.date : null,
    athBasis: ath ? `daily closes since ${days[0].date}` : null,
    pctFromAth: ath ? pctFrom(price, ath.price) : null,
    volatility1y: volatility1y(closes),
    sigmaFromMean60d: sigmaFromMean(price, closes),
    high60d: tail.length ? swingRoundTo(Math.max.apply(null, tail), 4) : null,
    low60d: tail.length ? swingRoundTo(Math.min.apply(null, tail), 4) : null,
  };
}

/** The nine swing keys, all null: a catalog-only row, a fund without a close series and a too short series carry this. */
export function swingEmpty(): SwingRow {
  return { pctFrom52wHigh: null, athPrice: null, athDate: null, athBasis: null, pctFromAth: null, volatility1y: null, sigmaFromMean60d: null, high60d: null, low60d: null };
}

/**
 * The days on the price scale of the last one, in date order (review B-21): Yahoo leaves some old prices unadjusted for a
 * split (Amplify TACK: 308.46 on 2026-04-17, 30.77 on 2026-04-20) and serves bad days (Tema CANC: 3.64 and 3.04, then
 * 24.71). Two neighbour closes more than 3 times apart are a change of scale, read from the last day back:
 * - prices that are back within 31 days are bad days: only those days go (VanEck HAP: 31.77, 7.73, 31.71)
 * - prices that do not come back are another scale: every day before the jump goes
 * - February 5 and 6 2018 stay: the inverse volatility funds really lost over 80% (ProShares SVXY)
 * - a gap of more than 31 days without prices is no jump, whatever the two closes are
 * Checked on 2026-12-24 on the Yahoo chart of all 2,733 funds: it changes XDEF, TACK, IBCA and CANC, each on a wrong price
 */
export function onOneScale<T extends { date: string; close: number }>(days: T[]): T[] {
  const list = (Array.isArray(days) ? days : []).filter((d) => d && typeof d.date === 'string' && swingIsPositive(d.close));
  list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const kept: T[] = [];
  let next: T | null = null, away = false;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const day = list[i];
    if (next) {
      const real = next.date === '2018-02-05' || next.date === '2018-02-06';
      const late = Date.parse(`${next.date}T00:00:00Z`) - Date.parse(`${day.date}T00:00:00Z`) > 31 * 86400000;
      if (away && late) break;
      const far = !real && !late && Math.max(day.close, next.close) / Math.min(day.close, next.close) > 3;
      away = far;
      if (far) continue;
    }
    kept.push(day);
    next = day;
  }
  return kept.reverse();
}

/** False when onOneScale cut more than 31 days off the start: a return since the first kept day is not one since inception */
export function scaleReachesStart(days: Array<{ date: string }>, kept: Array<{ date: string }>): boolean {
  return days.length > 0 && kept.length > 0 && Date.parse(`${kept[0].date}T00:00:00Z`) - Date.parse(`${days[0].date}T00:00:00Z`) <= 31 * 86400000;
}

/** Sorted by date, one close per date (the last one read wins), positive closes only. */
function swingSorted(days: SwingDay[]): SwingDay[] {
  const byDate: Record<string, number> = {};
  const dates: string[] = [];
  for (let i = 0; i < days.length; i += 1) {
    const day = days[i];
    if (!day || typeof day.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day.date) || !swingIsPositive(day.close)) continue;
    if (!(day.date in byDate)) dates.push(day.date);
    byDate[day.date] = day.close;
  }
  dates.sort();
  return dates.map((date) => ({ date, close: byDate[date] }));
}

/**
 * The swing keys of one fund from its daily closes (any order). The price is the last close: every brand reads the same
 * kind of series, so a rerun on the same closes publishes the same values. pctFrom52wHigh compares it with the highest
 * close of the last 52 weeks (364 days up to the last close, the window of the range-52w block) of the same series.
 * Only the days on the price scale of the last close count (onOneScale), `athBasis` names the first of them.
 */
export function swingRow(days: SwingDay[]): SwingRow {
  const sorted = onOneScale(swingSorted(days));
  if (!sorted.length) return swingEmpty();
  const last = sorted[sorted.length - 1];
  const end = Date.UTC(Number(last.date.slice(0, 4)), Number(last.date.slice(5, 7)) - 1, Number(last.date.slice(8, 10)));
  const start = new Date(end - 364 * 86400000).toISOString().slice(0, 10);
  let high = 0;
  for (let i = 0; i < sorted.length; i += 1) if (sorted[i].date >= start && sorted[i].close > high) high = sorted[i].close;
  const metrics = swingMetrics(sorted, last.close);
  return {
    pctFrom52wHigh: pctFrom52wHigh(last.close, high), athPrice: metrics.athPrice, athDate: metrics.athDate, athBasis: metrics.athBasis, pctFromAth: metrics.pctFromAth,
    volatility1y: metrics.volatility1y, sigmaFromMean60d: metrics.sigmaFromMean60d, high60d: metrics.high60d, low60d: metrics.low60d,
  };
}

/**
 * The daily closes of a published history sheet: the `Close` column only (the split-adjusted, not dividend-adjusted Yahoo
 * close the history brands publish), the date column `Date`, else `As Of`, else the first header, read with calendarIso.
 * `rows` are objects keyed by header or arrays in header order. No `Close` column gives an empty list: NAV and issuer
 * market prices are not split-adjusted, those brands read the Yahoo chart instead (swingDaysFromChart).
 */
export function swingDaysFromHistory(headers: string[], rows: unknown[]): SwingDay[] {
  const list = Array.isArray(headers) ? headers.map((h) => String(h)) : [];
  if (list.indexOf('Close') < 0) return [];
  const dateHeader = list.indexOf('Date') >= 0 ? 'Date' : list.indexOf('As Of') >= 0 ? 'As Of' : list[0];
  const cell = (row: unknown, header: string): unknown => {
    if (Array.isArray(row)) return row[list.indexOf(header)];
    return row && typeof row === 'object' ? (row as Record<string, unknown>)[header] : undefined;
  };
  const out: SwingDay[] = [];
  const all = Array.isArray(rows) ? rows : [];
  for (let i = 0; i < all.length; i += 1) {
    const raw = cell(all[i], 'Close');
    const text = typeof raw === 'number' ? String(raw) : String(raw === null || raw === undefined ? '' : raw).replace(/[$,\s]/g, '');
    const date = calendarIso(cell(all[i], dateHeader));
    if (!date || !/^\d+(\.\d+)?(e[-+]?\d+)?$/i.test(text)) continue;
    const close = Number(text);
    if (close > 0) out.push({ date, close });
  }
  return out;
}

/**
 * The daily closes of a Yahoo chart answer (swingChartUrl): `indicators.quote[0].close`, which Yahoo adjusts for splits
 * and not for dividends, dated by the UTC day of the timestamp (as in Stocks). Null when the answer has no result (unknown
 * ticker, error payload, not JSON) or bars other than daily (`meta.dataGranularity` not `1d`); missing closes are skipped.
 */
export function swingDaysFromChart(payload: unknown): SwingDay[] | null {
  let json: unknown = payload;
  if (typeof payload === 'string') {
    try { json = JSON.parse(payload); } catch (_) { return null; }
  }
  const chart = json && typeof json === 'object' ? (json as { chart?: { result?: unknown } }).chart : undefined;
  const results = chart && Array.isArray(chart.result) ? chart.result : null;
  const result = results && results[0] && typeof results[0] === 'object' ? (results[0] as Record<string, unknown>) : null;
  if (!result) return null;
  const meta = result.meta && typeof result.meta === 'object' ? (result.meta as Record<string, unknown>) : {};
  if (typeof meta.dataGranularity === 'string' && meta.dataGranularity !== '1d') return null;
  const stamps = Array.isArray(result.timestamp) ? (result.timestamp as unknown[]) : [];
  const indicators = result.indicators as { quote?: Array<{ close?: unknown[] }> } | undefined;
  const quote = indicators && Array.isArray(indicators.quote) && indicators.quote[0] ? indicators.quote[0] : {};
  const closes = Array.isArray(quote.close) ? quote.close : [];
  const out: SwingDay[] = [];
  for (let i = 0; i < stamps.length; i += 1) {
    const stamp = stamps[i], close = closes[i];
    if (typeof stamp !== 'number' || !Number.isFinite(stamp) || !swingIsPositive(close)) continue;
    out.push({ date: new Date(stamp * 1000).toISOString().slice(0, 10), close });
  }
  return out;
}

/**
 * The Yahoo chart request of one fund: the whole daily history since listing. Explicit period1=0 and period2 (tomorrow), never
 * `range=max`: Yahoo answers `range=max&interval=1d` with weekly bars for a long history. The answer also carries the dividend
 * events (`events=div%7Csplit`) for the dividends block, so a tap on the same request serves both blocks.
 */
export function swingChartUrl(ticker: string, nowMs?: number): string {
  const period2 = Math.floor((nowMs === undefined ? Date.now() : nowMs) / 1000) + 86400;
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=0&period2=${period2}&interval=1d&includePrePost=false&events=div%7Csplit`;
}

export type SwingOptions = {
  /**
   * Yahoo mode (brands whose history has no `Close` column): GETs swingChartUrl(ticker) through the brand's own fetch helper
   * (its timeouts, retries and headers) and returns the body text or parsed JSON. Without it the block reads the `Close`
   * column of the published history pages (history mode, no requests).
   */
  fetchChart?: (url: string, ticker: string) => Promise<unknown>;
  /** Yahoo mode: the tickers this run updated. Other rows keep their published swing keys. Default: every row with `dataFile` */
  tickers?: string[] | null;
  /** Yahoo mode: the previously published index rows; a fund whose chart failed or was not requested keeps their swing keys */
  previous?: unknown[] | null;
  /** Yahoo mode: parallel chart requests (the brand's CONCURRENCY), default 4 */
  concurrency?: number;
  /** Yahoo mode: one call per failed chart, for the brand's log */
  onError?: (ticker: string, error: unknown) => void;
};

/**
 * The index rows with the nine swing keys in every `metrics`. Call it on the final rows right after withRange52w, right
 * before index.json is written. The keys go in front of `returnsBasis` and `performanceAsOf`, which stay the last two keys.
 * - History mode (no `fetchChart`): from the `Close` column of each fund's published history pages
 *   (`funds/<T>/history/*.json` under `feedRoot`, the folder of index.json), so kept funds get the same values again
 * - Yahoo mode: from swingChartUrl for the funds of `tickers`; a failed or empty chart, a chart that starts more than 31
 *   days after the published `athBasis` date (a truncated `max` answer) and a fund not requested keep the swing keys
 *   published before (`previous`, else the row's own), so a failed source never changes a published fund
 * - A row without `dataFile` gets swingEmpty(); a row without a `metrics` object is left as it is
 */
export async function withSwing<T>(feedRoot: URL | string, funds: T[], options?: SwingOptions): Promise<T[]> {
  const opts: SwingOptions = options || {};
  const list = Array.isArray(funds) ? funds : [];
  const rows = list.map((fund) => fund as unknown as Record<string, unknown>);
  const keys = Object.keys(swingEmpty());
  const tickerOf = (row: unknown): string => (row && typeof row === 'object' && typeof (row as Record<string, unknown>).ticker === 'string' ? String((row as Record<string, unknown>).ticker) : '');
  const hasData = (row: Record<string, unknown>): boolean => !!row && typeof row === 'object' && !!row.metrics && typeof row.metrics === 'object' && typeof row.dataFile === 'string' && row.dataFile !== '';
  const published = (row: unknown): SwingRow | null => {
    const metrics = row && typeof row === 'object' ? (row as Record<string, unknown>).metrics : null;
    if (!metrics || typeof metrics !== 'object') return null;
    const out = swingEmpty() as unknown as Record<string, unknown>;
    for (let k = 0; k < keys.length; k += 1) {
      if (!(keys[k] in (metrics as Record<string, unknown>))) return null;
      out[keys[k]] = (metrics as Record<string, unknown>)[keys[k]];
    }
    return out as unknown as SwingRow;
  };
  const computed: Array<SwingRow | null> = rows.map(() => null);
  if (opts.fetchChart) {
    const fetchChart = opts.fetchChart;
    const before: Record<string, unknown> = {};
    const previous = Array.isArray(opts.previous) ? opts.previous : [];
    for (let i = 0; i < previous.length; i += 1) if (tickerOf(previous[i])) before[tickerOf(previous[i])] = previous[i];
    const wanted = Array.isArray(opts.tickers) ? opts.tickers.map((t) => String(t)) : null;
    const queue: number[] = [];
    for (let i = 0; i < rows.length; i += 1) if (hasData(rows[i]) && (!wanted || wanted.indexOf(tickerOf(rows[i])) >= 0)) queue.push(i);
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < queue.length) {
        const index = queue[next];
        next += 1;
        const ticker = tickerOf(rows[index]);
        try {
          const days = swingDaysFromChart(await fetchChart(swingChartUrl(ticker), ticker));
          if (!days || !days.length) throw new Error('Yahoo chart returned no daily closes');
          if (days.length > 1 && onOneScale(days).length < 2) throw new Error('Yahoo chart has one close on the current price scale');
          const row = swingRow(days);
          // a truncated `max` answer (Yahoo served 2 bars on 2026-10-29) never shrinks the ATH history: a series that starts
          // more than 31 days after the published one is a failed source
          const old = published(before[ticker]) || published(rows[index]);
          const since = old && typeof old.athBasis === 'string' ? /(\d{4}-\d{2}-\d{2})$/.exec(old.athBasis) : null;
          const first = days[0].date;
          if (since && first && Date.parse(`${first}T00:00:00Z`) - Date.parse(`${since[1]}T00:00:00Z`) > 31 * 86400000) throw new Error(`Yahoo chart starts ${first}, after the published history since ${since[1]}`);
          computed[index] = row;
        } catch (error) {
          if (opts.onError) opts.onError(ticker, error);
        }
      }
    };
    const lanes = Math.max(1, Math.min(queue.length || 1, Math.floor(Number(opts.concurrency) || 4)));
    const workers: Array<Promise<void>> = [];
    for (let i = 0; i < lanes; i += 1) workers.push(worker());
    await Promise.all(workers);
    for (let i = 0; i < rows.length; i += 1) {
      if (computed[i] || !hasData(rows[i])) continue;
      computed[i] = published(before[tickerOf(rows[i])]) || published(rows[i]);
    }
  } else {
    const fs = await import('node:fs/promises');
    const { pathToFileURL } = await import('node:url');
    const root = feedRoot instanceof URL ? new URL(feedRoot.href.replace(/\/?$/, '/')) : new URL(pathToFileURL(String(feedRoot).replace(/\/?$/, '/')).href);
    for (let i = 0; i < rows.length; i += 1) {
      if (!hasData(rows[i])) continue;
      const dir = new URL(`${String(rows[i].dataFile).replace(/^\.\//, '').replace(/[^/]*$/, '')}history/`, root);
      const names = (await fs.readdir(dir).catch(() => [] as string[])).filter((name) => /\.json$/.test(name)).sort();
      let headers: string[] = [];
      const sheet: unknown[] = [];
      for (const name of names) {
        const page = await fs.readFile(new URL(name, dir), 'utf8').then((text) => JSON.parse(text)).catch(() => null);
        if (!page || !Array.isArray(page.rows)) continue;
        if (!headers.length && Array.isArray(page.headers)) headers = page.headers;
        for (const item of page.rows) sheet.push(item);
      }
      const days = swingDaysFromHistory(headers, sheet);
      // one close on the current price scale (a bad last day): the row keeps its published keys
      computed[i] = days.length > 1 && onOneScale(days).length < 2 ? published(rows[i]) : swingRow(days);
    }
  }
  const out: T[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || typeof row !== 'object' || !row.metrics || typeof row.metrics !== 'object') { out.push(list[i]); continue; }
    const swing = (computed[i] || swingEmpty()) as unknown as Record<string, unknown>;
    // the swing keys go in front of returnsBasis and performanceAsOf, which stay the last two keys (metrics contract)
    const metrics: Record<string, unknown> = {}, old = row.metrics as Record<string, unknown>, tail = ['returnsBasis', 'performanceAsOf'];
    for (const key of Object.keys(old)) if (tail.indexOf(key) < 0 && keys.indexOf(key) < 0) metrics[key] = old[key];
    for (let k = 0; k < keys.length; k += 1) metrics[keys[k]] = swing[keys[k]];
    for (const key of tail) if (key in old) metrics[key] = old[key];
    out.push({ ...row, metrics } as unknown as T);
  }
  return out;
}
// </swing>

// <dividends> shared block of .claude/tools/etfs/etf-std/dividends.block.ts, applied by apply-block.ts: never edit it in one repo
// The formulas are those of investments/Stocks/scripts/update-data.ts `dividendMetrics` and scripts/metrics/dividends.ts
// `dividendHistory` and `forwardDividend` (since 2026-12-09: dividendRate = the last N regular payments, specials out, a cut at
// its new level; since 2026-12-24 a large payment of every year is in, review B-26), rewritten without top-level consts (the block sits after `await main()`). Two ETF differences: the listing
// year (year of `meta.firstTradeDate`) is dropped from the yearly sums, and the cut tolerance is 20% instead of 10% (also in the
// cut test of dividendForward).
// Source: the dividend events of the Yahoo daily chart (swingChartUrl, split adjusted), never the brand distributions.
// etf-std/blocks.test.ts runs this block and the Stocks functions on the same data and expects identical output.
export type DividendEvent = { date: string; amount: number };

/** A payment far above the `usual` one; yearly: as large about a year earlier too */
export type DividendSpecial = { date: string; amount: number; usual: number; yearly: boolean };

/** asOf: last daily bar; firstDay: first daily bar; listed: meta.firstTradeDate (null only in tests, then no year is dropped) */
export type DividendsChart = { asOf: string; firstDay: string; listed: string | null; events: DividendEvent[] };

/** The eight dividend keys of an index row's `metrics`, in key order */
export type DividendRow = {
  dividendRate: number | null; // the last N regular payments, specials out, a cut at its new level (dividendForward), 4 decimals
  dividendGrowth: number | null; // last complete calendar year against the year before, percent
  dividendGrowth3y: number | null; // yearly rate over 3 years, percent
  dividendGrowth5y: number | null; // yearly rate over 5 years, percent
  dividendStreak: number | null; // complete calendar years in a row with a higher sum than the base year
  dividendCut10y: boolean | null; // a confirmed cut in the last 10 complete calendar years
  paymentsPerYear: number | null; // the regular payments summed in dividendRate
  payFrequency: string | null; // weekly, monthly, quarterly, semiannual, annual or irregular (dividendPayFrequency)
};

/** A drop smaller than this share of the base year is ordinary fluctuation, not a cut (Stocks: 0.1) */
export function dividendCutTolerance(): number {
  return 0.2;
}

/** A year more than this factor above both neighbours is a special dividend or a shifted payment */
export function dividendSpikeFactor(): number {
  return 1.2;
}

/** Window of the cut flag in complete calendar years */
export function dividendCutWindowYears(): number {
  return 10;
}

/** Complete calendar years kept for the streak (plus the current partial year) */
export function dividendAnnualYears(): number {
  return 30;
}

/** The eight dividend keys, all null: a catalog-only row and a fund that never paid carry this */
export function dividendsEmpty(): DividendRow {
  return { dividendRate: null, dividendGrowth: null, dividendGrowth3y: null, dividendGrowth5y: null, dividendStreak: null, dividendCut10y: null, paymentsPerYear: null, payFrequency: null };
}

/** The first six keys: a row published before 2026-11-15 has only these, and still counts as published */
function dividendCoreKeys(): string[] {
  return ['dividendRate', 'dividendGrowth', 'dividendGrowth3y', 'dividendGrowth5y', 'dividendStreak', 'dividendCut10y'];
}

/** Calendar month index (year × 12 + month - 1) of an ISO date */
function dividendMonthIndex(date: string): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

/**
 * Payments in the 365.25 days up to asOf and the payment frequency, first rule that matches:
 * no event in the window -> null; 40 events or more -> weekly; 11 calendar months or more, or the last 4 events of the whole
 * history in 4 consecutive calendar months with the newest in the window -> monthly; first bar less than 365 days before asOf
 * -> null (too young to tell); 3 to 5 months and 6 events or fewer -> quarterly; 2 months -> semiannual; 1 month -> annual;
 * else irregular. Months, not events, are counted: supplemental payments keep a monthly payer monthly, a December special
 * keeps a quarterly payer quarterly. `events` sorted by date (dividendsFromChart order)
 */
export function dividendPayFrequency(events: DividendEvent[], asOf: string, firstDay: string): { paymentsPerYear: number | null; payFrequency: string | null } {
  const list: DividendEvent[] = [];
  const all = Array.isArray(events) ? events : [];
  for (let i = 0; i < all.length; i += 1) {
    const event = all[i];
    if (event && typeof event.date === 'string' && typeof event.amount === 'number' && Number.isFinite(event.amount) && event.amount > 0) list.push(event);
  }
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  const cutoff = new Date(asOfMs - 365.25 * 86400000).toISOString().slice(0, 10);
  const seen: Record<string, boolean> = {};
  let count = 0, months = 0;
  for (let i = 0; i < list.length; i += 1) {
    if (!(list[i].date > cutoff)) continue;
    count += 1;
    const month = list[i].date.slice(0, 7);
    if (!seen[month]) { seen[month] = true; months += 1; }
  }
  if (!count) return { paymentsPerYear: null, payFrequency: null };
  let frequency: string | null;
  let lastFour = false;
  if (list.length >= 4 && list[list.length - 1].date > cutoff) {
    lastFour = true;
    for (let i = list.length - 3; i < list.length; i += 1) if (dividendMonthIndex(list[i].date) - dividendMonthIndex(list[i - 1].date) !== 1) lastFour = false;
  }
  const firstMs = Date.parse(`${firstDay}T00:00:00Z`);
  if (count >= 40) frequency = 'weekly';
  else if (months >= 11 || lastFour) frequency = 'monthly';
  else if (!Number.isFinite(firstMs) || asOfMs - firstMs < 365 * 86400000) frequency = null;
  else if (months >= 3 && months <= 5 && count <= 6) frequency = 'quarterly';
  else if (months === 2) frequency = 'semiannual';
  else if (months === 1) frequency = 'annual';
  else frequency = 'irregular';
  return { paymentsPerYear: count, payFrequency: frequency };
}

/** A payment above this factor times the median of the regular payments before it is a special dividend */
export function dividendSpecialFactor(): number {
  return 3;
}

/** The special test looks at up to this many regular payments before the event */
export function dividendSpecialLookback(): number {
  return 8;
}

/** Under this many regular payments before an event nothing is special */
export function dividendSpecialMinBase(): number {
  return 3;
}

/** Regular payments a year of a frequency (0 for irregular or unknown): the forward rate sums the payments of this many periods */
export function dividendPaymentsByFrequency(frequency: string | null): number {
  if (frequency === 'weekly') return 52;
  if (frequency === 'monthly') return 12;
  if (frequency === 'quarterly') return 4;
  if (frequency === 'semiannual') return 2;
  if (frequency === 'annual') return 1;
  return 0;
}

/** ISO date n calendar months before `iso`, the day clamped to the month's last day (Stocks scripts/metrics/ranges.ts minusMonths) */
export function dividendMinusMonths(iso: string, n: number): string {
  const parts = iso.split('-');
  const y = Number(parts[0]), m = Number(parts[1]), d = Number(parts[2]);
  const target = new Date(Date.UTC(y, m - 1 - n, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

function dividendDayMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function dividendByDate(a: DividendEvent, b: DividendEvent): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
}

/**
 * The payments split into regular ones and specials, both sorted by date (Stocks scripts/metrics/dividends.ts splitDividends).
 * A special is above dividendSpecialFactor() times `usual`, the median of the up to dividendSpecialLookback() regular payments
 * before it, and above that factor times the last regular payment, while neither neighbour event is above the first line too
 * (two in a row are a new level). Under dividendSpecialMinBase() regular payments before it nothing is special.
 * `yearly` (review B-26, 2026-12-24): a payment about a year earlier (within 31 days) was above that line too and at least the
 * special / the factor: a large payment of every December (VEA, VWO), counted in full by dividendForward, never a one-off
 */
export function dividendSplit(events: DividendEvent[]): { regular: DividendEvent[]; specials: DividendSpecial[] } {
  const list: DividendEvent[] = [];
  const all = Array.isArray(events) ? events : [];
  for (let i = 0; i < all.length; i += 1) {
    const event = all[i];
    if (event && typeof event.date === 'string' && typeof event.amount === 'number' && Number.isFinite(event.amount) && event.amount > 0) list.push(event);
  }
  list.sort(dividendByDate);
  const factor = dividendSpecialFactor();
  const regular: DividendEvent[] = [];
  const specials: DividendSpecial[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const event = list[i];
    const base = regular.slice(-dividendSpecialLookback()).map((e) => e.amount).sort((a, b) => a - b);
    if (base.length >= dividendSpecialMinBase()) {
      const mid = Math.floor(base.length / 2);
      const usual = base.length % 2 ? base[mid] : (base[mid - 1] + base[mid]) / 2;
      const above = (e: DividendEvent | undefined): boolean => !!e && e.amount > factor * usual;
      if (above(event) && event.amount > factor * regular[regular.length - 1].amount && !above(list[i - 1]) && !above(list[i + 1])) {
        const yearly = list.some((e) => Math.abs(dividendDayMs(event.date) - dividendDayMs(e.date) - 365.25 * 86400000) <= 31 * 86400000 && above(e) && event.amount <= factor * e.amount);
        specials.push({ date: event.date, amount: event.amount, usual, yearly });
        continue;
      }
    }
    regular.push(event);
  }
  return { regular, specials };
}

/**
 * The date the forward rate is counted at: asOf, or the last day a payment up to 31 days past the 12 calendar months was still
 * inside them while its successor (a payment about a year later, within 31 days) is not in the data yet (review B-26,
 * 2026-12-24: VEA pays most of the year on 2025-12-19 and the chart of 2026-12-24 has no December 2026). Without it the rate
 * falls for the days between the anniversary and the new payment. An irregular payer has no season to wait for, and
 * a payer silent for over 31 days more than its longest gap of the last year has stopped or skipped (ALIT, CVR): asOf
 */
export function dividendHeldAsOf(events: DividendEvent[], asOf: string, firstDay: string): string {
  const list = (Array.isArray(events) ? events : []).filter((e) => e && typeof e.date === 'string' && typeof e.amount === 'number' && Number.isFinite(e.amount) && e.amount > 0).sort(dividendByDate);
  const day = 86400000;
  const from = dividendMinusMonths(asOf, 12);
  const held = list.filter((e) => e.date <= from && dividendDayMs(from) - dividendDayMs(e.date) < 31 * day)[0];
  if (!held || dividendDayMs(list[list.length - 1].date) - dividendDayMs(held.date) >= (365.25 - 31) * day) return asOf;
  if (dividendPayFrequency(list, asOf, firstDay).payFrequency === 'irregular') return asOf;
  const last = dividendDayMs(list[list.length - 1].date);
  let gap = 0;
  for (let i = 1; i < list.length; i += 1) if (last - dividendDayMs(list[i].date) < (365.25 + 31) * day) gap = Math.max(gap, dividendDayMs(list[i].date) - dividendDayMs(list[i - 1].date));
  if (dividendDayMs(asOf) - last > gap + 31 * day) return asOf;
  return new Date(dividendDayMs(dividendMinusMonths(held.date, -12)) - day).toISOString().slice(0, 10);
}

/**
 * The yearly dividend per share behind dividendRate (Stocks scripts/metrics/dividends.ts forwardDividend, line by line; Q34 a,
 * 2026-12-09), from the regular payments: frequency from dividendPayFrequency of all payments, N by dividendPaymentsByFrequency;
 * a special with no regular payment within half a period counts as one of `usual`; while the newest regular payment is within
 * 1.5 periods of asOf the payments of the last N periods counted back from it (dates after newest - (N - 0.5) periods, never
 * before the 12 calendar months), and for quarterly and slower payers a cut (more than `tolerance` below the payment before it
 * and the same-season one a year earlier, every later payment still below its year-ago one) caps the older payments of the
 * window at the cut amount, except one above dividendSpecialFactor() times the payment before it whose year-ago payment was that
 * large too (VEA 2024-12 0.713 after 0.144, 2025-12 1.04 after 0.287: its December is large every year). A quarterly or
 * semiannual payer has such a cut only when it was steady: none of the last 3 years dipped (lower than both neighbours: more than
 * `tolerance` below the smaller one for a quarterly payer, below the larger one for a semiannual payer), and for a semiannual one
 * the payment before has a year-ago one: the small December of EZU (0.035
 * after 1.231, 0.326 after 1.043 two years earlier) says nothing about its June, the April of IBIE (0.062, then 0.670, 0.100)
 * nothing about its July (2026-12-25). An uneven payer has a cut only at a new level: its last two or more payments are all more
 * than `tolerance` below every payment of the 3 years before them (TACK 0.131, 0.096 after 0.68 to 1.61), the first of them is
 * the cut. Else (irregular, young, stopped) the regular payments in the exclusive 12 calendar months. The yearly
 * specials of the exclusive 12 calendar months come on top in full (less the `usual` already counted for one in place of a
 * regular payment), only the newer of two a year apart; the cut test never sees them. All of it is counted at dividendHeldAsOf
 */
export function dividendForward(events: DividendEvent[], lastDay: string, firstDay: string, tolerance?: number): { rate: number; paymentsPerYear: number | null; payFrequency: string | null } {
  const cutTolerance = tolerance === undefined ? dividendCutTolerance() : tolerance;
  const asOf = dividendHeldAsOf(events, lastDay, firstDay);
  const day = 86400000;
  const split = dividendSplit(events);
  const frequency = dividendPayFrequency(Array.isArray(events) ? events.slice().sort(dividendByDate) : [], asOf, firstDay).payFrequency;
  const n = dividendPaymentsByFrequency(frequency);
  const period = n ? (365.25 / n) * day : 0;
  const regular = split.regular.slice();
  const filled: Record<string, boolean> = {};
  if (n) {
    for (let s = 0; s < split.specials.length; s += 1) {
      const special = split.specials[s];
      let near = false;
      for (let i = 0; i < split.regular.length; i += 1) if (Math.abs(dividendDayMs(split.regular[i].date) - dividendDayMs(special.date)) <= period / 2) near = true;
      if (!near) { regular.push({ date: special.date, amount: special.usual }); filled[special.date] = true; }
    }
    regular.sort(dividendByDate);
  }
  const from = dividendMinusMonths(asOf, 12);
  const withYearly = (sum: number, counted: DividendEvent[]): { rate: number; paymentsPerYear: number | null; payFrequency: string | null } => {
    let rate = sum, count = counted.length;
    const yearly = split.specials.filter((e) => e.yearly && e.date > from && (!filled[e.date] || counted.some((c) => c.date === e.date)));
    for (let i = 0; i < yearly.length; i += 1) {
      if (yearly.some((e) => dividendDayMs(e.date) - dividendDayMs(yearly[i].date) > 300 * day)) continue;
      rate += yearly[i].amount - (filled[yearly[i].date] ? yearly[i].usual : 0);
      if (!filled[yearly[i].date]) count += 1;
    }
    return { rate, paymentsPerYear: count || null, payFrequency: frequency };
  };
  const newest = regular[regular.length - 1];
  if (n && newest && dividendDayMs(asOf) - dividendDayMs(newest.date) <= 1.5 * period) {
    const start = Math.max(dividendDayMs(newest.date) - (n - 0.5) * period, dividendDayMs(from));
    let first = regular.length - 1;
    while (first > 0 && dividendDayMs(regular[first - 1].date) > start) first -= 1;
    let cut = -1;
    if (n <= 4) {
      const below = (amount: number, base: number): boolean => amount < (1 - cutTolerance) * base - 1e-9;
      const paired = (i: number): boolean => i - n >= 0 && Math.abs(dividendDayMs(regular[i].date) - dividendDayMs(regular[i - n].date) - 365.25 * day) <= period / 2;
      const lower = (i: number): boolean => paired(i) && below(regular[i].amount, regular[i - n].amount);
      const dip = (i: number): boolean => regular[i].amount < Math.min(regular[i - 1].amount, regular[i + 1].amount) && below(regular[i].amount, (n === 4 ? Math.min : Math.max)(regular[i - 1].amount, regular[i + 1].amount));
      const steady = (i: number): boolean => {
        if (n === 1) return true;
        for (let j = Math.max(1, i - 3 * n + 1); j < i - 1; j += 1) if (dip(j)) return false;
        return n === 4 || paired(i - 1);
      };
      const level = (): number => {
        for (let j = regular.length - 2; j >= first && paired(j); j -= 1) {
          let low = Infinity, high = 0;
          for (let k = Math.max(0, j - 3 * n); k < j; k += 1) low = Math.min(low, regular[k].amount);
          for (let k = j; k < regular.length; k += 1) high = Math.max(high, regular[k].amount);
          if (below(high, low)) return j;
        }
        return -1;
      };
      for (let i = regular.length - 1; i >= first && i >= 1; i -= 1) {
        if (filled[regular[i].date]) continue;
        if (!lower(i)) break;
        if (below(regular[i].amount, regular[i - 1].amount)) { cut = steady(i) ? i : level(); break; }
      }
    }
    let rate = 0;
    const jump = (i: number): boolean => i >= 1 && regular[i].amount > dividendSpecialFactor() * regular[i - 1].amount;
    const seasonal = (i: number): boolean => jump(i) && jump(i - n) && Math.abs(dividendDayMs(regular[i].date) - dividendDayMs(regular[i - n].date) - 365.25 * day) <= period / 2;
    for (let i = first; i < regular.length; i += 1) rate += i < cut && !seasonal(i) ? Math.min(regular[i].amount, regular[cut].amount) : regular[i].amount;
    return withYearly(rate, regular.slice(first));
  }
  const recent = regular.filter((e) => e.date > from);
  return withYearly(recent.reduce((sum, e) => sum + e.amount, 0), recent);
}

function dividendRoundTo(value: number, digits: number): number | null {
  if (!Number.isFinite(value)) return null;
  const f = Math.pow(10, digits);
  return Math.round(value * f) / f;
}

function dividendIsoDay(seconds: number): string {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

/** Unrounded sums by calendar year, years after `listedYear` only; `years` newest first */
function dividendYearSums(events: DividendEvent[], listedYear?: number | null): { years: number[]; sums: Record<number, number> } {
  const sums: Record<number, number> = {};
  const years: number[] = [];
  const list = Array.isArray(events) ? events : [];
  for (let i = 0; i < list.length; i += 1) {
    const event = list[i];
    if (!event || typeof event.date !== 'string' || typeof event.amount !== 'number' || !Number.isFinite(event.amount) || event.amount <= 0) continue;
    const year = Number(event.date.slice(0, 4));
    if (!Number.isFinite(year)) continue;
    if (typeof listedYear === 'number' && Number.isFinite(listedYear) && year <= listedYear) continue;
    if (!(year in sums)) { sums[year] = 0; years.push(year); }
    sums[year] += event.amount;
  }
  years.sort((a, b) => b - a);
  return { years, sums };
}

/**
 * The Yahoo daily chart answer (text or parsed JSON) as dividend events. Null (a failed source) when there is no result, the
 * bars are not daily, there is no finite timestamp, `meta.firstTradeDate` is missing (completeness unproven) or the first bar
 * is more than 31 days after it (a truncated answer). Missing `events.dividends` is an honest empty list
 */
export function dividendsFromChart(payload: unknown): DividendsChart | null {
  let json: unknown = payload;
  if (typeof payload === 'string') {
    try { json = JSON.parse(payload); } catch (_) { return null; }
  }
  const chart = json && typeof json === 'object' ? (json as { chart?: { result?: unknown } }).chart : undefined;
  const results = chart && Array.isArray(chart.result) ? chart.result : null;
  const result = results && results[0] && typeof results[0] === 'object' ? (results[0] as Record<string, unknown>) : null;
  if (!result) return null;
  const meta = result.meta && typeof result.meta === 'object' ? (result.meta as Record<string, unknown>) : {};
  if (typeof meta.dataGranularity === 'string' && meta.dataGranularity !== '1d') return null;
  const stamps = Array.isArray(result.timestamp) ? (result.timestamp as unknown[]) : [];
  let first = Infinity, last = -Infinity;
  for (let i = 0; i < stamps.length; i += 1) {
    const stamp = stamps[i];
    if (typeof stamp !== 'number' || !Number.isFinite(stamp)) continue;
    if (stamp < first) first = stamp;
    if (stamp > last) last = stamp;
  }
  if (first === Infinity) return null;
  const listed = meta.firstTradeDate;
  if (typeof listed !== 'number' || !Number.isFinite(listed)) return null;
  if (first - listed > 31 * 86400) return null;
  const events: DividendEvent[] = [];
  const raw = result.events && typeof result.events === 'object' ? (result.events as Record<string, unknown>).dividends : null;
  if (raw && typeof raw === 'object') {
    const keys = Object.keys(raw);
    for (let i = 0; i < keys.length; i += 1) {
      const item = (raw as Record<string, unknown>)[keys[i]];
      if (!item || typeof item !== 'object') continue;
      const amount = (item as Record<string, unknown>).amount, when = (item as Record<string, unknown>).date;
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) continue;
      const seconds = typeof when === 'number' && Number.isFinite(when) ? when : Number(keys[i]);
      if (!Number.isFinite(seconds)) continue;
      events.push({ date: dividendIsoDay(seconds), amount });
    }
  }
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { asOf: dividendIsoDay(last), firstDay: dividendIsoDay(first), listed: dividendIsoDay(listed), events };
}

/** Calendar-year sums newest first, years after the listing year and within the last 30 complete years, 4 decimals (the current partial year included) */
export function dividendAnnual(events: DividendEvent[], asOf: string, listedYear?: number | null): Array<{ year: number; dps: number }> {
  const complete = Number(String(asOf).slice(0, 4)) - 1;
  const totals = dividendYearSums(events, listedYear);
  const out: Array<{ year: number; dps: number }> = [];
  for (let i = 0; i < totals.years.length; i += 1) {
    const year = totals.years[i];
    if (year > complete - dividendAnnualYears()) out.push({ year, dps: dividendRoundTo(totals.sums[year], 4) || 0 });
  }
  return out;
}

/**
 * Streak of yearly increases and the 10-year cut flag (Stocks scripts/metrics/dividends.ts, line by line): a year is compared
 * with its base (the year before, or the year before a spike), a cut is a drop of more than `tolerance` that the next complete
 * year does not recover, a year without payment after a paying year is a cut, years before the first payment are unknown
 */
export function dividendHistory(annual: Array<{ year: number; dps: number }>, asOf: string, tolerance?: number): { dividendStreak: number | null; dividendCut10y: boolean | null } {
  const cutTolerance = tolerance === undefined ? dividendCutTolerance() : tolerance;
  const spike = dividendSpikeFactor();
  const none = { dividendStreak: null, dividendCut10y: null };
  const lastYear = Number(String(asOf).slice(0, 4));
  if (!Number.isFinite(lastYear) || !annual.length) return none;
  const complete = lastYear - 1; // the current calendar year is partial
  const byYear: Record<number, number> = {};
  let first = Infinity;
  annual.forEach((a) => {
    if (!Number.isFinite(a.year) || !Number.isFinite(a.dps) || a.dps <= 0 || a.year > complete) return;
    byYear[a.year] = (byYear[a.year] === undefined ? 0 : byYear[a.year]) + a.dps;
    first = Math.min(first, a.year);
  });
  if (first === Infinity) return none;
  /** dps of a year, 0 for a year without payments after the first one, null before it */
  const dps = (y: number): number | null => (y < first ? null : byYear[y] === undefined ? 0 : byYear[y]);
  const base = (y: number): number | null => {
    const prev = dps(y - 1), before = dps(y - 2), cur = dps(y);
    if (prev === null) return null;
    if (before !== null && before > 0 && cur !== null && prev > spike * before && prev > spike * cur) return before;
    return prev;
  };
  const isCut = (y: number): boolean => {
    const b = base(y), cur = dps(y);
    if (b === null || cur === null || b <= 0 || cur >= (1 - cutTolerance) * b) return false;
    const next = y < complete ? dps(y + 1) : null;
    return next === null || next < (1 - cutTolerance) * b;
  };
  let paidInWindow = false;
  let cut = false;
  for (let y = complete - dividendCutWindowYears() + 1; y <= complete; y += 1) {
    const now = dps(y), prev = dps(y - 1);
    if ((now === null ? 0 : now) > 0 || (prev === null ? 0 : prev) > 0) paidInWindow = true;
    if (isCut(y)) cut = true;
  }
  let streak: number | null = null;
  const last = dps(complete);
  if ((last === null ? 0 : last) > 0) {
    streak = 0;
    for (let y = complete; ; y -= 1) {
      const b = base(y), cur = dps(y);
      if (b === null || cur === null || !(b > 0) || !(cur > b)) break;
      streak += 1;
    }
  }
  return { dividendStreak: streak, dividendCut10y: paidInWindow ? cut : null };
}

/**
 * The chart of one fund with `listed` set to the day the listing year rule works from: the earlier of meta.firstTradeDate and
 * the first bar. When that day is in the first five days of January and a date the provider knows (`inceptionDate`,
 * `inceptionDateFundPage`) is in an earlier calendar year, the fund traded before and the year is complete, so it is kept.
 * A fund converted or moved mid-year still loses that year: the chart has only a part of it
 */
export function dividendListedChart(chart: DividendsChart, row: unknown): DividendsChart {
  if (!chart.listed) return chart;
  const day = chart.firstDay && chart.firstDay < chart.listed ? chart.firstDay : chart.listed;
  const year = Number(day.slice(0, 4));
  const source = row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
  // the date is ISO in two brands and text such as `Dec 31 2018` in the others: only its year is read
  const older = [source.inceptionDate, source.inceptionDateFundPage].some((known) => {
    const match = typeof known === 'string' ? /\b(?:19|20)\d{2}\b/.exec(known) : null;
    return match !== null && Number(match[0]) < year;
  });
  return { ...chart, listed: older && day.slice(5) <= '01-05' ? `${year - 1}-12-31` : day };
}

/** The eight keys of one fund from its chart: no wall clock, so a rerun on the same answer gives the same values */
export function dividendRow(chart: DividendsChart, tolerance?: number): DividendRow {
  const listedYear = chart.listed ? Number(chart.listed.slice(0, 4)) : null;
  const events = Array.isArray(chart.events) ? chart.events : [];
  const complete = Number(String(chart.asOf).slice(0, 4)) - 1; // the current calendar year is partial
  const totals = dividendYearSums(events, listedYear);
  const dps = (y: number): number | null => (y in totals.sums ? totals.sums[y] : null);
  const growth = (back: number): number | null => {
    const a = dps(complete), b = dps(complete - back);
    if (a === null || b === null || b <= 0) return null;
    return dividendRoundTo((back === 1 ? a / b - 1 : Math.pow(a / b, 1 / back) - 1) * 100, 2);
  };
  const history = dividendHistory(dividendAnnual(events, chart.asOf, listedYear), chart.asOf, tolerance);
  const payments = dividendForward(events, chart.asOf, chart.firstDay, tolerance);
  return {
    dividendRate: payments.rate > 0 ? dividendRoundTo(payments.rate, 4) : null,
    dividendGrowth: growth(1), dividendGrowth3y: growth(3), dividendGrowth5y: growth(5),
    dividendStreak: history.dividendStreak, dividendCut10y: history.dividendCut10y,
    paymentsPerYear: payments.paymentsPerYear, payFrequency: payments.payFrequency,
  };
}

/**
 * Wraps the brand fetch that withSwing uses (Yahoo-mode brands): every answer also fills `seen[ticker]` with its parsed
 * dividend events (null for an incomplete chart), the payload goes back untouched; a rejected fetch stores nothing
 */
export function dividendsTap(fetchChart: (url: string, ticker: string) => Promise<unknown>): { fetchChart: (url: string, ticker: string) => Promise<unknown>; seen: Record<string, DividendsChart | null> } {
  const seen: Record<string, DividendsChart | null> = {};
  return {
    seen,
    fetchChart: async (url: string, ticker: string): Promise<unknown> => {
      const payload = await fetchChart(url, ticker);
      seen[ticker] = dividendsFromChart(payload);
      return payload;
    },
  };
}

/** Own-request mode: the run stops taking new funds this long after it started (the soft deadline of every brand, etf-updater-contract) */
export function dividendSoftDeadlineMs(): number {
  return 25 * 60000;
}

/** Own-request mode: the requests get at least this long, also when the fund loop already reached the soft deadline (old fixed budget: 150 s) */
export function dividendMinBudgetMs(): number {
  return 60000;
}

/**
 * The published refresh date of each fund's Yahoo chart: `asOf` of its ranges.json entry, else of its candles.json entry (both
 * are written from the same request as the dividends in own-request mode); a fund in neither file is absent. A missing or
 * broken file counts as empty
 */
export async function dividendRefreshDates(feedRoot: URL | string): Promise<Record<string, string>> {
  const fs = await import('node:fs/promises');
  const { pathToFileURL } = await import('node:url');
  const root = feedRoot instanceof URL ? new URL(feedRoot.href.replace(/\/?$/, '/')) : new URL(pathToFileURL(String(feedRoot).replace(/\/?$/, '/')).href);
  const out: Record<string, string> = {};
  const files = [['ranges.json', 'ranges'], ['candles.json', 'candles']];
  for (let f = 0; f < files.length; f += 1) {
    const text = await fs.readFile(new URL(files[f][0], root), 'utf8').catch(() => '');
    let doc: unknown = null;
    try { doc = text ? JSON.parse(text) : null; } catch (_) { doc = null; }
    const entries = doc && typeof doc === 'object' ? (doc as Record<string, unknown>)[files[f][1]] : null;
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
    const tickers = Object.keys(entries);
    for (let i = 0; i < tickers.length; i += 1) {
      const entry = (entries as Record<string, unknown>)[tickers[i]];
      const asOf = entry && typeof entry === 'object' ? (entry as Record<string, unknown>).asOf : null;
      if (!(tickers[i] in out) && typeof asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asOf)) out[tickers[i]] = asOf;
    }
  }
  return out;
}

/**
 * Own-request mode: the order of the requests, oldest refresh first (dividendRefreshDates; a fund without a date before every
 * dated one), equal dates in row order. A budget cut then leaves the most recently refreshed funds for the next run, so every
 * fund is reached within a few runs (review EB3: "dividend keys null first" put the non-paying funds in front of every run
 * and Goldman-Sachs read the same 77 of 200 funds run after run)
 */
export function dividendQueueOrder(tickers: string[], refreshed: Record<string, string>): number[] {
  const order: number[] = [];
  for (let i = 0; i < tickers.length; i += 1) order.push(i);
  const dateOf = (i: number): string => (Object.prototype.hasOwnProperty.call(refreshed, tickers[i]) ? refreshed[tickers[i]] : '');
  order.sort((a, b) => {
    const da = dateOf(a), db = dateOf(b);
    return da < db ? -1 : da > db ? 1 : a - b;
  });
  return order;
}

/**
 * The indicated yield in % (review B-20, 2026-12-24): the yearly regular payments per share (`dividendRate`) / the last close, both
 * from the same split adjusted Yahoo history, so one special or old payment is never multiplied by a frequency. A yearly payer
 * whose newest payment is not in that history yet (no rate, or a `held` one of dividendHeldAsOf): the brand's own latest payment,
 * as paid. Null without a close, without a payment in the 12 months before `feedDay` (the newest bar of the feed) or when the
 * fund's own last bar is older than that
 */
export function dividendIndicatedYield(row: Record<string, unknown>, feedDay: string, held?: boolean): number | null {
  const metrics = (row.metrics && typeof row.metrics === 'object' ? row.metrics : {}) as Record<string, unknown>;
  const close = metrics.range52wClose, asOf = calendarIso(metrics.range52wAsOf);
  if (typeof close !== 'number' || !Number.isFinite(close) || close <= 0 || !calendarIso(feedDay)) return null;
  const from = dividendMinusMonths(feedDay, 12);
  if (asOf && asOf <= from) return null;
  let rate = typeof metrics.dividendRate === 'number' && metrics.dividendRate > 0 ? metrics.dividendRate : null;
  const own = row.distributions && typeof row.distributions === 'object' ? row.distributions as Record<string, unknown> : null;
  if ((rate === null || held) && own &&/^(annual|yearly)/i.test(String(own.frequency || ''))) {
    const date = calendarIso(own.exDate), amount = Number(String(own.dividend === null || own.dividend === undefined ? '' : own.dividend).replace(/[$,\s]/g, ''));
    if (date && date > from && Number.isFinite(amount) && amount > 0) rate = amount;
  }
  return rate === null ? null : dividendRoundTo((rate / close) * 100, 2);
}

/** What stands behind an indicated yield; it starts with "indicated", which the brands map to the code of the basis */
export function dividendIndicatedKind(value: number | null): string {
  return value === null ? 'indicated yield not computable: no regular distribution in the last 12 months of the price history'
    : 'indicated yield computed by the updater: regular distributions of a year / last close (special and old distributions left out)';
}

/**
 * Puts the indicated yield into one published object (an index row, its `metrics`, a meta.json or its `yields`): the figure under
 * each name the brands use, its text, code and kind. Only a number is replaced. `official`: the fund has an official yield, so
 * only the separate indicated figure (ProShares, VanEck, SPDR) changes
 */
export function dividendSetIndicated(target: unknown, value: number | null, official: boolean): void {
  if (!target || typeof target !== 'object') return;
  const item = target as Record<string, unknown>;
  const before = item.dividendYield, effective = item.effectiveYield;
  const names = official ? ['indicatedYield', 'indicatedDividendYield'] : ['indicatedYield', 'indicatedDividendYield', 'dividendYield', 'effectiveYield'];
  // SP-Funds and WisdomTree publish the same figure as distributionRate
  if (!official && typeof before === 'number' && item.distributionRate === before) item.distributionRate = value;
  for (let i = 0; i < names.length; i += 1) {
    if (typeof item[names[i]] !== 'number') continue;
    item[names[i]] = value;
    if (`${names[i]}Text` in item) item[`${names[i]}Text`] = value === null ? '—' : `${value.toFixed(2)}%`;
  }
  if (official) return;
  if (typeof before === 'number') {
    if (typeof item.dividendYieldKind === 'string') item.dividendYieldKind = dividendIndicatedKind(value);
    if (typeof item.dividendYieldBasisText === 'string') item.dividendYieldBasisText = dividendIndicatedKind(value);
  }
  if (typeof effective === 'number' && typeof item.effectiveYieldBasis === 'string') item.effectiveYieldBasis = dividendIndicatedKind(value);
  if (value !== null) return;
  const codes = ['dividendYieldBasis', 'dividendYieldSource', 'effectiveYieldBasisCode'];
  for (let i = 0; i < codes.length; i += 1) if (item[codes[i]] === 'indicated') item[codes[i]] = null;
  const flags = ['dividendYieldComputed', 'effectiveYieldComputed'];
  for (let i = 0; i < flags.length; i += 1) if (item[flags[i]] === true) item[flags[i]] = false;
}

/**
 * Fresh meta.json objects that dividendHeldMeta kept back from the fund loop's write, by file URL; dividendWriteIndicated uses them
 * up. Kept on the function itself: a top-level const would not exist yet while the `await main()` above this block runs
 */
function dividendHeld(): Record<string, Record<string, unknown>> {
  const store = dividendHeld as unknown as { files?: Record<string, Record<string, unknown>> };
  if (!store.files) store.files = {};
  return store.files;
}

/** Sorted JSON of a meta.json without its time stamps: equal texts mean the same published content */
function dividendMetaText(value: unknown): string {
  return JSON.stringify(value, (key, item) => {
    if (key === 'generatedAt' || key === 'catalogReadAt' || key === 'savedAt') return undefined;
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const sorted: Record<string, unknown> = {}, names = Object.keys(item).sort();
    for (let i = 0; i < names.length; i += 1) sorted[names[i]] = (item as Record<string, unknown>)[names[i]];
    return sorted;
  });
}

/** The indicated figure in every part of a meta.json that can carry it */
function dividendSetMeta(meta: Record<string, unknown>, value: number | null, official: boolean): void {
  dividendSetIndicated(meta, value, official);
  dividendSetIndicated(meta.yields, value, official);
  dividendSetIndicated(meta.metrics, value, official);
}

/**
 * Wraps the meta in the fund loop's write: `writeIfChanged(file, await dividendHeldMeta(file, meta))`. The loop knows only its own
 * indicated figure, withDividends puts the final one in later; without this every run would write the file twice and give an
 * unchanged fund a new time stamp. When the published file differs from `meta` in that figure alone, the published content is
 * returned (nothing to write) and `meta` waits for dividendWriteIndicated, which writes it if the final figure moved
 */
export async function dividendHeldMeta<T>(file: URL | string, meta: T): Promise<T> {
  const fs = await import('node:fs/promises');
  const { pathToFileURL } = await import('node:url');
  const url = file instanceof URL ? file : pathToFileURL(file);
  delete dividendHeld()[url.href];
  let published: Record<string, unknown> | null = null;
  try { published = JSON.parse(await fs.readFile(url, 'utf8')); } catch (_) { published = null; }
  if (!published || typeof published !== 'object' || Array.isArray(published)) return meta;
  const text = dividendMetaText(published);
  if (dividendMetaText(meta) === text) return meta;
  const parts = [published.yields, published.metrics, published];
  const names = ['indicatedYield', 'indicatedDividendYield', 'dividendYield', 'effectiveYield'];
  for (let n = 0; n < names.length; n += 1) {
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i] as Record<string, unknown> | null | undefined;
      if (!part || typeof part !== 'object' || !(names[n] in part)) continue;
      const value = part[names[n]];
      if (value !== null && typeof value !== 'number') continue;
      for (let k = 0; k < 2; k += 1) {
        const settled = JSON.parse(JSON.stringify(meta)) as Record<string, unknown>;
        dividendSetMeta(settled, value, k === 1);
        if (dividendMetaText(settled) !== text) continue;
        dividendHeld()[url.href] = JSON.parse(JSON.stringify(meta)) as Record<string, unknown>;
        return published as unknown as T;
      }
    }
  }
  return meta;
}

/**
 * The same figure in the fund's published meta.json (`dataFile` under `feedRoot`), which the fund loop wrote before the rate was
 * known, or the meta that dividendHeldMeta kept back. The file keeps its indent and is written only when its content changes; a
 * missing or broken file is left alone
 */
export async function dividendWriteIndicated(feedRoot: URL | string, dataFile: string, value: number | null, official: boolean): Promise<boolean> {
  const fs = await import('node:fs/promises');
  const { pathToFileURL } = await import('node:url');
  const root = feedRoot instanceof URL ? new URL(feedRoot.href.replace(/\/?$/, '/')) : new URL(pathToFileURL(String(feedRoot).replace(/\/?$/, '/')).href);
  const file = new URL(dataFile, root);
  const text = await fs.readFile(file, 'utf8').catch(() => '');
  let meta: Record<string, unknown> | null = null;
  try { meta = text ? JSON.parse(text) : null; } catch (_) { meta = null; }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return false;
  const held = dividendHeld()[file.href];
  delete dividendHeld()[file.href];
  const published = held ? dividendMetaText(meta) : '';
  if (held) meta = held;
  dividendSetMeta(meta, value, official);
  if (held && dividendMetaText(meta) === published) return false;
  const indent = /^\{\r?\n( +)/.exec(text);
  const next = JSON.stringify(meta, null, indent ? indent[1].length : 0) + (text.slice(-1) === '\n' ? '\n' : '');
  if (next === text) return false;
  const temporary = new URL(`${file.href}.tmp-${process.pid}`);
  await fs.writeFile(temporary, next);
  await fs.rename(temporary, file);
  return true;
}

export type DividendsOptions = {
  /** Tap mode: `dividendsTap(...).seen` of the swing request */
  charts?: Record<string, DividendsChart | null>;
  /** Own-request mode: GETs swingChartUrl(ticker) through the brand's own Yahoo fetch, returns the body text or parsed JSON */
  fetchChart?: (url: string, ticker: string) => Promise<unknown>;
  /** Own-request mode: the funds this run updated; always pass it (`[]` under SKIP_YAHOO) */
  tickers?: string[] | null;
  /** The previously published index rows: a fund that is not recomputed keeps their dividend keys */
  previous?: unknown[] | null;
  /** Own-request mode: parallel chart requests, default 4 */
  concurrency?: number;
  /** Own-request mode: time for all requests (tests); default the time left to `deadlineAt`, at least dividendMinBudgetMs() */
  budgetMs?: number;
  /** Own-request mode: epoch ms of the run's soft deadline; default process start + dividendSoftDeadlineMs() */
  deadlineAt?: number;
  /** One call per failed chart, for the brand's log */
  onError?: (ticker: string, error: unknown) => void;
  /** The budget line, printed whenever the budget leaves funds unread (default console.warn: visible without VERBOSE) */
  log?: (line: string) => void;
};

/**
 * The index rows with the eight dividend keys in every `metrics`, after the swing keys and before `returnsBasis` and
 * `performanceAsOf`. Wired once: `withDividends(feedRoot, await withSwing(...), options)`.
 * - Tap mode (`charts`): a fund with a complete chart gets fresh keys, an incomplete chart is reported and keeps the published keys
 * - Own-request mode (`fetchChart`): one swingChartUrl request per fund of `tickers`, oldest refresh first (dividendQueueOrder over
 *   the published ranges.json and candles.json of `feedRoot`), until the soft deadline (`deadlineAt`, at least dividendMinBudgetMs());
 *   funds left unread keep their published keys and are named in one `[ dividend  ]` budget line through `log`
 * - A fund whose dividendYieldBasis is `indicated` gets dividendIndicatedYield in the row and in its meta.json
 * - A failed source never changes a published fund (`previous`, else the row's own keys); a row without `dataFile` gets
 *   dividendsEmpty(); a row without a `metrics` object is left as it is
 */
export async function withDividends<T>(feedRoot: URL | string, funds: T[], options?: DividendsOptions): Promise<T[]> {
  const opts: DividendsOptions = options || {};
  const list = Array.isArray(funds) ? funds : [];
  const rows = list.map((fund) => fund as unknown as Record<string, unknown>);
  const keys = Object.keys(dividendsEmpty());
  const tickerOf = (row: unknown): string => (row && typeof row === 'object' && typeof (row as Record<string, unknown>).ticker === 'string' ? String((row as Record<string, unknown>).ticker) : '');
  const hasData = (row: Record<string, unknown>): boolean => !!row && typeof row === 'object' && !!row.metrics && typeof row.metrics === 'object' && typeof row.dataFile === 'string' && row.dataFile !== '';
  const core = dividendCoreKeys();
  // published = the six keys of 2026-11-14 present; paymentsPerYear and payFrequency are null until a fresh chart fills them
  const own = (row: unknown): DividendRow | null => {
    const metrics = row && typeof row === 'object' ? (row as Record<string, unknown>).metrics : null;
    if (!metrics || typeof metrics !== 'object') return null;
    for (let k = 0; k < core.length; k += 1) if (!(core[k] in (metrics as Record<string, unknown>))) return null;
    const out = dividendsEmpty() as unknown as Record<string, unknown>;
    for (let k = 0; k < keys.length; k += 1) {
      if (keys[k] in (metrics as Record<string, unknown>)) out[keys[k]] = (metrics as Record<string, unknown>)[keys[k]];
    }
    return out as unknown as DividendRow;
  };
  const before: Record<string, unknown> = {};
  const previous = Array.isArray(opts.previous) ? opts.previous : [];
  for (let i = 0; i < previous.length; i += 1) if (tickerOf(previous[i])) before[tickerOf(previous[i])] = previous[i];
  const published = (row: Record<string, unknown>): DividendRow => own(before[tickerOf(row)]) || own(row) || dividendsEmpty();
  const computed: Array<DividendRow | null> = rows.map(() => null);
  const held: boolean[] = [];
  const isHeld = (chart: DividendsChart): boolean => dividendHeldAsOf(chart.events, chart.asOf, chart.firstDay) !== chart.asOf;
  const report = (ticker: string, error: unknown): void => { if (opts.onError) opts.onError(ticker, error); };
  if (opts.charts && typeof opts.charts === 'object') {
    const charts = opts.charts;
    for (let i = 0; i < rows.length; i += 1) {
      if (!hasData(rows[i])) continue;
      const ticker = tickerOf(rows[i]);
      if (!Object.prototype.hasOwnProperty.call(charts, ticker)) continue;
      const chart = charts[ticker];
      if (chart) { computed[i] = dividendRow(dividendListedChart(chart, rows[i])); held[i] = isHeld(chart); }
      else report(ticker, new Error('Yahoo chart is not a complete daily history'));
    }
  } else if (opts.fetchChart) {
    const fetchChart = opts.fetchChart;
    const wanted = Array.isArray(opts.tickers) ? opts.tickers.map((t) => String(t)) : null;
    const picked: number[] = [];
    for (let i = 0; i < rows.length; i += 1) if (hasData(rows[i]) && !(wanted && wanted.indexOf(tickerOf(rows[i])) < 0)) picked.push(i);
    const refreshed = await dividendRefreshDates(feedRoot);
    const queue = dividendQueueOrder(picked.map((i) => tickerOf(rows[i])), refreshed).map((k) => picked[k]);
    const started = Date.now();
    const deadlineAt = opts.deadlineAt !== undefined && Number.isFinite(Number(opts.deadlineAt)) ? Number(opts.deadlineAt) : started - process.uptime() * 1000 + dividendSoftDeadlineMs();
    const budget = opts.budgetMs !== undefined && Number.isFinite(Number(opts.budgetMs)) ? Math.max(0, Number(opts.budgetMs)) : Math.max(dividendMinBudgetMs(), deadlineAt - started);
    let next = 0, spent = false;
    const worker = async (): Promise<void> => {
      while (next < queue.length) {
        if (Date.now() - started >= budget) { spent = true; return; }
        const index = queue[next];
        next += 1;
        const ticker = tickerOf(rows[index]);
        try {
          const chart = dividendsFromChart(await fetchChart(swingChartUrl(ticker), ticker));
          if (!chart) throw new Error('Yahoo chart is not a complete daily history');
          computed[index] = dividendRow(dividendListedChart(chart, rows[index]));
          held[index] = isHeld(chart);
        } catch (error) {
          report(ticker, error);
        }
      }
    };
    const lanes = Math.max(1, Math.min(queue.length || 1, Math.floor(Number(opts.concurrency) || 4)));
    const workers: Array<Promise<void>> = [];
    for (let i = 0; i < lanes; i += 1) workers.push(worker());
    await Promise.all(workers);
    if (spent) {
      const left = queue.slice(next).map((i) => tickerOf(rows[i]));
      const line = `[ ${'dividend'.padEnd(9)} ] budget of ${Math.round(budget / 1000)} s reached: ${left.length} of ${queue.length} funds not read this run (oldest refresh first next run), their published dividend metrics and chart data kept: ${left.slice(0, 10).join(', ')}${left.length > 10 ? ` and ${left.length - 10} more` : ''}`;
      (opts.log || ((text: string) => console.warn(text)))(line);
    }
  }
  const out: T[] = [];
  let feedDay = '';
  for (let i = 0; i < rows.length; i += 1) {
    const bars = rows[i] && typeof rows[i] === 'object' ? rows[i].metrics as Record<string, unknown> | null : null;
    const day = bars && typeof bars === 'object' ? calendarIso(bars.range52wAsOf) : null;
    if (day && day > feedDay) feedDay = day;
  }
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || typeof row !== 'object' || !row.metrics || typeof row.metrics !== 'object') { out.push(list[i]); continue; }
    const values = (hasData(row) ? computed[i] || published(row) : dividendsEmpty()) as unknown as Record<string, unknown>;
    // the dividend keys go in front of returnsBasis and performanceAsOf, which stay the last two keys (metrics contract)
    const metrics: Record<string, unknown> = {}, old = row.metrics as Record<string, unknown>, tail = ['returnsBasis', 'performanceAsOf'];
    const oldKeys = Object.keys(old);
    for (let k = 0; k < oldKeys.length; k += 1) if (tail.indexOf(oldKeys[k]) < 0 && keys.indexOf(oldKeys[k]) < 0) metrics[oldKeys[k]] = old[oldKeys[k]];
    for (let k = 0; k < keys.length; k += 1) metrics[keys[k]] = values[keys[k]];
    for (let k = 0; k < tail.length; k += 1) if (tail[k] in old) metrics[tail[k]] = old[tail[k]];
    const done: Record<string, unknown> = { ...row, metrics };
    if (hasData(row)) {
      const official = metrics.dividendYieldBasis !== 'indicated';
      const indicated = dividendIndicatedYield(done, feedDay, held[i]);
      dividendSetIndicated(metrics, indicated, official);
      dividendSetIndicated(done, indicated, official);
      await dividendWriteIndicated(feedRoot, String(row.dataFile), indicated, official);
    }
    out.push(done as unknown as T);
  }
  return out;
}
// </dividends>

// <benchmark> shared block of .claude/tools/etfs/etf-std/benchmark.block.ts, applied by apply-block.ts: never edit it in one repo
// Fund against SPY and QQQ from the Yahoo daily chart the swing and dividends blocks already request (plan
// .claude/docs/open-items/etf-benchmark-screeners-plan.md, section 3.1): `close` (split adjusted) for price metrics,
// `adjclose` (dividend and split adjusted) for total-return metrics. Two benchmark requests per run, kept in memory.
// No top-level consts (the block sits after `await main()`), no wall clock in any formula: a rerun on the same answers
// gives the same values. Horizons start on the calendar date H years before the last bar (Feb 29 -> Feb 28); Stocks
// `priceReturns` steps back H × 365.25 days, so the two pick the same bar unless a bar sits on the day in between.
// `fromStart: false`: days on another price scale were cut off the start (onOneScale), so there is no return since inception.
export type BenchSeries = { dates: string[]; close: number[]; adj: number[]; fromStart?: boolean };

/** The 32 benchmark keys of an index row's `metrics`, in key order; a key left out means "keep the published value" */
export type BenchmarkRow = Record<string, number | string | null>;

/** { SPY, QQQ }: null for a benchmark whose chart failed this run */
export type Benchmarks = Record<string, BenchSeries | null>;

export function benchmarkTickers(): string[] {
  return ['SPY', 'QQQ'];
}

/** 'SPY' -> 'Spy', 'QQQ' -> 'Qqq': the key suffix of a benchmark */
export function benchmarkSuffix(ticker: string): string {
  const t = String(ticker).toUpperCase();
  return t.charAt(0) + t.slice(1).toLowerCase();
}

/** Horizons in years of perf, maxDrawdown and vs */
function benchHorizons(): number[] {
  return [1, 3, 5, 10];
}

/** The eleven keys of one benchmark, in key order */
function benchKeysOf(ticker: string): string[] {
  const b = benchmarkSuffix(ticker);
  return [`vs${b}1y`, `vs${b}3y`, `vs${b}5y`, `vs${b}10y`, `beta1y${b}`, `corr1y${b}`, `upCapture3y${b}`, `downCapture3y${b}`, `relStrength3m${b}`, `stressReturn${b}`, `stressBasis${b}`];
}

/** The 32 keys in key order: perf, perfSi, maxDrawdown, the eleven of SPY, the eleven of QQQ, benchmarkAsOf */
export function benchmarkKeys(): string[] {
  const out: string[] = [];
  const horizons = benchHorizons();
  for (let i = 0; i < horizons.length; i += 1) out.push(`perf${horizons[i]}y`);
  out.push('perfSi');
  for (let i = 0; i < horizons.length; i += 1) out.push(`maxDrawdown${horizons[i]}y`);
  const tickers = benchmarkTickers();
  for (let i = 0; i < tickers.length; i += 1) {
    const keys = benchKeysOf(tickers[i]);
    for (let k = 0; k < keys.length; k += 1) out.push(keys[k]);
  }
  out.push('benchmarkAsOf');
  return out;
}

/** 32 nulls: a catalog-only row and a fund without a chart carry this */
export function benchmarkEmpty(): BenchmarkRow {
  const out: BenchmarkRow = {};
  const keys = benchmarkKeys();
  for (let k = 0; k < keys.length; k += 1) out[keys[k]] = null;
  return out;
}

/** 2 decimals, null for a non-finite value, never -0 */
function benchRound(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  const r = Math.round(value * 100) / 100;
  return r === 0 ? 0 : r;
}

function benchPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function benchDayMs(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`);
}

/** The calendar date `years` before an ISO date, Feb 29 -> Feb 28 */
function benchYearsBack(iso: string, years: number): string {
  const year = String(Number(iso.slice(0, 4)) - years);
  const rest = iso.slice(4);
  return `${'0000'.slice(year.length)}${year}${rest === '-02-29' ? '-02-28' : rest}`;
}

/** Index of the last date on or before `iso`, -1 when every date is after it */
function benchOnOrBefore(dates: string[], iso: string): number {
  let lo = 0, hi = dates.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] <= iso) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}

/** start(H) on `dates` up to its last date: null when the series starts after the anchor or the bar is more than 7 days before it */
function benchStart(dates: string[], years: number): number | null {
  if (!dates.length) return null;
  const anchor = benchYearsBack(dates[dates.length - 1], years);
  if (dates[0] > anchor) return null;
  const i = benchOnOrBefore(dates, anchor);
  if (i < 0 || benchDayMs(anchor) - benchDayMs(dates[i]) > 7 * 86400000) return null;
  return i;
}

/**
 * The Yahoo daily chart answer (text or parsed JSON, swingChartUrl) as a close and adjusted-close series. Null (a failed
 * source) under the rules of dividendsFromChart: no result, bars other than daily, no finite `meta.firstTradeDate`, first bar
 * more than 31 days after it; and when `indicators.adjclose[0].adjclose` is missing or fewer than 2 bars have both closes
 * finite and positive. The date of a bar is the UTC day of its timestamp; a repeated day keeps the later bar. Only the days
 * on the price scale of the last close are kept (onOneScale), fewer than 2 of them are a failed source too
 */
export function benchSeriesFromChart(payload: unknown): BenchSeries | null {
  let json: unknown = payload;
  if (typeof payload === 'string') {
    try { json = JSON.parse(payload); } catch (_) { return null; }
  }
  const chart = json && typeof json === 'object' ? (json as { chart?: { result?: unknown } }).chart : undefined;
  const results = chart && Array.isArray(chart.result) ? chart.result : null;
  const result = results && results[0] && typeof results[0] === 'object' ? (results[0] as Record<string, unknown>) : null;
  if (!result) return null;
  const meta = result.meta && typeof result.meta === 'object' ? (result.meta as Record<string, unknown>) : {};
  if (typeof meta.dataGranularity === 'string' && meta.dataGranularity !== '1d') return null;
  const stamps = Array.isArray(result.timestamp) ? (result.timestamp as unknown[]) : [];
  let first = Infinity;
  for (let i = 0; i < stamps.length; i += 1) {
    const stamp = stamps[i];
    if (typeof stamp === 'number' && Number.isFinite(stamp) && stamp < first) first = stamp;
  }
  if (first === Infinity) return null;
  const listed = meta.firstTradeDate;
  if (typeof listed !== 'number' || !Number.isFinite(listed)) return null;
  if (first - listed > 31 * 86400) return null;
  const indicators = result.indicators && typeof result.indicators === 'object' ? (result.indicators as Record<string, unknown>) : {};
  const quotes = Array.isArray(indicators.quote) ? (indicators.quote as unknown[]) : [];
  const quote = quotes[0] && typeof quotes[0] === 'object' ? (quotes[0] as Record<string, unknown>) : {};
  const adjusted = Array.isArray(indicators.adjclose) ? (indicators.adjclose as unknown[]) : [];
  const adjBlock = adjusted[0] && typeof adjusted[0] === 'object' ? (adjusted[0] as Record<string, unknown>) : {};
  if (!Array.isArray(adjBlock.adjclose)) return null;
  const adjs = adjBlock.adjclose as unknown[];
  const closes = Array.isArray(quote.close) ? (quote.close as unknown[]) : [];
  const out: BenchSeries = { dates: [], close: [], adj: [] };
  for (let i = 0; i < stamps.length; i += 1) {
    const stamp = stamps[i], close = closes[i], adj = adjs[i];
    if (typeof stamp !== 'number' || !Number.isFinite(stamp) || !benchPositive(close) || !benchPositive(adj)) continue;
    const date = new Date(stamp * 1000).toISOString().slice(0, 10);
    const n = out.dates.length;
    if (n && out.dates[n - 1] === date) { out.close[n - 1] = close; out.adj[n - 1] = adj; continue; }
    if (n && out.dates[n - 1] > date) continue; // out of order: never rewrite the past
    out.dates.push(date); out.close.push(close); out.adj.push(adj);
  }
  const days = out.dates.map((date, i) => ({ date, close: out.close[i], adj: out.adj[i] }));
  const kept = onOneScale(days);
  if (kept.length < 2) return null;
  if (kept.length === days.length) return out;
  const cut: BenchSeries = { dates: kept.map((day) => day.date), close: kept.map((day) => day.close), adj: kept.map((day) => day.adj) };
  if (!scaleReachesStart(days, kept)) cut.fromStart = false;
  return cut;
}

/** The dates present in both series, with both closes of each */
function benchCommon(fund: BenchSeries, bench: BenchSeries): { dates: string[]; fc: number[]; fa: number[]; bc: number[]; ba: number[] } {
  const at: Record<string, number> = {};
  for (let i = 0; i < bench.dates.length; i += 1) at[bench.dates[i]] = i;
  const out = { dates: [] as string[], fc: [] as number[], fa: [] as number[], bc: [] as number[], ba: [] as number[] };
  for (let i = 0; i < fund.dates.length; i += 1) {
    const k = at[fund.dates[i]];
    if (k === undefined) continue;
    out.dates.push(fund.dates[i]); out.fc.push(fund.close[i]); out.fa.push(fund.adj[i]); out.bc.push(bench.close[k]); out.ba.push(bench.adj[k]);
  }
  return out;
}

/**
 * The benchmark's latest fall of 10% or more on its closes inside the last 5 years up to its last bar: the running peak
 * starts as the highest close of the whole series up to the window start, an episode runs from a peak to the lowest close
 * before the close gets back to that peak (or the series ends); the one with the latest trough wins. Null when none
 */
export function benchmarkStress(bench: BenchSeries): { peak: string; trough: string; fall: number } | null {
  const c = bench.close, d = bench.dates;
  if (d.length < 2) return null;
  let from = benchOnOrBefore(d, benchYearsBack(d[d.length - 1], 5));
  if (from < 0) from = 0;
  let peak = 0;
  for (let i = 0; i <= from; i += 1) if (c[i] >= c[peak]) peak = i;
  let best: { p: number; t: number } | null = null, cur: { p: number; t: number } | null = null;
  for (let i = from; i < d.length; i += 1) {
    if (c[i] >= c[peak]) {
      if (cur && c[cur.t] / c[cur.p] - 1 <= -0.1) best = cur;
      peak = i; cur = null;
      continue;
    }
    if (!cur || c[i] < c[cur.t]) cur = { p: peak, t: i };
  }
  if (cur && c[cur.t] / c[cur.p] - 1 <= -0.1) best = cur;
  return best ? { peak: d[best.p], trough: d[best.t], fall: (c[best.t] / c[best.p] - 1) * 100 } : null;
}

/** pow(product of (1 + r), 1 / n) - 1 of the fund over the benchmark's, × 100; null below 6 months or a flat benchmark */
function benchCapture(fund: number, bench: number, months: number): number | null {
  if (months < 6) return null;
  const b = Math.pow(bench, 1 / months) - 1;
  return b === 0 ? null : benchRound(((Math.pow(fund, 1 / months) - 1) / b) * 100);
}

/** The eleven keys of one benchmark plus the asOf of the common series (empty object for a stale fund chart) */
function benchAgainst(fund: BenchSeries, bench: BenchSeries, ticker: string): { values: BenchmarkRow; asOf: string | null } {
  const keys = benchKeysOf(ticker);
  const values: BenchmarkRow = {};
  const fundEnd = fund.dates[fund.dates.length - 1], benchEnd = bench.dates[bench.dates.length - 1];
  // a fund chart more than 7 days older than the benchmark's: stale, its keys keep the published values
  if (benchDayMs(benchEnd) - benchDayMs(fundEnd) > 7 * 86400000) return { values, asOf: null };
  for (let k = 0; k < keys.length; k += 1) values[keys[k]] = null;
  const m = benchCommon(fund, bench);
  const n = m.dates.length;
  if (n < 2) return { values, asOf: n ? m.dates[n - 1] : null };
  const e = n - 1;
  const horizons = benchHorizons();
  for (let h = 0; h < horizons.length; h += 1) {
    const years = horizons[h];
    const s = fund.dates[0] > benchYearsBack(m.dates[e], years) ? null : benchStart(m.dates, years);
    if (s === null) continue;
    const growth = (x: number[]): number => (Math.pow(x[e] / x[s], 1 / years) - 1) * 100;
    values[keys[h]] = benchRound(growth(m.fa) - growth(m.ba));
  }
  // beta and correlation of daily log returns of adjclose over the last 252 returns
  if (n >= 253) {
    const x: number[] = [], y: number[] = [];
    for (let i = n - 252; i < n; i += 1) { x.push(Math.log(m.ba[i] / m.ba[i - 1])); y.push(Math.log(m.fa[i] / m.fa[i - 1])); }
    let mx = 0, my = 0;
    for (let i = 0; i < x.length; i += 1) { mx += x[i]; my += y[i]; }
    mx /= x.length; my /= y.length;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < x.length; i += 1) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) * (x[i] - mx); syy += (y[i] - my) * (y[i] - my); }
    if (sxx > 0) {
      values[keys[4]] = benchRound(sxy / sxx);
      if (syy > 0) values[keys[5]] = benchRound(sxy / Math.sqrt(sxx * syy));
    }
  }
  // up and down capture over the last 36 complete calendar months (month ends = last common bar of each month)
  const lastMonth = m.dates[e].slice(0, 7);
  const ends: number[] = [];
  for (let i = 0; i < e; i += 1) {
    if (m.dates[i].slice(0, 7) === lastMonth) break;
    if (m.dates[i + 1].slice(0, 7) !== m.dates[i].slice(0, 7)) ends.push(i);
  }
  if (ends.length >= 37) {
    const used = ends.slice(ends.length - 37);
    let fu = 1, bu = 1, nu = 0, fd = 1, bd = 1, nd = 0;
    for (let k = 1; k < used.length; k += 1) {
      const fr = m.fa[used[k]] / m.fa[used[k - 1]], br = m.ba[used[k]] / m.ba[used[k - 1]];
      if (br > 1) { fu *= fr; bu *= br; nu += 1; } else if (br < 1) { fd *= fr; bd *= br; nd += 1; }
    }
    values[keys[6]] = benchCapture(fu, bu, nu);
    values[keys[7]] = benchCapture(fd, bd, nd);
  }
  // relative strength: 63-bar price change of the fund minus the benchmark's, on the common series
  if (n >= 64) values[keys[8]] = benchRound((m.fc[e] / m.fc[e - 63] - m.bc[e] / m.bc[e - 63]) * 100);
  // the fund in the benchmark's latest 10% fall: total return from the peak date to the trough date
  const stress = benchmarkStress(bench);
  if (stress) {
    const p = benchOnOrBefore(fund.dates, stress.peak), t = benchOnOrBefore(fund.dates, stress.trough);
    if (p >= 0 && t >= 0 && fund.dates[p] === stress.peak && fund.dates[t] === stress.trough) {
      values[keys[9]] = benchRound((fund.adj[t] / fund.adj[p] - 1) * 100);
      values[keys[10]] = `${String(ticker).toUpperCase()} ${Math.round(stress.fall)}% ${stress.peak} to ${stress.trough}`;
    }
  }
  return { values, asOf: m.dates[e] };
}

/**
 * The 32 keys of one fund: perf (price, `close`), perfSi, maxDrawdown (total return, `adj`), then per benchmark vs, beta,
 * correlation, captures, relative strength and the stress pair, then benchmarkAsOf. `null`, never 0, where a rule says so;
 * the keys of a benchmark that is null in `benchmarks` (failed chart) or of a stale fund chart are left out (keep published)
 */
export function benchmarkRow(fund: BenchSeries, benchmarks: Benchmarks): BenchmarkRow {
  const all: BenchmarkRow = {};
  const d = fund.dates, end = d.length - 1;
  const horizons = benchHorizons();
  for (let h = 0; h < horizons.length; h += 1) {
    const s = end >= 0 ? benchStart(d, horizons[h]) : null;
    all[`perf${horizons[h]}y`] = s === null ? null : benchRound((fund.close[end] / fund.close[s] - 1) * 100);
    let dd: number | null = null;
    if (s !== null) {
      let peak = 0, low = 0;
      for (let i = s; i <= end; i += 1) {
        if (fund.adj[i] > peak) peak = fund.adj[i];
        const fall = fund.adj[i] / peak - 1;
        if (fall < low) low = fall;
      }
      dd = benchRound(low * 100);
    }
    all[`maxDrawdown${horizons[h]}y`] = dd;
  }
  all.perfSi = d.length >= 253 && fund.fromStart !== false ? benchRound((fund.close[end] / fund.close[0] - 1) * 100) : null;
  let asOf: string | null = null;
  const tickers = benchmarkTickers();
  for (let i = 0; i < tickers.length; i += 1) {
    const bench = benchmarks ? benchmarks[tickers[i]] : null;
    if (!bench || !bench.dates || bench.dates.length < 2 || end < 0) continue;
    const against = benchAgainst(fund, bench, tickers[i]);
    const keys = benchKeysOf(tickers[i]);
    for (let k = 0; k < keys.length; k += 1) if (keys[k] in against.values) all[keys[k]] = against.values[keys[k]];
    if (asOf === null && against.asOf) asOf = against.asOf;
  }
  all.benchmarkAsOf = asOf || (end >= 0 ? d[end] : null);
  const out: BenchmarkRow = {};
  const keys = benchmarkKeys();
  for (let k = 0; k < keys.length; k += 1) if (keys[k] in all) out[keys[k]] = all[keys[k]];
  return out;
}

/**
 * The SPY and QQQ daily charts through the brand's own Yahoo fetch, once per run and before any fund chart. A failed or
 * incomplete chart is null (its eleven keys keep the published values for every fund) and is reported once
 */
export async function benchmarkLoad(fetchChart: (url: string, ticker: string) => Promise<unknown>, onError?: (ticker: string, error: unknown) => void): Promise<Benchmarks> {
  const out: Benchmarks = {};
  const tickers = benchmarkTickers();
  for (let i = 0; i < tickers.length; i += 1) {
    const ticker = tickers[i];
    try {
      const series = benchSeriesFromChart(await fetchChart(swingChartUrl(ticker), ticker));
      if (!series) throw new Error('Yahoo chart is not a complete daily history with adjusted closes');
      out[ticker] = series;
    } catch (error) {
      out[ticker] = null;
      if (onError) onError(ticker, error);
    }
  }
  return out;
}

/**
 * Wraps the fetch of the swing request (Yahoo-mode brands) or of the dividends request (history-mode brands): every answer
 * also fills `seen[ticker]` with the fund's 32 values (null for an incomplete chart), the payload goes back untouched; only
 * the values are kept, never the series; a rejected fetch stores nothing and rethrows
 */
export function benchmarkTap(fetchChart: (url: string, ticker: string) => Promise<unknown>, benchmarks: Benchmarks): { fetchChart: (url: string, ticker: string) => Promise<unknown>; seen: Record<string, BenchmarkRow | null> } {
  const seen: Record<string, BenchmarkRow | null> = {};
  return {
    seen,
    fetchChart: async (url: string, ticker: string): Promise<unknown> => {
      const payload = await fetchChart(url, ticker);
      const series = benchSeriesFromChart(payload);
      seen[ticker] = series ? benchmarkRow(series, benchmarks) : null;
      return payload;
    },
  };
}

export type BenchmarkOptions = {
  /** `benchmarkTap(...).seen`; `{}` under SKIP_YAHOO */
  rows?: Record<string, BenchmarkRow | null>;
  /** The previously published index rows: a fund without fresh values keeps their benchmark keys */
  previous?: unknown[] | null;
  /** One call per fund whose chart was incomplete, for the brand's log */
  onError?: (ticker: string, error: unknown) => void;
};

/**
 * The index rows with the 32 benchmark keys in every `metrics`, after the dividend keys and before `returnsBasis` and
 * `performanceAsOf`. Wired once: `withBenchmark(feedRoot, await withDividends(...), options)`.
 * - A fund in `rows` with values gets them key by key (a key left out keeps the published value); in `rows` with null is
 *   reported and keeps the published keys; absent keeps the published keys silently
 * - Published keys: `previous` (by ticker) first, else the row's own, else null; a row without `dataFile` gets
 *   benchmarkEmpty(); a row without a `metrics` object is left as it is
 */
export async function withBenchmark<T>(feedRoot: URL | string, funds: T[], options?: BenchmarkOptions): Promise<T[]> {
  const opts: BenchmarkOptions = options || {};
  const list = Array.isArray(funds) ? funds : [];
  const keys = benchmarkKeys();
  const tail = ['returnsBasis', 'performanceAsOf'];
  const tickerOf = (row: unknown): string => (row && typeof row === 'object' && typeof (row as Record<string, unknown>).ticker === 'string' ? String((row as Record<string, unknown>).ticker) : '');
  const metricsOf = (row: unknown): Record<string, unknown> | null => {
    const metrics = row && typeof row === 'object' ? (row as Record<string, unknown>).metrics : null;
    return metrics && typeof metrics === 'object' ? (metrics as Record<string, unknown>) : null;
  };
  const before: Record<string, unknown> = {};
  const previous = Array.isArray(opts.previous) ? opts.previous : [];
  for (let i = 0; i < previous.length; i += 1) if (tickerOf(previous[i])) before[tickerOf(previous[i])] = previous[i];
  const rows = opts.rows && typeof opts.rows === 'object' ? opts.rows : {};
  const out: T[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const row = list[i] as unknown as Record<string, unknown>;
    const old = metricsOf(row);
    if (!old) { out.push(list[i]); continue; }
    const values: Record<string, unknown> = benchmarkEmpty();
    if (typeof row.dataFile === 'string' && row.dataFile !== '') {
      const ticker = tickerOf(row);
      const earlier = metricsOf(before[ticker]);
      const published = earlier && keys.some((key) => key in earlier) ? earlier : old;
      for (let k = 0; k < keys.length; k += 1) if (keys[k] in published) values[keys[k]] = published[keys[k]];
      if (Object.prototype.hasOwnProperty.call(rows, ticker)) {
        const fresh = rows[ticker];
        if (fresh) {
          for (let k = 0; k < keys.length; k += 1) if (fresh[keys[k]] !== undefined) values[keys[k]] = fresh[keys[k]];
        } else if (opts.onError) {
          opts.onError(ticker, new Error('Yahoo chart is not a complete daily history with adjusted closes'));
        }
      }
    }
    // the benchmark keys go in front of returnsBasis and performanceAsOf, which stay the last two keys (metrics contract)
    const metrics: Record<string, unknown> = {};
    const oldKeys = Object.keys(old);
    for (let k = 0; k < oldKeys.length; k += 1) if (tail.indexOf(oldKeys[k]) < 0 && keys.indexOf(oldKeys[k]) < 0) metrics[oldKeys[k]] = old[oldKeys[k]];
    for (let k = 0; k < keys.length; k += 1) metrics[keys[k]] = values[keys[k]];
    for (let k = 0; k < tail.length; k += 1) if (tail[k] in old) metrics[tail[k]] = old[tail[k]];
    out.push({ ...row, metrics } as unknown as T);
  }
  return out;
}
// </benchmark>

// <price-ranges> shared block of .claude/tools/etfs/etf-std/price-ranges.block.ts, applied by apply-block.ts: never edit it in one repo
// `api/<feed>/ranges.json`: the lowest and highest daily close of nine windows (1W to 10Y) per fund, read by the accounts
// app (workspace pattern .claude/docs/patterns/price-ranges-feed, plan .claude/docs/plans/price-ranges.md section 7). The
// rules and the file text are those of Stocks scripts/metrics/ranges.ts; etf-std/blocks.test.ts runs both on the shared
// test vector and on one price set and expects identical output. Source: the split-adjusted `close` of the Yahoo daily
// chart the brand already requests (swing request in Yahoo-mode brands, dividends request in history-mode brands), read by
// a tap: no extra request. No top-level consts (the block sits after `await main()`), no wall clock in any range.

/** One symbol of ranges.json: the last bar, the first bar and low and high per window (null = history too short) */
export type PriceRangesEntry = { asOf: string; close: number; since: string; low: Array<number | null>; high: Array<number | null> };

/** Window names in file order; a reader finds a window by its name, never by its index */
export function priceRangeWindows(): string[] {
  return ['1W', '1M', '1Q', '6M', '1Y', '2Y', '3Y', '5Y', '10Y'];
}

/** First day of a window ending on `lastDate` (the day is inside): 1W = 7 days back, the others calendar months back, the day clipped to a shorter month */
export function priceRangeStart(lastDate: string, window: string): string {
  if (window === '1W') return new Date(Date.parse(`${lastDate}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10);
  const months: Record<string, number> = { '1M': 1, '1Q': 3, '6M': 6, '1Y': 12, '2Y': 24, '3Y': 36, '5Y': 60, '10Y': 120 };
  if (!(window in months)) throw new Error(`unknown price range window ${window}`);
  const y = Number(lastDate.slice(0, 4)), m = Number(lastDate.slice(5, 7)), d = Number(lastDate.slice(8, 10));
  const target = new Date(Date.UTC(y, m - 1 - months[window], 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

function priceRangesRound(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * The nine windows of one daily close series (any order; a repeated date keeps the last bar read, bars without an ISO date
 * or a finite positive close are dropped). A window is every bar on or after its start; it is covered only when the
 * history has a bar on or before the start, else null in low and high. Null under 2 bars
 */
export function priceRangesOf(days: Array<{ date: string; close: number }>): PriceRangesEntry | null {
  const byDate: Record<string, number> = {};
  const list = Array.isArray(days) ? days : [];
  for (let i = 0; i < list.length; i += 1) {
    const day = list[i];
    if (!day || typeof day.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) continue;
    if (typeof day.close !== 'number' || !Number.isFinite(day.close) || day.close <= 0) continue;
    byDate[day.date] = day.close;
  }
  const dates = Object.keys(byDate).sort();
  if (dates.length < 2) return null;
  const first = dates[0], last = dates[dates.length - 1];
  const low: Array<number | null> = [], high: Array<number | null> = [];
  const windows = priceRangeWindows();
  for (let w = 0; w < windows.length; w += 1) {
    const start = priceRangeStart(last, windows[w]);
    if (first > start) { low.push(null); high.push(null); continue; }
    let min = Infinity, max = -Infinity;
    for (let i = dates.length - 1; i >= 0 && dates[i] >= start; i -= 1) {
      const close = byDate[dates[i]];
      if (close < min) min = close;
      if (close > max) max = close;
    }
    low.push(priceRangesRound(min));
    high.push(priceRangesRound(max));
  }
  return { asOf: last, close: priceRangesRound(byDate[last]), since: first, low, high };
}

/**
 * Wraps the brand's Yahoo daily chart fetch (the swing request in Yahoo mode, the dividends request in history mode):
 * every answer also fills `seen[ticker]` with the fund's entry, null for an answer that is no daily series (weekly bars, no
 * result, not JSON, under 2 closes) or a truncated one (first bar more than 31 days after `meta.firstTradeDate` when the
 * answer has it). The payload goes back untouched; only the entry is kept, never the series; a rejected fetch stores
 * nothing and rethrows. Days on another price scale than the last close (onOneScale) are left out with one `[ scale     ]`
 * line (console.warn, visible without VERBOSE); `since` stays the first bar of the chart, a window before the change is null
 */
export function priceRangesTap(fetchChart: (url: string, ticker: string) => Promise<unknown>): { fetchChart: (url: string, ticker: string) => Promise<unknown>; seen: Record<string, PriceRangesEntry | null> } {
  const seen: Record<string, PriceRangesEntry | null> = {};
  return {
    seen,
    fetchChart: async (url: string, ticker: string): Promise<unknown> => {
      const payload = await fetchChart(url, ticker);
      const days = swingDaysFromChart(payload);
      const kept = days ? onOneScale(days) : [];
      let entry = days ? priceRangesOf(kept) : null;
      if (days && kept.length < days.length) {
        const gone = days.filter((day) => kept.indexOf(day) < 0);
        const bad = gone[gone.length - 1], after = kept.filter((day) => day.date > bad.date)[0];
        console.warn(`[ ${'scale'.padEnd(9)} ] ${ticker}: ${gone.length} days from ${gone[0].date} to ${bad.date} are on another price scale (${bad.close.toFixed(2)}, then ${after.close.toFixed(2)} on ${after.date}): left out of the metrics`);
        if (entry) entry.since = days[0].date;
      }
      if (entry) {
        let json: unknown = payload;
        if (typeof payload === 'string') {
          try { json = JSON.parse(payload); } catch (_) { json = null; }
        }
        const chart = json && typeof json === 'object' ? (json as { chart?: { result?: unknown } }).chart : undefined;
        const result = chart && Array.isArray(chart.result) && chart.result[0] && typeof chart.result[0] === 'object' ? (chart.result[0] as Record<string, unknown>) : {};
        const meta = result.meta && typeof result.meta === 'object' ? (result.meta as Record<string, unknown>) : {};
        const listed = meta.firstTradeDate;
        if (typeof listed === 'number' && Number.isFinite(listed) && Date.parse(`${entry.since}T00:00:00Z`) - listed * 1000 > 31 * 86400000) entry = null;
      }
      seen[ticker] = entry;
      return payload;
    },
  };
}

/** The file text of ranges.json: one top-level key per line, `ranges` with one symbol per line, a newline at the end */
export function priceRangesText(doc: Record<string, unknown>): string {
  const keys = Object.keys(doc);
  const lines: string[] = [];
  for (let k = 0; k < keys.length; k += 1) {
    const key = keys[k];
    if (key !== 'ranges') { lines.push(`${JSON.stringify(key)}: ${JSON.stringify(doc[key])}`); continue; }
    const ranges = doc.ranges && typeof doc.ranges === 'object' ? (doc.ranges as Record<string, unknown>) : {};
    const symbols = Object.keys(ranges).map((symbol) => `${JSON.stringify(symbol)}: ${JSON.stringify(ranges[symbol])}`);
    lines.push(symbols.length ? `"ranges": {\n${symbols.join(',\n')}\n}` : '"ranges": {}');
  }
  return `{\n${lines.join(',\n')}\n}\n`;
}

export type PriceRangesOptions = {
  /** `priceRangesTap(...).seen`; `{}` when no chart was read this run (SKIP_YAHOO, deadline) */
  rows?: Record<string, PriceRangesEntry | null>;
  /** One call per fund whose chart gave no usable series (or a truncated one), for the brand's log */
  onError?: (ticker: string, error: unknown) => void;
  /** Clock of `generatedAt` (tests) */
  now?: () => Date;
};

/**
 * Writes `<feedRoot>/ranges.json` (feedRoot = the folder of index.json) after the index rows are final. Entries: every
 * fund of `funds` with a `dataFile`, sorted by ticker; a fund with a fresh entry in `rows` gets it, a fund with null in
 * `rows`, with a fresh entry that starts more than 31 days after its published `since` (a truncated answer) or not in
 * `rows` keeps its published entry (the first two are reported); a fund that left the index or has no `dataFile` loses
 * it. The file is written atomically (tmp file plus rename) and only when its text changed with `generatedAt` left out;
 * no file is created while there is no entry. Returns true when it wrote
 */
export async function writePriceRanges(feedRoot: URL | string, funds: unknown[], options?: PriceRangesOptions): Promise<boolean> {
  const opts: PriceRangesOptions = options || {};
  const fs = await import('node:fs/promises');
  const { pathToFileURL } = await import('node:url');
  const root = feedRoot instanceof URL ? new URL(feedRoot.href.replace(/\/?$/, '/')) : new URL(pathToFileURL(String(feedRoot).replace(/\/?$/, '/')).href);
  const file = new URL('ranges.json', root);
  const text = await fs.readFile(file, 'utf8').catch(() => '');
  let published: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = text ? JSON.parse(text) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) published = parsed as Record<string, unknown>;
  } catch (_) { published = null; }
  const old = published && published.ranges && typeof published.ranges === 'object' && !Array.isArray(published.ranges) ? (published.ranges as Record<string, unknown>) : {};
  const rows = opts.rows && typeof opts.rows === 'object' ? opts.rows : {};
  const tickers: string[] = [];
  const list = Array.isArray(funds) ? funds : [];
  for (let i = 0; i < list.length; i += 1) {
    const row = list[i] as Record<string, unknown> | null;
    if (!row || typeof row !== 'object' || typeof row.ticker !== 'string' || !row.ticker || typeof row.dataFile !== 'string' || row.dataFile === '') continue;
    if (tickers.indexOf(row.ticker) < 0) tickers.push(row.ticker);
  }
  tickers.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const ranges: Record<string, unknown> = {};
  for (let i = 0; i < tickers.length; i += 1) {
    const ticker = tickers[i];
    const before = old[ticker] && typeof old[ticker] === 'object' ? (old[ticker] as Record<string, unknown>) : null;
    let entry: unknown = before;
    if (Object.prototype.hasOwnProperty.call(rows, ticker)) {
      const fresh = rows[ticker];
      const since = before && typeof before.since === 'string' ? Date.parse(`${before.since}T00:00:00Z`) : NaN;
      if (!fresh) {
        if (opts.onError) opts.onError(ticker, new Error('Yahoo chart is not a complete daily close series'));
      } else if (Number.isFinite(since) && Date.parse(`${fresh.since}T00:00:00Z`) - since > 31 * 86400000) {
        if (opts.onError) opts.onError(ticker, new Error(`Yahoo chart starts ${fresh.since}, after the published price ranges since ${String(before ? before.since : '')}`));
      } else {
        entry = fresh;
      }
    }
    if (entry) ranges[ticker] = entry;
  }
  const count = Object.keys(ranges).length;
  if (!published && !count) return false;
  const stamp = (opts.now ? opts.now() : new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const doc: Record<string, unknown> = {
    schemaVersion: 1, generatedAt: stamp, basis: 'Close', source: 'Yahoo Finance public chart API (split-adjusted daily close)',
    windows: priceRangeWindows(), counts: { symbols: count }, ranges,
  };
  const withoutStamp = (value: Record<string, unknown>): string => {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(value)) if (key !== 'generatedAt') copy[key] = value[key];
    return JSON.stringify(copy);
  };
  if (published && typeof published.generatedAt === 'string' && withoutStamp(published) === withoutStamp(doc)) doc.generatedAt = published.generatedAt;
  const next = priceRangesText(doc);
  if (next === text) return false;
  await fs.mkdir(root, { recursive: true });
  const tmp = new URL(`ranges.json.${process.pid}.tmp`, root);
  await fs.writeFile(tmp, next, 'utf8');
  await fs.rename(tmp, file);
  return true;
}
// </price-ranges>

// <candles> shared block of .claude/tools/etfs/etf-std/candles.block.ts, applied by apply-block.ts: never edit it in one repo
// `api/<feed>/candles.json`: the last three candles of D W M Q Y by daily closes and the highest close before the previous
// and before the current month per fund, read by the accounts app (workspace pattern .claude/docs/patterns/candles-feed,
// plan .claude/docs/plans/swing-low-screener-84a94096.md section 0). The rules and the file text are those of the pattern;
// etf-std/blocks.test.ts runs this block on the shared test vector of the pattern. Source: the split-adjusted `close` of
// the Yahoo daily chart the brand already requests (swing request in Yahoo-mode brands, dividends request in history-mode
// brands), read by a tap in front of the price ranges tap: no extra request. No top-level consts (the block sits after
// `await main()`), no wall clock in any candle: everything is counted from the date of the last bar.

/** One candle: [period start, lowest daily close, highest daily close, close of its last bar] */
export type CandlesCandle = [string, number, number, number];

/** One symbol of candles.json: the last bar, the first bar, three candles per timeframe (oldest first, null = no bars) and the ATH before the previous and the current month; `chartSince` is never published */
export type CandlesEntry = { asOf: string; close: number; since: string; D: Array<CandlesCandle | null>; W: Array<CandlesCandle | null>; M: Array<CandlesCandle | null>; Q: Array<CandlesCandle | null>; Y: Array<CandlesCandle | null>; ath: Array<[number, string] | null>; chartSince?: string };

/** Timeframe names in file order */
export function candleTimeframes(): string[] {
  return ['D', 'W', 'M', 'Q', 'Y'];
}

/** Start of the period that holds `date`: D the date, W its Monday, M the first of its month, Q of its quarter, Y January 1 */
export function candlePeriodStart(timeframe: string, date: string): string {
  if (timeframe === 'D') return date;
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)), d = Number(date.slice(8, 10));
  if (timeframe === 'W') {
    const at = Date.UTC(y, m - 1, d);
    return new Date(at - ((new Date(at).getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
  }
  if (timeframe === 'M') return new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
  if (timeframe === 'Q') return new Date(Date.UTC(y, Math.floor((m - 1) / 3) * 3, 1)).toISOString().slice(0, 10);
  if (timeframe === 'Y') return new Date(Date.UTC(y, 0, 1)).toISOString().slice(0, 10);
  throw new Error(`unknown candle timeframe ${timeframe}`);
}

/** The period start `periods` periods after (negative: before) a period start: W 7 days a period, M Q Y 1, 3, 12 calendar months */
export function candlePeriodShift(timeframe: string, start: string, periods: number): string {
  const y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7)), d = Number(start.slice(8, 10));
  if (timeframe === 'W') return new Date(Date.UTC(y, m - 1, d) + periods * 7 * 86400000).toISOString().slice(0, 10);
  const months: Record<string, number> = { M: 1, Q: 3, Y: 12 };
  if (!(timeframe in months)) throw new Error(`no period shift for candle timeframe ${timeframe}`);
  return new Date(Date.UTC(y, m - 1 + months[timeframe] * periods, 1)).toISOString().slice(0, 10);
}

function candlesRound(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * The candles of one daily close series (any order; a repeated date keeps the last bar read, bars without an ISO date or
 * a finite positive close are dropped). D: the last three bars; W M Q Y: the period of the last bar, the one before it and
 * one more back, each holding every bar with start <= date < the next period start (null when it has none). ath: the
 * highest close before the previous and before the current month (the earliest date of equal closes; null when no bar is
 * that old). Null under 2 bars
 */
export function candlesOf(days: Array<{ date: string; close: number }>): CandlesEntry | null {
  const byDate: Record<string, number> = {};
  const list = Array.isArray(days) ? days : [];
  for (let i = 0; i < list.length; i += 1) {
    const day = list[i];
    if (!day || typeof day.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) continue;
    if (typeof day.close !== 'number' || !Number.isFinite(day.close) || day.close <= 0) continue;
    byDate[day.date] = day.close;
  }
  const dates = Object.keys(byDate).sort();
  if (dates.length < 2) return null;
  const first = dates[0], last = dates[dates.length - 1];
  const daily: Array<CandlesCandle | null> = [];
  for (let k = 3; k >= 1; k -= 1) {
    const i = dates.length - k;
    if (i < 0) { daily.push(null); continue; }
    const close = candlesRound(byDate[dates[i]]);
    daily.push([dates[i], close, close, close]);
  }
  const periods: Record<string, Array<CandlesCandle | null>> = {};
  const timeframes = ['W', 'M', 'Q', 'Y'];
  for (let t = 0; t < timeframes.length; t += 1) {
    const timeframe = timeframes[t];
    const current = candlePeriodStart(timeframe, last);
    const candles: Array<CandlesCandle | null> = [];
    for (let back = 2; back >= 0; back -= 1) {
      const start = candlePeriodShift(timeframe, current, -back);
      const next = candlePeriodShift(timeframe, current, 1 - back);
      let min = Infinity, max = -Infinity, close = 0, found = false;
      for (let i = 0; i < dates.length; i += 1) {
        if (dates[i] < start) continue;
        if (dates[i] >= next) break;
        const value = byDate[dates[i]];
        if (value < min) min = value;
        if (value > max) max = value;
        close = value;
        found = true;
      }
      candles.push(found ? [start, candlesRound(min), candlesRound(max), candlesRound(close)] : null);
    }
    periods[timeframe] = candles;
  }
  const month = candlePeriodStart('M', last);
  const ath: Array<[number, string] | null> = [];
  const limits = [candlePeriodShift('M', month, -1), month];
  for (let a = 0; a < limits.length; a += 1) {
    let best: [number, string] | null = null;
    for (let i = 0; i < dates.length && dates[i] < limits[a]; i += 1) {
      if (!best || byDate[dates[i]] > best[0]) best = [byDate[dates[i]], dates[i]];
    }
    ath.push(best ? [candlesRound(best[0]), best[1]] : null);
  }
  return { asOf: last, close: candlesRound(byDate[last]), since: first, D: daily, W: periods.W, M: periods.M, Q: periods.Q, Y: periods.Y, ath };
}

/**
 * Wraps the brand's Yahoo daily chart fetch (the swing request in Yahoo mode, the dividends request in history mode):
 * every answer also fills `seen[ticker]` with the fund's entry, null for an answer that is no daily series (weekly bars, no
 * result, not JSON, under 2 closes) or a truncated one (first bar more than 31 days after `meta.firstTradeDate` when the
 * answer has it). The payload goes back untouched; only the entry is kept, never the series; a rejected fetch stores
 * nothing and rethrows. Days on another price scale than the last close are left out (onOneScale), `chartSince`
 * then holds the first bar of the chart
 */
export function candlesTap(fetchChart: (url: string, ticker: string) => Promise<unknown>): { fetchChart: (url: string, ticker: string) => Promise<unknown>; seen: Record<string, CandlesEntry | null> } {
  const seen: Record<string, CandlesEntry | null> = {};
  return {
    seen,
    fetchChart: async (url: string, ticker: string): Promise<unknown> => {
      const payload = await fetchChart(url, ticker);
      const days = swingDaysFromChart(payload);
      let entry = days ? candlesOf(onOneScale(days)) : null;
      if (entry && days && entry.since > days[0].date) entry.chartSince = days[0].date;
      if (entry) {
        let json: unknown = payload;
        if (typeof payload === 'string') {
          try { json = JSON.parse(payload); } catch (_) { json = null; }
        }
        const chart = json && typeof json === 'object' ? (json as { chart?: { result?: unknown } }).chart : undefined;
        const result = chart && Array.isArray(chart.result) && chart.result[0] && typeof chart.result[0] === 'object' ? (chart.result[0] as Record<string, unknown>) : {};
        const meta = result.meta && typeof result.meta === 'object' ? (result.meta as Record<string, unknown>) : {};
        const listed = meta.firstTradeDate;
        if (typeof listed === 'number' && Number.isFinite(listed) && Date.parse(`${entry.chartSince || entry.since}T00:00:00Z`) - listed * 1000 > 31 * 86400000) entry = null;
      }
      seen[ticker] = entry;
      return payload;
    },
  };
}

/** The file text of candles.json: one top-level key per line, `candles` with one symbol per line, a newline at the end */
export function candlesText(doc: Record<string, unknown>): string {
  const keys = Object.keys(doc);
  const lines: string[] = [];
  for (let k = 0; k < keys.length; k += 1) {
    const key = keys[k];
    if (key !== 'candles') { lines.push(`${JSON.stringify(key)}: ${JSON.stringify(doc[key])}`); continue; }
    const candles = doc.candles && typeof doc.candles === 'object' ? (doc.candles as Record<string, unknown>) : {};
    const symbols = Object.keys(candles).map((symbol) => `${JSON.stringify(symbol)}: ${JSON.stringify(candles[symbol])}`);
    lines.push(symbols.length ? `"candles": {\n${symbols.join(',\n')}\n}` : '"candles": {}');
  }
  return `{\n${lines.join(',\n')}\n}\n`;
}

export type CandlesOptions = {
  /** `candlesTap(...).seen`; `{}` when no chart was read this run (SKIP_YAHOO, deadline) */
  rows?: Record<string, CandlesEntry | null>;
  /** One call per fund whose chart gave no usable series (or a truncated one), for the brand's log */
  onError?: (ticker: string, error: unknown) => void;
  /** Clock of `generatedAt` (tests) */
  now?: () => Date;
};

/**
 * Writes `<feedRoot>/candles.json` (feedRoot = the folder of index.json) after the index rows are final. Entries: every
 * fund of `funds` with a `dataFile`, sorted by ticker; a fund with a fresh entry in `rows` gets it, a fund with null in
 * `rows`, with a fresh entry that starts more than 31 days after its published `since` (a truncated answer) or not in
 * `rows` keeps its published entry (the first two are reported); a fund that left the index or has no `dataFile` loses
 * it. The file is written atomically (tmp file plus rename) and only when its text changed with `generatedAt` left out;
 * no file is created while there is no entry. Returns true when it wrote
 */
export async function writeCandles(feedRoot: URL | string, funds: unknown[], options?: CandlesOptions): Promise<boolean> {
  const opts: CandlesOptions = options || {};
  const fs = await import('node:fs/promises');
  const { pathToFileURL } = await import('node:url');
  const root = feedRoot instanceof URL ? new URL(feedRoot.href.replace(/\/?$/, '/')) : new URL(pathToFileURL(String(feedRoot).replace(/\/?$/, '/')).href);
  const file = new URL('candles.json', root);
  const text = await fs.readFile(file, 'utf8').catch(() => '');
  let published: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = text ? JSON.parse(text) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) published = parsed as Record<string, unknown>;
  } catch (_) { published = null; }
  const old = published && published.candles && typeof published.candles === 'object' && !Array.isArray(published.candles) ? (published.candles as Record<string, unknown>) : {};
  const rows = opts.rows && typeof opts.rows === 'object' ? opts.rows : {};
  const tickers: string[] = [];
  const list = Array.isArray(funds) ? funds : [];
  for (let i = 0; i < list.length; i += 1) {
    const row = list[i] as Record<string, unknown> | null;
    if (!row || typeof row !== 'object' || typeof row.ticker !== 'string' || !row.ticker || typeof row.dataFile !== 'string' || row.dataFile === '') continue;
    if (tickers.indexOf(row.ticker) < 0) tickers.push(row.ticker);
  }
  tickers.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const candles: Record<string, unknown> = {};
  for (let i = 0; i < tickers.length; i += 1) {
    const ticker = tickers[i];
    const before = old[ticker] && typeof old[ticker] === 'object' ? (old[ticker] as Record<string, unknown>) : null;
    let entry: unknown = before;
    if (Object.prototype.hasOwnProperty.call(rows, ticker)) {
      const fresh = rows[ticker];
      const since = before && typeof before.since === 'string' ? Date.parse(`${before.since}T00:00:00Z`) : NaN;
      if (!fresh) {
        if (opts.onError) opts.onError(ticker, new Error('Yahoo chart is not a complete daily close series'));
      } else if (Number.isFinite(since) && Date.parse(`${fresh.chartSince || fresh.since}T00:00:00Z`) - since > 31 * 86400000) {
        if (opts.onError) opts.onError(ticker, new Error(`Yahoo chart starts ${fresh.since}, after the published candles since ${String(before ? before.since : '')}`));
      } else {
        const { chartSince: _chart, ...rest } = fresh; // the start of the chart only settles the check above
        entry = rest;
      }
    }
    if (entry) candles[ticker] = entry;
  }
  const count = Object.keys(candles).length;
  if (!published && !count) return false;
  const stamp = (opts.now ? opts.now() : new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const doc: Record<string, unknown> = {
    schemaVersion: 1, generatedAt: stamp, basis: 'Close', source: 'Yahoo Finance public chart API (split-adjusted daily close)',
    timeframes: candleTimeframes(), counts: { symbols: count }, candles,
  };
  const withoutStamp = (value: Record<string, unknown>): string => {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(value)) if (key !== 'generatedAt') copy[key] = value[key];
    return JSON.stringify(copy);
  };
  if (published && typeof published.generatedAt === 'string' && withoutStamp(published) === withoutStamp(doc)) doc.generatedAt = published.generatedAt;
  const next = candlesText(doc);
  if (next === text) return false;
  await fs.mkdir(root, { recursive: true });
  const tmp = new URL(`candles.json.${process.pid}.tmp`, root);
  await fs.writeFile(tmp, next, 'utf8');
  await fs.rename(tmp, file);
  return true;
}
// </candles>

// <stale-nav> shared block of .claude/tools/etfs/etf-std/stale-nav.block.ts, applied by apply-block.ts: never edit it in one repo
/** An index row as far as this block reads it: the date of its NAV. */
export type StaleNavRow = { asOfDate?: unknown };

/** The weekdays after `from` and before `today` (both ISO, `today` itself is not over yet). An exchange holiday counts as a weekday. */
export function weekdaysBetween(from: string, today: string): number {
  let count = 0;
  for (let at = Date.parse(`${from}T00:00:00Z`) + 86400000; at < Date.parse(`${today}T00:00:00Z`); at += 86400000) {
    const day = new Date(at).getUTCDay();
    if (day !== 0 && day !== 6) count += 1;
  }
  return count;
}

/**
 * The newest NAV date of the whole brand and whether the brand stands still: more than 3 weekdays without a newer NAV of any
 * fund (review B-22: Global-X stood still from 2026-12-15 and Sprott from 2026-12-17 while every run was green). One newest
 * date for all funds on purpose: closed and thinly updated funds are old in a healthy feed. An issuer that is one day late
 * around an exchange holiday stays under the limit. A date more than 7 days ahead is a typo of the site and is not read
 * (Themes dates its files a day or two ahead).
 */
export function staleNav(rows: ReadonlyArray<StaleNavRow>, now: Date): { newest: string | null; weekdays: number; stale: boolean } {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const limit = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
  let newest: string | null = null;
  for (let i = 0; i < rows.length; i++) {
    const day = calendarIso(rows[i].asOfDate);
    if (day && day <= limit && (!newest || day > newest)) newest = day;
  }
  const weekdays = newest ? weekdaysBetween(newest, today) : 0;
  return { newest, weekdays, stale: rows.length > 0 && (!newest || weekdays > 3) };
}

/**
 * Prints the newest NAV date of the run; when the brand stands still, a warning in the log, in the step summary and as an
 * annotation of the GitHub run. The run stays green: the published data is old, not wrong. Under bun test only with an
 * explicit `now`, since the mocked feeds carry fixed old dates.
 */
export async function reportStaleNav(rows: ReadonlyArray<StaleNavRow>, now?: Date, env: Record<string, string | undefined> = process.env): Promise<void> {
  if (!now && process.env.NODE_ENV === 'test') return;
  const found = staleNav(rows, now ?? new Date());
  if (!found.stale) {
    if (found.newest) console.log(`[ source    ] newest NAV date ${found.newest}`);
    return;
  }
  const text = found.newest
    ? `STALE NAV: the newest NAV date of all ${rows.length} funds is ${found.newest}, ${found.weekdays} weekdays without a newer one: the source is blocked, stopped or changed its layout`
    : `STALE NAV: none of the ${rows.length} funds has a readable NAV date: the source changed its layout`;
  console.warn(`[ stale     ] WARNING ${text}`);
  if (env.GITHUB_ACTIONS === 'true') console.log(`::warning title=Stale NAV::${text}`);
  if (env.GITHUB_STEP_SUMMARY) {
    const fs = await import('node:fs/promises');
    await fs.appendFile(env.GITHUB_STEP_SUMMARY, `### STALE NAV\n\n${text}\n\n`, 'utf8').catch(() => undefined);
  }
}
// </stale-nav>
