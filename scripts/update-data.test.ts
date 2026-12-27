/**
 * @file Unit tests for the ProShares static feed updater.
 *
 * Five groups shared by every ETF repo: controls, parsing, metrics, pipeline, network.
 * Tiny inline samples, mocked fetch, a per-test temp copy of the updater for pipeline runs;
 * no network, no fixtures, no dependence on the machine zone, directory order or exported
 * control variables. Run with `bun test scripts/update-data.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  dividendYieldBasisCode,
  migrateYieldBasis,
  CONTROL_NAMES,
  GEARED_FINDER_URL,
  HOLDINGS_ALL_URL,
  NAV_HISTORY_ALL_URL,
  NASDAQ_LISTED_URL,
  NASDAQ_OTHER_LISTED_URL,
  PERFORMANCE_URL,
  SPLITS_URL,
  STRATEGIC_FINDER_URL,
  USAGE,
  distributionRefreshDue,
  readPublishedDistributions,
  applyHistoryRange,
  atomicWrite,
  buildFeed,
  cleanText,
  compareDisplayDates,
  cumulativeFromAnnualized,
  cursorScope,
  decodeEntities,
  distributionRowsForCsv,
  fetchText,
  formatAumDisplay,
  formatMoneyText,
  formatPercentText,
  formatUsDate,
  headerIndex,
  historyRangeDays,
  holdingWeight,
  holdingsGuard,
  holdingsWeightCount,
  holdingTicker,
  holdingsGuardRelax,
  holdingsHeaders,
  holdingsRowsForCsv,
  holdingsNetAssets,
  holdingsUrl,
  indicatedYield,
  installSystemCa,
  isCertError,
  isOtherAssetsRow,
  isWeightlessRow,
  mapWithConcurrency,
  matchesRange,
  matchesReturnRange,
  navHistoryUrl,
  normalizeDistributionFrequency,
  normalizeNumberText,
  numberOrNull,
  pageName,
  paceRequests,
  parseAumRange,
  parseCsvRecords,
  parseDistributionSummary,
  parseFinderCatalogPage,
  parseFundPage,
  parseHoldingsFile,
  parseNavHistoryAll,
  parseNavHistoryFile,
  parsePerformanceFile,
  lostValueSets,
  hasNumericWeight,
  parseRange,
  parseRanges,
  publishedAsOf,
  stalestFirst,
  parseSplitsFile,
  parseSymbolDirectory,
  parseSymbolNames,
  paymentsPerYear,
  performanceAsOfIso,
  readConfig,
  resolveControls,
  resolveDividendYield,
  rowFromMeta,
  runtimeControls,
  selectBatch,
  serialize,
  stripTags,
  tenorAvailable,
  toIsoDate,
  writeIfChanged,
  writeJsonIfChanged,
  writeSheetPages,
  type HoldingsRow,
  type NavRow,
  type UpdaterConfig,
  cliFlags, CLI_FLAGS_HELP,
} from './update-data';

// ---------------------------------------------------------------------------
// Inline samples (verbatim excerpts of the live sources)
// ---------------------------------------------------------------------------

const STRATEGIC_ROW = `
                                        <tr>
                                                <td><a href="/our-etfs/strategic/nobl">NOBL</a></td>
                                             <td>S&amp;P 500 Dividend Aristocrats ETF</td>
                                            <td>Dividend Growers</td>
                                                                                            <td>Equity</td>
                                                                                                <td class="fund-screener-table__upss-arrow text-nowrap bracket-sort"><span class="fund-screener-table__value-one">$11,270,728,460</span></td>
                                                <td>10/09/2013</td>
                                                <td class="text-left"></td>
                                            <td style="display:none" class="td_category">DividendGrowers</td>
                                        </tr>`;

const GEARED_ROW = `
                                    <tr>
                                            <td><a href="/our-etfs/leveraged-and-inverse/tqqq">TQQQ</a></td>
                                        <td>UltraPro QQQ</td>
                                            <td class="strategy">Broad Market</td>
                                            <td class="etf">
<span class="d-none">+</span>3x<span></span>
                                            </td>
                                            <td>Equity</td>
                                                <td class="fund-screener-table__up-arrow text-nowrap"><span class="fund-screener-table__value-one">$36,885,565,159</span></td>
                                        <td class="benchmark"> Nasdaq-100&reg; Index<span>&nbsp;(NDX)</span></td>
                                            <td class="td_strategies d-none">Broad Market</td>
                                        <td class="td_benchmark d-none" data-symbol="NDX"> Nasdaq-100&reg; Index<span>&nbsp;(NDX)</span></td>
                                    </tr>`;

const FUND_PAGE = `
<li class="about-fund__list-item mb-3"><span class="about-fund__list-label d-inline-block">Ticker</span> <div><span id="snapshot-ticker" class="about-fund__list-value d-inline-block">NOBL</span></div></li>
<li class="about-fund__list-item mb-3"><span class="about-fund__list-label d-inline-block">CUSIP</span> <div><span id="snapshot-cusip" class="about-fund__list-value d-inline-block">74348A467</span></div></li>
<li class="about-fund__list-item mb-3"><span class="about-fund__list-label d-inline-block">Inception Date</span> <div><span id="snapshot-inceptionDate" class="about-fund__list-value d-inline-block">10/9/13</span></div></li>
<li class="about-fund__list-item mb-3"><span class="about-fund__list-label d-inline-block">Net Assets</span> <div><span id="snapshot-netAssets" class="about-fund__list-value d-inline-block">$11,270,728,460</span></div></li>
<li class="about-fund__list-item mb-3"><span class="about-fund__list-label d-inline-block">Expense Ratio</span> <div><span id="snapshot-expenseRatio" class="about-fund__list-value d-inline-block">0.35%</span></div></li>
<span id="price-asOfDate" class="about-fund__list-subheader">as of 9/18/2026</span>
<span id="price-nav" class="about-fund__list-value d-inline-block">$55.66</span>
<span id="price-marketPrice" class="about-fund__list-value d-inline-block">$55.66</span>
<span id="characteristics-asOfDate" class="about-fund__list-subheader">as of 8/31/2026</span>
<span id="characteristics-numberOfHoldings" class="about-fund__list-value d-inline-block">71</span>
<span id="characteristics-priceEarningsRatio" class="about-fund__list-value d-inline-block">24.342</span>
<span id="characteristics-priceBookRatio" class="about-fund__list-value d-inline-block">3.589</span>
<span id="characteristics-avgMarketCap" class="about-fund__list-value d-inline-block">$0.16 billion</span>
<span id="distributions-asOfDate" class="about-fund__list-subheader">as of 8/31/2026</span>
<li class="about-fund__list-item mb-3"><span class="about-fund__list-label d-inline-block">Distribution Frequency</span> <div><span id="distributions-distributionFrequency" class="about-fund__list-value d-inline-block">Quarterly</span></div></li>
<li class="about-fund__list-item mb-3"><span class="about-fund__list-label d-inline-block">SEC 30-Day Yield</span> <div><span id="distributions-sec30DayYield" class="about-fund__list-value d-inline-block">2.09%</span></div><div class="about-fund__popover-content"><p><strong data-renderer-mark="true">SEC 30-Day Yield&nbsp;</strong>is a standard yield calculation developed by the Securities and Exchange Commission (SEC).</p></div></li>
<li class="about-fund__list-item mb-3"><span class="about-fund__list-label d-inline-block">12-Month Yield</span> <div><span id="distributions-12MonthYield" class="about-fund__list-value d-inline-block">2.01%</span></div></li>
<div id="index">
<span class="about-fund__list-subheader">as of 6/30/2026</span>
<li>Total Number of Holdings69</li>
<li>Price/Earnings Ratio23.94</li>
<li>Dividend Yield ( % )2.49</li>
</div>
<div class="tab-pane fade active show" id="month-end-total-returns">
<span class="px-3 pt-3 pb-2 d-block tabs__selected-label link-primary tabs__caret">Month-End Total Returns as of 8/31/2026</span>
<table id="total-return-table" class="table" tabindex="0">
<thead><tr><th>Fund + Index</th><th>1m</th><th>3m</th><th>6m</th><th>YTD</th><th>1Y</th><th>3Y</th><th>5Y</th><th>10Y</th><th>Since Inception</th><th>Inception Date</th></tr></thead>
<tbody>
<tr><td>NOBL NAV</td><td>1.41%</td><td>8.43%</td><td>2.02%</td><td>12.35%</td><td>12.93%</td><td>9.34%</td><td>6.38%</td><td>9.98%</td><td>10.82%</td><td>10/09/2013</td></tr>
<tr><td>NOBL Market Price</td><td>1.38%</td><td>8.44%</td><td>2.05%</td><td>12.37%</td><td>12.86%</td><td>9.35%</td><td>6.40%</td><td>9.98%</td><td>10.83%</td><td>10/09/2013</td></tr>
<tr><td>S&amp;P 500 Dividend Aristocrats Index</td><td>1.45%</td><td>8.55%</td><td>2.22%</td><td>12.66%</td><td>13.38%</td><td>9.73%</td><td>6.76%</td><td>10.39%</td><td>11.24%</td><td>--</td></tr>
</tbody></table></div>
<div class="tab-pane fade" id="month-end-total-returns1">
<span class="px-3 pt-3 pb-2 d-block tabs__selected-label link-primary tabs__caret">Quarter-End Total Returns as of 6/30/2026</span>
<table id="total-return-table" class="table" tabindex="0">
<thead><tr><th>Fund + Index</th><th>1m</th><th>3m</th><th>6m</th><th>YTD</th><th>1Y</th><th>3Y</th><th>5Y</th><th>10Y</th><th>Since Inception</th><th>Inception Date</th></tr></thead>
<tbody>
<tr><td>NOBL NAV</td><td>5.28%</td><td>6.61%</td><td>9.09%</td><td>9.09%</td><td>14.05%</td><td>8.36%</td><td>6.61%</td><td>9.85%</td><td>10.72%</td><td>10/09/2013</td></tr>
</tbody></table></div>
                "label": "Fund Country Weighting",
    "tableData": [
      {
        "Country": "United States",
        "Weight": 92.592586
      },
      {
        "Country": "Switzerland",
        "Weight": 2.8879680000000003
      }
    ]
`;

const HOLDINGS_CSV = `PORTFOLIO HOLDINGS INFORMATION,,,,
AS OF 9/18/2026,,,,
,,,,
Fund Ticker, Fund Name, Security Ticker, Security Sedol, Security Description, Coupon, Maturity Date, Shares/Contracts, Exposure Value (Notional + G/L), Market Value
"NOBL","ProShares S&P 500 Dividend Aristocrats ETF","BDX","2087807","BECTON DICKINSON AND CO",,,1079626,,195347528.4,
"NOBL","ProShares S&P 500 Dividend Aristocrats ETF","MDT","BTN1Y11","MEDTRONIC PLC",,,2019274,,186035713.6,
"NOBL","ProShares S&P 500 Dividend Aristocrats ETF","","","NET OTHER ASSETS (LIABILITIES)",,,27861053,,27861053.4,
"IGHG","ProShares Investment Grade-Interest Rate Hedged","","BYM4WR8","MORGAN STANLEY",4.375,2047-01-22,7779000,,6152311.3,
"IGHG","ProShares Investment Grade-Interest Rate Hedged","","","US 10YR NOTE (CBT) BOND 21/DEC/2026 TYZ6 COMDTY",,,-1557,-164774390.6,,
"ANEW","ProShares MSCI Transformational Changes ETF","SY1","","SYMRISE AG",,,1714,,175276.6,"1,25"
`;

const NAV_CSV = `Date,ProShares Name,Ticker,NAV,Prior NAV,NAV Change (%),NAV Change ($),Shares Outstanding (000),Assets Under Management
09/18/2026,ProShares S&P 500 Dividend Aristocrats ETF,NOBL,55.6579,56.0278,-0.66021,-0.3699,202400,11265159071.3158
09/17/2026,ProShares S&P 500 Dividend Aristocrats ETF,NOBL,56.0278,55.8546,0.31009,0.1732,202500,11345629612.0556
09/18/2026,ProShares UltraPro QQQ,PLACEHOLDER,77.1,77.0,0.1,0.1,100,1000
`;

const PERFORMANCE_CSV = `Fund Name,Fund Symbol,Return Type,Data Period,Return Effective Date,1-Month Return,3-Month Return,6-Month Return,Year-To-Date Return,1-Year Return,3-Year Return,5-Year Return,10-Year Return,Return Since Inception,Inception Date
S&P 500 Ex-Energy ETF,SPXE,MARKET,MONTH,2026-08-31 00:00:00.000,2.54,1.28,12.44,12.17,19.6,21.12,12.27,15.38,15.38,2015-09-24 00:00:00.000
S&P 500 Dividend Aristocrats ETF,NOBL,NAV,MONTH,2026-08-31 00:00:00.000,1.41,8.43,2.02,12.35,12.93,9.34,6.38,9.98,10.82,2013-10-09 00:00:00.000
S&P 500 Dividend Aristocrats ETF,NOBL,MARKET,MONTH,2026-08-31 00:00:00.000,1.38,8.44,2.05,12.37,12.86,9.35,6.4,9.98,10.83,2013-10-09 00:00:00.000
S&P 500 Dividend Aristocrats ETF,NOBL,NAV,QUARTER,2026-06-30 00:00:00.000,5.28,6.61,9.09,9.09,14.05,8.36,6.61,9.85,10.72,2013-10-09 00:00:00.000
Ultra SpaceX,SPCF,MARKET,MONTH,2026-08-31 00:00:00.000,60.59,,,-37.24,,,,,,2026-06-15 00:00:00.000
`;

const SPLITS_CSV = `Symbol,Name,Pre Split Cusip,Post Split Cusip,Split Type,Ratio,Date of Split
REW,UltraShort Technology,74350P568,74350P451,Reverse,2,05/28/2026
NOBL,S&P 500 Dividend Aristocrats ETF,74348A467,,Forward,2,05/28/2026
`;

const DISTRIBUTIONS_JSON = `[
  {
    "CashDividendPerShare": 0.303711,
    "Dividend": ".303711",
    "EffectiveDate": "2026-06-23T00:00:00",
    "ExDate": "2026-06-24T00:00:00",
    "LongTermCapGains": null,
    "OtherPerShare": null,
    "PayableDate": "2026-06-30T00:00:00",
    "RecordDate": "2026-06-24T00:00:00",
    "ReturnOfCapital": null,
    "ShortTermCapGains": null,
    "SpecialPerShare": null,
    "Symbol": "NOBL"
  },
  {
    "CashDividendPerShare": 0.256121,
    "Dividend": ".256121",
    "EffectiveDate": "2026-03-24T00:00:00",
    "ExDate": "2026-03-25T00:00:00",
    "LongTermCapGains": null,
    "OtherPerShare": null,
    "PayableDate": "2026-03-31T00:00:00",
    "RecordDate": "2026-03-25T00:00:00",
    "ReturnOfCapital": null,
    "ShortTermCapGains": 0.0121,
    "SpecialPerShare": null,
    "Symbol": "NOBL"
  }
]`;

const testConfig: UpdaterConfig = {
  concurrency: 1,
  requestSleep: 0,
  maxFetches: 0,
  holdingsPageSize: 2,
  historyPageSize: 2,
  historyRange: 'max',
  distributionYears: 10,
  storeRawDownloads: false,
  maxRetries: 3,
  tickers: [],
  category: '',
  performanceRanges: {},
  totalReturnRanges: {},
};

// ---------------------------------------------------------------------------
// Shared hooks: clean environment, pinned zone, restored globals
// ---------------------------------------------------------------------------

const realFetch = globalThis.fetch;
const realSetTimeout = globalThis.setTimeout;
const realDateNow = Date.now;
const realConsole = { log: console.log, warn: console.warn, error: console.error };
const realExitCode = process.exitCode;
const ENV_KEYS: string[] = [
  ...CONTROL_NAMES, 'PROSHARES_TICKERS', 'HISTORICAL_PAGE_SIZE', 'AUM_RANGE', 'EXPENSE_RATIO', 'TER_RANGE',
  'GITHUB_STEP_SUMMARY', 'NODE_USE_SYSTEM_CA', 'ETF_UPDATER_SYSTEM_CA', 'TZ',
];
let savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.TZ = 'UTC';
});

afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.setTimeout = realSetTimeout;
  Date.now = realDateNow;
  Object.assign(console, realConsole);
  process.exitCode = realExitCode ?? 0; // assigning undefined would keep a leaked 1
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

const readText = (relative: string): string => readFileSync(new URL(`./${relative}`, pathToFileURL(__filename).href), 'utf8');
const configFile = (): Record<string, unknown> => JSON.parse(readText('update-data.config.json'));
const quiet = (): void => { console.log = console.warn = console.error = () => {}; };

// ---------------------------------------------------------------------------
// controls: precedence, strict validation, aliases (no network)
// ---------------------------------------------------------------------------

describe('controls', () => {
  test('precedence: file < advanced < nonblank input < env, an explicit empty env wins', () => {
    const merged = resolveControls({ CONCURRENCY: 2, TICKERS: 'NOBL' }, { CONCURRENCY: 3, TICKERS: 'TQQQ' }, { CONCURRENCY: '4', TICKERS: '' }, { CONCURRENCY: '5' });
    expect(merged.CONCURRENCY).toBe('5');
    expect(merged.TICKERS).toBe('TQQQ'); // blank input does not erase the advanced value
    expect(resolveControls({ CONCURRENCY: 2 }, { CONCURRENCY: 3 }, { CONCURRENCY: '4' }).CONCURRENCY).toBe('4');
    expect(resolveControls({ CONCURRENCY: 2 }, { CONCURRENCY: 3 }).CONCURRENCY).toBe('3');
    expect(resolveControls({ CONCURRENCY: 2 }, {}, { CONCURRENCY: '' }).CONCURRENCY).toBe('2');
    expect(resolveControls({ TICKERS: 'NOBL' }, { TICKERS: '' }, {}).TICKERS).toBe('');
    expect(resolveControls({ TICKERS: 'NOBL' }, {}, {}, { TICKERS: '' }).TICKERS).toBe('');
    expect(resolveControls({ VERBOSE: true }, {}, {}, { VERBOSE: 'false' }).VERBOSE).toBe('false');
  });

  test('brand env aliases work and the canonical name wins', () => {
    expect(resolveControls({}, {}, {}, { PROSHARES_TICKERS: 'NOBL' }).TICKERS).toBe('NOBL');
    expect(resolveControls({}, {}, {}, { HISTORICAL_PAGE_SIZE: '500' }).HISTORY_PAGE_SIZE).toBe('500');
    expect(resolveControls({}, {}, {}, { AUM_RANGE: '1B:' }).AUM).toBe('1B:');
    expect(resolveControls({}, {}, {}, { EXPENSE_RATIO: '0:1' }).TER).toBe('0:1');
    expect(resolveControls({}, {}, {}, { TICKERS: 'TQQQ', PROSHARES_TICKERS: 'NOBL' }).TICKERS).toBe('TQQQ');
  });

  test('config file defaults: scheduled path equals the file, documented provider defaults, runtime env wins', async () => {
    const defaults = configFile();
    const stringified = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, String(value)]));
    expect(resolveControls(defaults, {}, {}, {})).toEqual(stringified);
    expect(resolveControls(defaults, {}, Object.fromEntries(CONTROL_NAMES.map(name => [name, ''])), {})).toEqual(stringified);
    const config = readConfig(resolveControls(defaults));
    expect(config).toMatchObject({ tickers: [], maxFetches: 0, concurrency: 3, requestSleep: 2, holdingsPageSize: 250, historyPageSize: 1000, historyRange: 'max', distributionYears: 10, maxRetries: 3, storeRawDownloads: false });
    expect(config.performanceRanges).toEqual({});
    expect(config.totalReturnRanges).toEqual({});
    expect(await runtimeControls({})).toEqual(resolveControls(defaults));
    const overridden = await runtimeControls({ TICKERS: 'NOBL', REQUEST_SLEEP: '0' });
    expect([overridden.TICKERS, overridden.REQUEST_SLEEP, overridden.CONCURRENCY]).toEqual(['NOBL', '0', '3']);
  });
  test('cli flags set their env vars', () => { expect(cliFlags(['-l', '3', '-p', '2']).env).toEqual({ MAX_FETCHES: '3', CONCURRENCY: '2' }); expect(CLI_FLAGS_HELP).toContain('--limit'); expect(CLI_FLAGS_HELP).toContain('for tests'); });
});

describe('controls 2', () => {
  test('config keys equal CONTROL_NAMES and --help; USE_SYSTEM_CA is auto, true or false only', () => {
    const defaults = configFile();
    expect(Object.keys(defaults).sort()).toEqual([...CONTROL_NAMES].sort());
    expect(Object.values(defaults).every(value => typeof value === 'string')).toBe(true);
    for (const name of CONTROL_NAMES) {
      const tenor = name.match(/^(PERFORMANCE|TOTAL_RETURN)_/);
      expect(USAGE).toContain(tenor ? `${tenor[1]}_YTD|1Y|3Y|5Y|10Y` : name);
    }
    expect(defaults.USE_SYSTEM_CA).toBe('auto');
    for (const mode of ['auto', 'true', 'false', 'AUTO', 'True', 'FALSE']) {
      expect(resolveControls({}, {}, {}, { USE_SYSTEM_CA: mode }).USE_SYSTEM_CA).toBe(mode.toLowerCase());
    }
    expect(() => resolveControls({}, {}, {}, { USE_SYSTEM_CA: 'maybe' })).toThrow(/USE_SYSTEM_CA/);
  });

  test('strict validation: bad values never fall back silently', () => {
    const bad: [string, unknown][] = [
      ['CONCURRENCY', 0], ['CONCURRENCY', 'x'], ['MAX_RETRIES', 0], ['MAX_RETRIES', -1], ['MAX_FETCHES', 1.5], ['DISTRIBUTION_YEARS', -1],
      ['HOLDINGS_PAGE_SIZE', 0], ['HISTORY_PAGE_SIZE', '1e3'], ['REQUEST_SLEEP', '-1'], ['REQUEST_SLEEP', 'fast'],
      ['VERBOSE', 'maybe'], ['STORE_RAW_DOWNLOADS', 'sometimes'],
      ['HISTORY_RANGE', 'forever'], ['HISTORY_RANGE', '0y'], ['HISTORY_RANGE', '0d'],
      ['AUM', '1:2:3'], ['AUM', 'huge:'], ['AUM', 'large:micro'], ['TER', 'x'], ['TER', '2:1'], ['TER', '5'],
      ['DIVIDEND_YIELD', '5:1'], ['SEC_YIELD', '1'], ['PERFORMANCE_5Y', 'a:b'], ['TOTAL_RETURN_10Y', '9:1'],
      ['TICKERS', 'AAA $$$'], ['TICKERS', ';;;x!'],
    ];
    for (const [key, value] of bad) expect(() => resolveControls({}, { [key]: value }), `${key}=${String(value)}`).toThrow();
    expect(() => resolveControls({}, { MAX_RETRIES: 0 })).toThrow(/MAX_RETRIES/);
    expect(() => resolveControls({}, { HISTORY_RANGE: '0y' })).toThrow(/at least 1/);
    expect(() => resolveControls({}, { TICKERS: 'AAA $$$' })).toThrow(/invalid ticker/);
    // shapes, unknown keys, non-scalars and control characters
    for (const value of [{ UNKNOWN: 1 }, { OUTPUT_DIR: '/tmp' }, { TICKERS: ['NOBL'] }, { TICKERS: { a: 1 } }, { TICKERS: null }, null, [], 'text', 7]) {
      expect(() => resolveControls(value)).toThrow();
    }
    for (const call of [
      () => resolveControls({}, []), () => resolveControls({}, 'x'), () => resolveControls({}, {}, null),
      () => resolveControls({}, { TICKERS: 'NOBL\nEVIL=yes' }), () => resolveControls({}, {}, { CATEGORY: 'a\rb' }), () => resolveControls({}, {}, {}, { TICKERS: 'x\0y' }),
    ]) expect(call).toThrow();
    expect(() => resolveControls({}, { TICKERS: 'NOBL\nEVIL=yes' })).toThrow(/multiline/);
  });

  test('range filters: syntax, AUM presets, a colon never filters nulls, young funds skip return filters', () => {
    expect(parseRange('', 'TER')).toBeUndefined();
    expect(parseRange(':', 'TER')).toEqual({ min: undefined, max: undefined });
    expect(parseRange('0.2%:1.5%', 'TER')).toEqual({ min: 0.2, max: 1.5 });
    expect(() => parseRange('5', 'TER')).toThrow(/single colon/);
    expect(() => parseRange('2:1', 'TER')).toThrow(/minimum is above maximum/);
    expect(() => parseRange('a:b', 'TER')).toThrow(/Invalid TER minimum/);
    expect(parseAumRange('micro:large')).toEqual({ min: 10_000_000, max: undefined });
    expect(parseAumRange('1B:2B')).toEqual({ min: 1_000_000_000, max: 2_000_000_000 });
    expect(readConfig({ AUM: '300M:' }).aumRange).toEqual({ min: 300_000_000, max: undefined });
    expect(readConfig({ TICKERS: 'nobl, tqqq\nbrk.b' }).tickers).toEqual(['NOBL', 'TQQQ', 'BRK.B']);
    expect(parseRanges({ PERFORMANCE_YTD: ':', PERFORMANCE_1Y: ':', TOTAL_RETURN_1Y: ':' }, 'PERFORMANCE')).toEqual({});
    expect(matchesRange(null, { min: 1 })).toBe(false);
    expect(matchesRange(null, { min: undefined, max: undefined })).toBe(true);
    expect(matchesReturnRange(null, { min: 1 })).toBe(true);
    expect(matchesReturnRange(5, { min: 1, max: 4 })).toBe(false);
    const published = parseFundPage(FUND_PAGE).sec30DayYield;
    const absent = parseFundPage('<span id="snapshot-distributions">Quarterly</span>').sec30DayYield;
    expect(matchesRange(published, readConfig({ SEC_YIELD: '2:3' }).secYieldRange)).toBe(true);
    expect(matchesRange(published, readConfig({ SEC_YIELD: '3:' }).secYieldRange)).toBe(false);
    expect(matchesRange(absent, readConfig({ SEC_YIELD: '2:3' }).secYieldRange)).toBe(false);
    expect(matchesRange(absent, readConfig({ SEC_YIELD: ':' }).secYieldRange)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// parsing: one tiny sample per provider payload; missing values become null
// ---------------------------------------------------------------------------

describe('parsing', () => {
  test('text, number, date and CSV helpers; placeholders are null, a real 0 stays 0', () => {
    expect(cleanText('  UltraPro   QQQ  ')).toBe('UltraPro QQQ');
    expect(stripTags('<span class="d-none">+</span>3x<span></span>')).toBe('+ 3x');
    expect(decodeEntities('Nasdaq-100&reg; Index&nbsp;(NDX)')).toBe('Nasdaq-100® Index (NDX)');
    expect(normalizeNumberText('2.97E8')).toBe('297000000');
    expect(normalizeNumberText('$1,234.50')).toBe('1234.50');
    expect(normalizeNumberText('--')).toBe('');
    expect(numberOrNull('')).toBeNull();
    expect(numberOrNull('—')).toBeNull();
    expect(numberOrNull('5e-324')).toBeNull();
    expect(numberOrNull('-1557')).toBe(-1557);
    expect(numberOrNull('0')).toBe(0);
    expect(formatPercentText(9.345)).toBe('9.35%');
    expect(formatPercentText(null)).toBe('—');
    expect(formatMoneyText(11270728460)).toBe('$11.27B');
    expect(formatAumDisplay(11270728460)).toBe('$11.27 B');
    expect(formatUsDate('9/18/2026')).toBe('Sep 18 2026');
    expect(formatUsDate('2026-06-24T00:00:00')).toBe('Jun 24 2026');
    expect(formatUsDate('')).toBe('—');
    expect(toIsoDate('9/18/2026')).toBe('2026-09-18');
    // calendar text, never through the local time zone
    for (const tz of ['Asia/Tokyo', 'America/Los_Angeles', 'UTC']) {
      process.env.TZ = tz;
      expect(['Sep 18 2026', 'September 18, 2026', '09/18/26', '2026-09-18'].map(toIsoDate)).toEqual(Array(4).fill('2026-09-18'));
      expect(toIsoDate('not a date')).toBe('not a date');
    }
    expect(['Jun 24 2026', 'Mar 25 2026', 'Dec 24 2025'].sort(compareDisplayDates)).toEqual(['Dec 24 2025', 'Mar 25 2026', 'Jun 24 2026']);
    expect(parseCsvRecords('﻿a,b\r\n"1,25",2\r\n"say ""hi""",3\r\n')).toEqual([['a', 'b'], ['1,25', '2'], ['say "hi"', '3']]);
    const index = headerIndex(['Fund Ticker', 'Shares/Contracts', 'Exposure Value (Notional + G/L)']);
    expect([index.get('fundticker'), index.get('sharescontracts'), index.get('exposurevaluenotionalgl')]).toEqual([0, 1, 2]);
  });

  test('finder catalog: strategic and geared rows, rows without a fund link are ignored', () => {
    const [strategic] = parseFinderCatalogPage(STRATEGIC_ROW, 'strategic');
    expect(strategic).toMatchObject({
      ticker: 'NOBL', name: 'S&P 500 Dividend Aristocrats ETF', assetClass: 'Equity', marketingCategory: 'DividendGrowers',
      fundPage: 'https://www.proshares.com/our-etfs/strategic/nobl', inceptionDateText: 'Oct 09 2013', netAssetsValue: 11_270_728_460,
    });
    const [geared] = parseFinderCatalogPage(GEARED_ROW, 'geared');
    expect(geared).toMatchObject({ ticker: 'TQQQ', assetClass: 'Equity', strategy: 'Broad Market', dailyObjective: '+3x', benchmarkTicker: 'NDX' });
    expect(parseFinderCatalogPage('<tr><td>no link here</td></tr>', 'strategic')).toEqual([]);
  });

  test('fund page: snapshot, price, distributions, characteristics, exposures and return tables', () => {
    const page = parseFundPage(FUND_PAGE);
    expect(page).toMatchObject({
      cusip: '74348A467', expenseRatio: 0.35, netAssetsValue: 11_270_728_460, nav: 55.66, marketPrice: 55.66, priceAsOf: 'Sep 18 2026',
      distributionFrequency: 'Quarterly', twelveMonthYield: 2.01, sec30DayYield: 2.09, sec30DayYieldText: '2.09%', inceptionDate: 'Oct 09 2013',
      distributionsNote: '',
    });
    expect(page.characteristics['Number of Holdings']).toBe('71');
    expect(page.characteristics['Price/Earnings Ratio']).toBe('24.342');
    expect(page.indexStats['Dividend Yield ( % )']).toBe('2.49');
    expect(page.exposures[0].label).toBe('Fund Country Weighting');
    expect(page.exposures[0].rows[0]).toEqual({ Country: 'United States', Weight: 92.592586 });
    expect(page.returns.monthEnd).toMatchObject({ asOfDate: 'Aug 31 2026', ytd: 12.35, mpytd: 12.37 });
    expect(page.returns.quarterEnd).toMatchObject({ asOfDate: 'Jun 30 2026', ytd: 9.09 });
    // return tenors follow the header labels, not their position
    const swapped = parseFundPage(FUND_PAGE.replace('<th>Fund + Index</th><th>1m</th><th>3m</th>', '<th>Fund + Index</th><th>3m</th><th>1m</th>'));
    expect([swapped.returns.monthEnd.mo1, swapped.returns.monthEnd.mo3]).toEqual([8.43, 1.41]);
  });

  test('fund page: absent or unavailable values are null, never 0', () => {
    const never = parseFundPage('<div id="distributionTab"><p>This fund has not made any distributions.</p></div>');
    expect(never.distributionsNote).toBe('This fund has not made any distributions.');
    expect(never.sec30DayYield).toBeNull();
    expect(never.sec30DayYieldText).toBe('—');
    const geared = parseFundPage('<span id="snapshot-distributions">Quarterly</span>');
    expect(geared.sec30DayYield).toBeNull();
    expect(geared.expenseRatio).toBeNull();
    expect(geared.nav).toBeNull();
    const unavailable = parseFundPage('<span id="distributions-sec30DayYield">—</span>');
    expect(unavailable.sec30DayYield).toBeNull();
    const bond = parseFundPage('<span id="characteristics-weightedAverageYieldMaturity">5.63%</span><span id="distributions-sec30DayYield">5.42%</span>');
    expect(bond.sec30DayYield).toBe(5.42); // distinct from the bond yield to maturity
    expect(bond.characteristics['Weighted Average Yield to Maturity']).toBe('5.63%');
  });
});

describe('parsing 2', () => {
  test('holdings file: preamble, per-security identifiers, headers that grow only when used', () => {
    const file = parseHoldingsFile(HOLDINGS_CSV);
    expect(file.asOf).toBe('Sep 18 2026');
    expect(file.asOfIso).toBe('2026-09-18');
    expect(Array.from(file.funds.keys()).sort()).toEqual(['ANEW', 'IGHG', 'NOBL']);
    const nobl = file.funds.get('NOBL')?.rows || [];
    const ighg = file.funds.get('IGHG')?.rows || [];
    expect(nobl).toHaveLength(3);
    expect(nobl[0]).toMatchObject({ ticker: 'BDX', identifier: '2087807', marketValue: '195347528.4' });
    expect(ighg[0]).toMatchObject({ ticker: '', identifier: 'BYM4WR8', coupon: '4.375', maturity: '2047-01-22' });
    expect(ighg[1]).toMatchObject({ exposure: '-164774390.6', marketValue: '' });
    expect(holdingsHeaders(nobl)).toEqual(['Name', 'Ticker', 'Identifier', 'Weight', 'Market Value', 'Shares Held']);
    expect(holdingsHeaders(ighg)).toEqual(['Name', 'Ticker', 'Identifier', 'Weight', 'Market Value', 'Shares Held', 'Exposure Value', 'Coupon', 'Maturity Date']);
  });

  test('holdings weights reproduce the fund page; cash-like lines carry no weight', () => {
    const nobl = parseHoldingsFile(HOLDINGS_CSV).funds.get('NOBL')?.rows || [];
    const blank = { ticker: '', identifier: '', coupon: '', maturity: '', exposure: '', marketValue: '' };
    // the fixture keeps 3 of NOBL's rows: the published fund total is used as the denominator
    expect(Number(holdingWeight(nobl[0], 11_264_839_323)).toFixed(2)).toBe('1.73');
    expect(holdingsNetAssets(nobl)).toBeCloseTo(409_244_295.4, 4);
    expect(isOtherAssetsRow(nobl[2])).toBe(true);
    const tqqq: HoldingsRow[] = [
      { ...blank, name: 'NVDA', ticker: 'NVDA', shares: '5127506', marketValue: '1139690759' },
      { ...blank, name: 'NASDAQ 100 INDEX SWAP BARCLAYS CAPITAL', shares: '366121', exposure: '10853353165' },
      { ...blank, name: 'Net Other Assets (Liabilities)', shares: '9707363674', marketValue: '9707363673.76' },
    ];
    const total = 36_617_542_112;
    expect(Number(holdingWeight(tqqq[0], total)).toFixed(2)).toBe('3.11');
    expect(Number(holdingWeight(tqqq[1], total)).toFixed(2)).toBe('29.64');
    expect(holdingWeight(tqqq[2], total)).toBe('—');
    expect(isWeightlessRow({ ...blank, name: 'TREASURY BILL', shares: '1', marketValue: '998429170' })).toBe(true);
    expect(isWeightlessRow({ ...blank, name: 'US 10YR NOTE (CBT) BOND 21/DEC/2026 TYZ6 COMDTY', shares: '-1557', exposure: '-164774390.6' })).toBe(false);
    expect(holdingWeight({ ...blank, name: 'NO SIDE', shares: '' }, 1)).toBe('—');
  });

  test('holdings guard: header-only, renamed weight column, broken weights, a bad weight sum and a halved sheet are rejected', () => {
    const headers = ['Name', 'Ticker', 'Weight'];
    const rows = [{ Name: 'A', Ticker: 'A', Weight: '60%' }, { Name: 'B', Ticker: 'B', Weight: '40%' }];
    expect(holdingsGuard(headers, rows, 2)).toBeNull();
    expect(holdingsGuard(headers, [['A', 'A', '60'], ['B', 'B', '40']], null)).toBeNull();
    expect(holdingsGuard([], [], 0)).toBeNull(); // nothing published before: an empty sheet is honest
    expect(holdingsGuard(headers, [], 505)).toContain('no holdings rows');
    expect(holdingsGuard(['Name', 'Ticker', 'Wt'], rows, 2)).toContain('no weight column');
    expect(holdingsGuard(headers, rows.map((row) => ({ ...row, Weight: '6\u200B0' })), 2)).toContain('numeric weight');
    const allocation = [{ Name: 'Cash&Collateral', Ticker: '-', Weight: '100' }, { Name: 'Equities', Ticker: '-', Weight: '476' }];
    expect(holdingsGuard(headers, allocation, 2)).toContain('outside 50..150');
    expect(holdingsGuard(headers, allocation, 2, ['sum'])).toBeNull();
    expect(holdingsGuard(headers, rows, 5)).toContain('less than half');
    // relaxed per fund, never brand-wide: a plain equity fund and a fund not listed yet get every check
    expect([holdingsGuardRelax('NOBL'), holdingsGuardRelax('NEWX'), holdingsGuardRelax('TQQQ'), holdingsGuardRelax('BITO'), holdingsGuardRelax('HDG')])
      .toEqual([[], [], [], ['numeric'], ['sum']]);
    // the catalog's daily objective relaxes the sum of a leveraged or inverse fund, listed or new; +1x and blank do not
    expect([['TQQQ', '+3x'], ['NEWX', '+2x'], ['NEWX', '-1x'], ['SQQQ', '-3x'], ['NEWX', '+1x'], ['NOBL', '']].map(([t, o]) => holdingsGuardRelax(t, o)))
      .toEqual([['sum'], ['sum'], ['sum'], ['numeric', 'sum'], [], []]);
  });

  test('NAV history keeps one ticker, converts shares to units; per-fund URLs and HISTORY_RANGE windows', () => {
    const rows = parseNavHistoryFile(NAV_CSV, 'NOBL');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ date: 'Sep 18 2026', nav: 55.6579, sharesOutstanding: 202_400_000, netAssets: 11_265_159_071.3158 });
    expect(navHistoryUrl('NOBL')).toBe('https://accounts.profunds.com/etfdata/ByFund/NOBL-historical_nav.csv');
    expect(holdingsUrl('NOBL')).toBe('https://accounts.profunds.com/etfdata/ByFund/NOBL-psdlyhld.csv');
    expect([historyRangeDays('max'), historyRangeDays('10y'), historyRangeDays('6m'), historyRangeDays('30d')]).toEqual([null, 3650, 180, 30]);
    const old: NavRow[] = [
      { date: 'Sep 18 2020', nav: 1, sharesOutstanding: 1, netAssets: 1 },
      { date: 'Sep 18 2026', nav: 2, sharesOutstanding: 2, netAssets: 2 },
    ];
    expect(applyHistoryRange(old, '1y').map(row => row.nav)).toEqual([2]); // the oldest rows go
    expect(applyHistoryRange(old, 'max')).toHaveLength(2);
  });

  test('Q36: the per-fund exception lines publish -, correct tickers of the same fund and the same names in other funds stay', () => {
    const us = parseSymbolNames(['ACT Symbol|Security Name|Exchange', 'SAP|SAP SE ADS|N', 'ASML|ASML Holding N.V. - New York Registry Shares|Q', 'APA|APA Corporation - Common Stock|Q',
      'AIA|iShares Asia 50 ETF|Q', 'BHP|BHP Group Limited American Depositary Shares (Each representing two Ordinary Shares)|N', 'RIO|Rio Tinto Plc Common Stock|N',
      'AMT|American Tower Corporation (REIT) Common Stock|N', 'SGML|Sigma Lithium Corporation - common shares|Q'].join('\n'));
    const row = (ticker: string, identifier: string, name: string) => ({ name, ticker, identifier, coupon: '', maturity: '', shares: '1', exposure: '', marketValue: '1' });
    const known: Array<[string, ReturnType<typeof row>]> = [
      ['EFAD', row('SAP', '4846288', 'SAP SE')], ['EFAD', row('ASML', 'B929F46', 'ASML HOLDING NV')], ['EFAD', row('APA', '6247306', 'APA GROUP')],
      ['EUDV', row('SAP', '4846288', 'SAP SE')], ['EUDV', row('ASML', 'B929F46', 'ASML HOLDING NV')], ['TINY', row('ASML', 'B929F46', 'ASML HOLDING NV')],
      ['ION', row('BHP', '6144690', 'BHP GROUP LTD')], ['ION', row('RIO', '0718875', 'RIO TINTO PLC')],
      ['TOLZ', row('APA', '6247306', 'APA GROUP')], ['TOLZ', row('AIA', 'BKX3XG2', 'AUCKLAND INTL AIRPORT LTD')],
    ];
    expect(known.map(([fund, line]) => holdingTicker(line, us, fund))).toEqual(known.map(() => '-'));
    expect(known.map(([fund, line]) => holdingTicker(line, null, fund))).toEqual(known.map(() => '-')); // also when the directory failed
    // the same fund keeps its correct U.S. tickers
    expect([holdingTicker(row('AMT', 'B7FBFL2', 'AMERICAN TOWER CORP'), us, 'TOLZ'), holdingTicker(row('SGML', 'BNM4ZD8', 'SIGMA LITHIUM CORP'), us, 'ION')]).toEqual(['AMT', 'SGML']);
    // other funds, and no fund at all, are unaffected: the U.S. lines and the same names elsewhere keep their tickers
    expect([
      holdingTicker(row('ASML', 'B908F01', 'ASML HOLDING NV-NY REG SHS'), us, 'QQQA'), holdingTicker(row('SAP', '2775135', 'SAP SE-SPONSORED ADR'), us, 'SKYU'),
      holdingTicker(row('SAP', '4846288', 'SAP SE'), us, 'NOBL'), holdingTicker(row('APA', '6247306', 'APA GROUP'), us),
    ]).toEqual(['ASML', 'SAP', 'SAP', 'APA']);
    expect(holdingsRowsForCsv([row('SAP', '4846288', 'SAP SE'), row('ASML', 'B929F46', 'ASML HOLDING NV')], ['Name', 'Ticker'], us, 'EUDV').map(r => r.Ticker)).toEqual(['-', '-']);
  });
});

describe('parsing 3', () => {
  test('performance and splits files; young funds keep empty tenors as null', () => {
    const performance = parsePerformanceFile(PERFORMANCE_CSV);
    expect(performance.size).toBe(5);
    expect(performance.get('NOBL|NAV|MONTH')).toMatchObject({ asOfDate: 'Aug 31 2026', ytd: 12.35, yr3: 9.34 });
    expect(performance.get('NOBL|MARKET|MONTH')!.yr5).toBe(6.4);
    expect(performance.get('NOBL|NAV|QUARTER')!.sinceInception).toBe(10.72);
    const young = performance.get('SPCF|MARKET|MONTH')!;
    expect([young.yr1, young.yr10, young.ytd]).toEqual([null, null, -37.24]);
    expect(cumulativeFromAnnualized(9.34, 3)).toBeCloseTo(30.7185, 3);
    expect(cumulativeFromAnnualized(null, 5)).toBeNull();
    const splits = parseSplitsFile(SPLITS_CSV);
    expect(splits.get('NOBL')![0]).toMatchObject({ splitType: 'Forward', ratio: 2, date: 'May 28 2026' });
    expect(splits.get('REW')![0].postSplitCusip).toBe('74350P451');
  });

  test('distribution summary: payouts sorted by ex-date, CSV rows; an empty year is [] or blank, any other body throws', () => {
    const rows = parseDistributionSummary(DISTRIBUTIONS_JSON);
    expect(rows).toHaveLength(2);
    expect(rows[0].exDate).toBe('Mar 25 2026');
    expect(rows[1].dividend).toBeCloseTo(0.303711, 6);
    expect(rows[0].shortTermCapGains).toBeCloseTo(0.0121, 6);
    const csv = distributionRowsForCsv(rows);
    expect([csv[1]['Ex-Date'], csv[1].Dividend, csv[0]['LT Cap Gains']]).toEqual(['24-Jun-2026', '0.303711', '—']);
    expect(parseDistributionSummary('[]')).toEqual([]); // the live answer for a year without payouts, also before inception
    expect(parseDistributionSummary(' \n')).toEqual([]);
    // a block page or an error object answered with HTTP 200 is a failed year, never an empty one
    expect(() => parseDistributionSummary('<html>Access denied</html>')).toThrow('not JSON: Access denied');
    expect(() => parseDistributionSummary('not json')).toThrow('not JSON');
    expect(() => parseDistributionSummary('{"Message":"An error has occurred."}')).toThrow('not a JSON array');
  });

  test('nasdaq symbol directory resolves listing exchanges and skips the trailer line', () => {
    const text = [
      'ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol',
      'A|Agilent Technologies, Inc. Common Stock|N|A|N|100|N|A',
      'NOBL|ProShares S&P 500 Dividend Aristocrats ETF|P|NOBL|Y|100|N|NOBL',
      'File Creation Time: 0918202600:00|||||||',
    ].join('\r\n');
    const map = parseSymbolDirectory(text, { N: 'NYSE', P: 'NYSE Arca' });
    expect([map.get('NOBL'), map.get('A'), map.size]).toEqual(['NYSE Arca', 'NYSE', 2]);
    // PS-1: a bare local ticker is kept only for a U.S. listing of the same company; swaps, futures and debt rows get '-'
    const us = parseSymbolNames(['ACT Symbol|Security Name|Exchange', 'TEL|TE Connectivity plc Ordinary Shares|N', 'NEM|Newmont Corporation|N', 'JBHT|J.B. Hunt Transport Services, Inc. - Common Stock|Q', 'GE|GE Aerospace Common Stock|N', 'BRK.B|Berkshire Hathaway Inc.|N', 'File Creation Time: 0918202600:00||'].join('\n'));
    const row = (ticker: string, identifier: string, name: string, extra: Record<string, string> = {}) => ({ name, ticker, identifier, coupon: '', maturity: '', shares: '1', exposure: '', marketValue: '1', ...extra });
    expect([
      holdingTicker(row('TEL', '4732495', 'TELENOR ASA'), us), holdingTicker(row('NEM', '5633962', 'NEMETSCHEK SE'), us), holdingTicker(row('4768', '6267058', 'OTSUKA CORP'), us),
      holdingTicker(row('JBHT', 'BYX9P26', 'HUNT (JB) TRANSPRT SVCS INC'), us), holdingTicker(row('GE', 'BL59CR9', 'GENERAL ELECTRIC'), us), holdingTicker(row('NEM', '2636607', 'NEWMONT CORP'), us),
      holdingTicker(row('BRK/B', '2073390', 'BERKSHIRE HATHAWAY INC-CL B'), us), holdingTicker(row('IQV', 'BQMJ1N6', 'IQVIA INC', { coupon: '5', maturity: '2030-01-15' }), us),
      holdingTicker(row('TEL', '4732495', 'TELENOR ASA'), null),
    ]).toEqual(['-', '-', '-', 'JBHT', 'GE', 'NEM', 'BRK/B', '-', 'TEL']);
    expect(holdingsRowsForCsv([row('TEL', '4732495', 'TELENOR ASA'), row('NEM', '2636607', 'NEWMONT CORP')], ['Name', 'Ticker'], us).map(r => r.Ticker)).toEqual(['-', 'NEM']);
  });

  test('published distribution rows read back to the same CSV rows (the merge keeps old years unchanged)', () => {
    const rows = distributionRowsForCsv(parseDistributionSummary(DISTRIBUTIONS_JSON));
    expect(rows.length).toBeGreaterThan(0);
    expect(distributionRowsForCsv(readPublishedDistributions(rows)!)).toEqual(rows);
    expect(readPublishedDistributions([{ 'Ex-Date': '\u2014' }])).toBeNull(); // unreadable: the caller walks every year
    expect(readPublishedDistributions(undefined)).toBeNull();
  });

  test('a renamed column fails the whole file (performance, holdings, NAV history) instead of turning its values into null', () => {
    const rename = (text: string, from: string, to: string): string => text.replace(from, to);
    expect(() => parsePerformanceFile(rename(PERFORMANCE_CSV, '1-Year Return', '1Y Total Return'))).toThrow('performance file: missing column "1-Year Return"');
    expect(parsePerformanceFile(rename(PERFORMANCE_CSV, '1-Year Return', '1 Year Return')).get('NOBL|NAV|MONTH')?.yr1).toBe(12.93); // known spelling
    expect(() => parseHoldingsFile(rename(HOLDINGS_CSV, ' Market Value', ' Market Val'))).toThrow('holdings file: missing column "Market Value"');
    expect(() => parseHoldingsFile(rename(HOLDINGS_CSV, 'Exposure Value (Notional + G/L)', 'Notional'))).toThrow('"Exposure Value (Notional + G/L)"');
    expect(() => parseNavHistoryFile(rename(NAV_CSV, ',NAV,', ',Net Asset Value,'), 'NOBL')).toThrow('NAV history file: missing column "NAV"');
    // the all-funds NAV file is read by header now, not by position: a moved column still lands in the right field
    const moved = NAV_CSV.split('\n').map(line => line.split(',')).map(cells => [cells[2], ...cells.slice(0, 2), ...cells.slice(3)].join(',')).join('\n');
    expect(parseNavHistoryAll(moved).get('NOBL')).toEqual(parseNavHistoryFile(NAV_CSV, 'NOBL'));
    expect(lostValueSets({ terValue: 0.35, metrics: { ytd: 1, tr1y: null } }, { terValue: null, metrics: { ytd: null, tr1y: null } })).toEqual(['expense ratio', 'returns']);
    expect(lostValueSets({ terValue: null, metrics: { ytd: null } }, { terValue: null, metrics: { ytd: null } })).toEqual([]); // honest nulls stay
    expect([hasNumericWeight([{ Weight: '—' }, { Weight: '1.73' }]), hasNumericWeight([{ Weight: '—' }])]).toEqual([true, false]);
  });
});

// ---------------------------------------------------------------------------
// metrics: nulls for young funds, one key set, basis and as-of travel together
// ---------------------------------------------------------------------------

describe('metrics', () => {
  const performance = parsePerformanceFile(PERFORMANCE_CSV);
  const inputs = {
    fund: parseFinderCatalogPage(STRATEGIC_ROW, 'strategic')[0],
    page: parseFundPage(FUND_PAGE),
    performanceNavMonth: performance.get('NOBL|NAV|MONTH'),
    performanceMarketMonth: performance.get('NOBL|MARKET|MONTH'),
    performanceNavQuarter: performance.get('NOBL|NAV|QUARTER'),
    performanceMarketQuarter: undefined,
    navRows: parseNavHistoryFile(NAV_CSV, 'NOBL'),
    holdingsRows: parseHoldingsFile(HOLDINGS_CSV).funds.get('NOBL')?.rows || [],
    holdingsAsOf: 'Sep 18 2026',
    holdingsSourceLabel: 'official ProShares daily holdings download (ByFund/NOBL-psdlyhld.csv, as of Sep 18 2026)',
    distributions: parseDistributionSummary(DISTRIBUTIONS_JSON),
    exchange: 'NYSE Arca',
    exchangeSource: 'Nasdaq Trader symbol directory (nasdaqlisted.txt + otherlisted.txt)',
    splits: parseSplitsFile(SPLITS_CSV).get('NOBL') || [],
    config: testConfig,
    catalogReadAt: '2026-09-21T00:00:00Z',
  };
  const artifacts = buildFeed(inputs);
  const entry = artifacts.entry as Record<string, any>;
  const meta = artifacts.meta as Record<string, any>;
  const entryOf = (override: Partial<typeof inputs>) => buildFeed({ ...inputs, ...override }).entry as Record<string, any>;
  const numericKeys = ['ytd', 'tr1y', 'tr3y', 'tr5y', 'tr10y', 'cagr3y', 'cagr5y', 'cagr10y', 'siAnn', 'dividendYield', 'secYield'];

  test('index entry carries the columns the browser reads', () => {
    expect(entry).toMatchObject({
      ticker: 'NOBL', category: 'Equity', terValue: 0.35, terNetValue: 0.35, terGrossValue: 0.35, nav: '$55.66', aumValue: 11_265_159_071.3158,
      exchange: 'NYSE Arca', closePrice: '$55.66', premiumDiscount: '0.00%', distributionFrequency: 'Quarterly', holdings: 3, history: 2,
    });
    expect(entry.distributions).toMatchObject({ frequency: 'Quarterly', exDate: 'Jun 24 2026', dividend: '0.3037' });
    expect(entry.metrics).toMatchObject({ ytd: 12.35, secYield: 2.09, secYieldText: '2.09%' });
    expect(entry.metrics.secYieldKind).toContain('official ProShares SEC 30-Day Yield');
    expect(meta.identifiers).toMatchObject({ cusip: '74348A467', isin: null });
    expect(meta.source.holdingsSource).toContain('psdlyhld.csv');
    expect(meta.holdings.asOf).toBe('2026-09-18');
    for (const row of artifacts.holdingsRows) expect(Object.keys(row)).toEqual(artifacts.holdingsHeaders);
    for (const row of artifacts.historyRows) expect(Object.keys(row)).toEqual(artifacts.historyHeaders);
  });

  test('every row has the same metrics keys (numbers or null), ending with returnsBasis then performanceAsOf', () => {
    const young = { ...inputs.performanceNavMonth!, inceptionDate: 'Mar 01 2026', yr1: 0, yr3: 0, yr5: 0, yr10: 0, sinceInception: 9 };
    const rows = [entry, entryOf({ performanceNavMonth: young }), entryOf({ performanceNavMonth: undefined })];
    const keys = Object.keys(entry.metrics);
    expect(keys.slice(-2)).toEqual(['returnsBasis', 'performanceAsOf']);
    const rebuilt = rowFromMeta(meta) as Record<string, any>;
    for (const row of [...rows, rebuilt]) {
      expect(Object.keys(row.metrics)).toEqual(keys);
      for (const key of numericKeys) expect(typeof row.metrics[key] === 'number' || row.metrics[key] === null, key).toBe(true);
      expect(String(row.metrics.returnsBasis).length).toBeGreaterThan(1);
    }
  });

  test('returnsBasis and performanceAsOf travel together: ISO table date, null when there is no table', () => {
    expect(entry.metrics.returnsBasis).toContain('official ProShares performance file');
    expect(entry.metrics.performanceAsOf).toBe('2026-08-31'); // the table date, not the NAV date (Sep 18)
    const without = entryOf({ performanceNavMonth: undefined });
    expect(without.metrics.performanceAsOf).toBeNull();
    expect(without.metrics.returnsBasis.length).toBeGreaterThan(1);
    for (const key of ['ytd', 'tr1y', 'tr3y', 'cagr3y', 'siAnn']) expect(without.metrics[key]).toBeNull();
    expect(performanceAsOfIso({ asOfDate: '—' } as any)).toBeNull();
    expect(performanceAsOfIso(undefined)).toBeNull();
    const row = rowFromMeta(meta) as Record<string, any>;
    expect(row.metrics.performanceAsOf).toBe(entry.metrics.performanceAsOf);
    expect(row.dataFile).toBe('./funds/NOBL/meta.json');
    for (const key of ['dividendYieldBasis', 'dividendYieldBasisText', 'dividendYieldComputed', 'secYieldKind']) expect(row.metrics[key]).toEqual(entry.metrics[key]);
    expect([row.aumValue, row.holdings, row.history]).toEqual([entry.aumValue, entry.holdings, entry.history]);
  });

  test('dividendYieldBasis: a code per yield source, null with a null yield, same key set on fresh, rebuilt and legacy rows', () => {
    expect(entry.metrics.dividendYield).toBe(2.01);
    expect(entry.metrics.dividendYieldBasis).toBe('official-trailing-12m');
    const indicatedEntry = entryOf({ page: { ...inputs.page, twelveMonthYield: null, twelveMonthYieldText: '—' } });
    expect([indicatedEntry.metrics.dividendYield === null, indicatedEntry.metrics.dividendYieldBasis]).toEqual([false, 'indicated']);
    const none = entryOf({ page: { ...inputs.page, distributionFrequency: '', twelveMonthYield: null, twelveMonthYieldText: '—' } });
    expect([none.metrics.dividendYield, none.metrics.dividendYieldBasis]).toEqual([null, null]);
    expect([dividendYieldBasisCode(2, null), dividendYieldBasisCode(null, 1), dividendYieldBasisCode(null, null)]).toEqual(['official-trailing-12m', 'indicated', null]);
    const keys = (row: Record<string, any>) => Object.keys(row.metrics).sort();
    const rebuilt = rowFromMeta(buildFeed(inputs).meta) as Record<string, any>;
    expect(rebuilt.metrics.dividendYieldBasis).toBe('official-trailing-12m');
    const legacyMeta = JSON.parse(JSON.stringify(buildFeed(inputs).meta));
    delete legacyMeta.yields.effectiveYieldBasisCode;
    const legacy = rowFromMeta(legacyMeta) as Record<string, any>;
    expect(legacy.metrics.dividendYieldBasis).toBe('official-trailing-12m');
    expect(keys(legacy)).toEqual(keys(entry));
    expect(keys(rebuilt)).toEqual(keys(entry));
    expect(typeof rebuilt.metrics.dividendYieldBasisText).toBe('string');
    // legacy index rows: free text moves out, the code follows the yield
    const old = (extra: Record<string, unknown>) => migrateYieldBasis({ dividendYieldBasis: 'x', dividendYieldText: 't', ...extra });
    expect(old({ dividendYield: 1, dividendYieldBasis: 'official ProShares 12-Month Yield (page distributions block)' }).dividendYieldBasis).toBe('official-trailing-12m');
    expect(old({ dividendYield: 1, dividendYieldBasis: 'indicated yield computed by the updater', dividendYieldComputed: true }).dividendYieldBasis).toBe('indicated');
    expect(old({ dividendYield: 1, dividendYieldBasis: 'something else' }).dividendYieldBasis).toBe('official-other');
    const gone = old({ dividendYield: null, dividendYieldBasis: 'not published by ProShares' });
    expect([gone.dividendYieldBasis, gone.dividendYieldBasisText]).toEqual([null, 'not published by ProShares']);
  });

  test('young fund: horizons longer than its age and siAnn under one year are null, never a placeholder 0', () => {
    const young = { ...inputs.performanceNavMonth!, inceptionDate: 'Mar 01 2026', asOfDate: 'Aug 31 2026', yr1: 0, yr3: 0, yr5: 0, yr10: 0, sinceInception: 9 };
    const metrics = entryOf({ performanceNavMonth: young }).metrics;
    for (const key of ['tr1y', 'tr3y', 'tr5y', 'tr10y', 'cagr3y', 'cagr5y', 'cagr10y', 'siAnn']) expect(metrics[key], key).toBeNull();
    expect(tenorAvailable({ ...young, inceptionDate: 'Aug 01 2023' }, 3)).toBe(true);
    expect(tenorAvailable({ ...young, inceptionDate: 'Aug 01 2024' }, 3)).toBe(false);
    // calendar anniversary (inclusive), no 5-day slack: 3 years on Aug 31 2026 only from an Aug 31 2023 inception
    expect([tenorAvailable({ ...young, inceptionDate: 'Aug 31 2023' }, 3), tenorAvailable({ ...young, inceptionDate: 'Sep 03 2023' }, 3)]).toEqual([true, false]);
    expect(tenorAvailable(undefined, 1)).toBe(false);
  });
});

describe('metrics 2', () => {
  const performance = parsePerformanceFile(PERFORMANCE_CSV);
  const inputs = {
    fund: parseFinderCatalogPage(STRATEGIC_ROW, 'strategic')[0],
    page: parseFundPage(FUND_PAGE),
    performanceNavMonth: performance.get('NOBL|NAV|MONTH'),
    performanceMarketMonth: performance.get('NOBL|MARKET|MONTH'),
    performanceNavQuarter: performance.get('NOBL|NAV|QUARTER'),
    performanceMarketQuarter: undefined,
    navRows: parseNavHistoryFile(NAV_CSV, 'NOBL'),
    holdingsRows: parseHoldingsFile(HOLDINGS_CSV).funds.get('NOBL')?.rows || [],
    holdingsAsOf: 'Sep 18 2026',
    holdingsSourceLabel: 'official ProShares daily holdings download (ByFund/NOBL-psdlyhld.csv, as of Sep 18 2026)',
    distributions: parseDistributionSummary(DISTRIBUTIONS_JSON),
    exchange: 'NYSE Arca',
    exchangeSource: 'Nasdaq Trader symbol directory (nasdaqlisted.txt + otherlisted.txt)',
    splits: parseSplitsFile(SPLITS_CSV).get('NOBL') || [],
    config: testConfig,
    catalogReadAt: '2026-09-21T00:00:00Z',
  };
  const artifacts = buildFeed(inputs);
  const entry = artifacts.entry as Record<string, any>;
  const meta = artifacts.meta as Record<string, any>;
  const entryOf = (override: Partial<typeof inputs>) => buildFeed({ ...inputs, ...override }).entry as Record<string, any>;

  test('derived total returns sit next to the published annualized ones', () => {
    expect(entry.metrics.cagr3y).toBe(9.34);
    expect(entry.metrics.tr3y).toBeCloseTo(30.7185, 3);
    expect(entry.metrics.tr5y).toBeCloseTo(36.2385, 3);
    expect(entry.metrics.tr10y).toBeCloseTo(158.903, 3);
  });

  test('TER: one published ratio serves as gross and net; geared pages map gross, net and the footnote', () => {
    expect(inputs.page).toMatchObject({ expenseRatio: 0.35, grossExpenseRatio: 0.35, netExpenseRatio: 0.35, expenseRatioFootnote: '' });
    const geared = parseFundPage(`
<span id="snapshot-grossExpenseRatio" class="about-fund__list-value d-inline-block">0.97%</span>
<span id="snapshot-netExpenseRatio" class="about-fund__list-value d-inline-block">0.82%</span>`);
    expect([geared.grossExpenseRatio, geared.netExpenseRatio, geared.expenseRatio]).toEqual([0.97, 0.82, 0.82]);
    const mapped = entryOf({ page: { ...inputs.page, ...geared } });
    expect([mapped.terGrossValue, mapped.terNetValue, mapped.terValue]).toEqual([0.97, 0.82, 0.82]);
    const waived = parseFundPage('<li><span class="about-fund__list-label">Net Expense Ratio</span> <span id="snapshot-netExpenseRatio" class="about-fund__list-value">1.17%*</span></li>');
    expect([waived.netExpenseRatio, waived.netExpenseRatioText, waived.expenseRatioFootnote]).toEqual([1.17, '1.17%', '*']);
  });

  test('yields: official, indicated and absent values keep honest nulls and provenance', () => {
    const noSec = buildFeed({ ...inputs, page: { ...inputs.page, sec30DayYield: null, sec30DayYieldText: '—' } });
    const noSecEntry = noSec.entry as Record<string, any>;
    expect(noSecEntry.metrics.secYield).toBeNull();
    expect(noSecEntry.metrics.secYieldKind).toBe('not published on this fund page (data limitation)');
    expect((noSec.meta as Record<string, any>).yields.secYield).toBeNull();
    const noFrequency = { ...inputs.page, distributionFrequency: '', twelveMonthYield: null, twelveMonthYieldText: '—' };
    expect(entryOf({ page: noFrequency }).metrics.dividendYield).toBeNull();
    expect(entryOf({ page: noFrequency }).metrics.dividendYieldBasisText).toContain('no payment frequency is published');
    expect(entryOf({ page: noFrequency, distributions: [] }).metrics.dividendYieldBasisText).toContain('no distributions yet');
    expect(resolveDividendYield(2.01, 0.303711, 'Quarterly', 55.66).effective).toBe(2.01);
    const indicated = resolveDividendYield(null, 0.15596, 'Quarterly', 78.62);
    expect(indicated.effective).toBe(indicated.indicated);
    expect(indicatedYield(0.303711, 'Quarterly', 55.66)).toBeCloseTo(2.1825, 3);
    expect(indicatedYield(null, 'Quarterly', 55.66)).toBeNull();
    expect(indicatedYield(0.303711, 'Quarterly', null)).toBeNull();
    expect(normalizeDistributionFrequency('Semi-Annual')).toBe('Semi-annually');
    expect(normalizeDistributionFrequency('')).toBe('—');
    expect([paymentsPerYear('Weekly'), paymentsPerYear('Monthly'), paymentsPerYear('Irregular'), paymentsPerYear('—')]).toEqual([52, 12, null, null]);
    const bounded = readConfig({ DIVIDEND_YIELD: '0.5:1' }).dividendYieldRange;
    expect(matchesRange(indicated.effective, bounded)).toBe(true);
    expect(matchesRange(null, bounded)).toBe(false);
  });

  test('AUM text and aumValue come from one source', () => {
    const skewed = buildFeed({ ...inputs, page: { ...inputs.page, netAssetsText: '$1', netAssetsValue: 1 } });
    const e = skewed.entry as Record<string, any>;
    expect(e.aum).toBe(formatAumDisplay(e.aumValue));
    expect((skewed.meta as Record<string, any>).aum.display).toBe(formatAumDisplay(e.aumValue));
  });
});

// ---------------------------------------------------------------------------
// pipeline: mocked fetch, a 3-fund catalog, a per-test temp copy of the updater
// ---------------------------------------------------------------------------

type Updater = typeof import('./update-data');
const FUNDS: Record<string, 'strategic' | 'geared'> = { IGHG: 'strategic', NOBL: 'strategic', TQQQ: 'geared' };
const TICKERS = Object.keys(FUNDS);
const FUND_STAGE = /our-etfs\/(?:strategic|leveraged-and-inverse)\/|ByFund\/|distributionsummary/;

const catalogRow = (ticker: string, kind: 'strategic' | 'geared'): string =>
  kind === 'strategic'
    ? STRATEGIC_ROW.replace(/NOBL/g, ticker).replace(/nobl/g, ticker.toLowerCase())
    : GEARED_ROW.replace(/TQQQ/g, ticker).replace(/tqqq/g, ticker.toLowerCase());
// four weighted positions and the unweighted Net Other Assets line: a sheet that passes every guard check (no fund is relaxed by default)
const holdingsCsvFor = (tickers: string[]): string =>
  [...HOLDINGS_CSV.split('\n').slice(0, 4), ...tickers.flatMap(t => [
    `"${t}","ProShares ${t}","BDX","2087807","BECTON DICKINSON AND CO",,,1079626,,195347528.4,`,
    `"${t}","ProShares ${t}","MDT","BTN1Y11","MEDTRONIC PLC",,,2019274,,186035713.6,`,
    `"${t}","ProShares ${t}","KO","2206657","COCA-COLA CO",,,2500000,,175000000,`,
    `"${t}","ProShares ${t}","PG","2704407","PROCTER & GAMBLE CO",,,1100000,,170000000,`,
    `"${t}","ProShares ${t}","","","NET OTHER ASSETS (LIABILITIES)",,,27861053,,27861053.4,`,
  ])].join('\n');
const navCsvFor = (ticker: string): string =>
  NAV_CSV.replace(/NOBL/g, ticker) + `09/18/2020,ProShares ${ticker},${ticker},40,40,0,0,100000,4000000000\n`;

// the swing block's daily chart (period1=0): 300 closes rising 0.1 a day from 2025-01-02
const SWING_CHART_URL = /query1\.finance\.yahoo\.com\/v8\/finance\/chart\/[^?]+\?period1=0&period2=\d+&interval=1d&includePrePost=false/;
const swingChart = () => ({ chart: { result: [{ meta: { dataGranularity: '1d', firstTradeDate: Date.UTC(2025, 0, 2) / 1000 }, events: { dividends: { [Date.UTC(2025, 9, 20) / 1000]: { amount: 0.25, date: Date.UTC(2025, 9, 20) / 1000 } } }, timestamp: Array.from({ length: 300 }, (_, i) => Date.UTC(2025, 0, 2) / 1000 + i * 86_400), indicators: { quote: [{ close: Array.from({ length: 300 }, (_, i) => Math.round((40 + i / 10) * 100) / 100) }], adjclose: [{ adjclose: Array.from({ length: 300 }, (_, i) => Math.round((40 + i / 10) * 100) / 100) }] } }] } });

type FeedOptions = { fail?: (url: string) => boolean; barrier?: number; distributionYears?: number[] };
type FeedState = { urls: string[]; inFlight: number; peak: number };

/** Installs a mocked fetch serving a complete 3-fund ProShares feed; `fail` answers 404 for matching URLs. */
function mockFeed(options: FeedOptions = {}): FeedState {
  const state: FeedState = { urls: [], inFlight: 0, peak: 0 };
  const year = new Date().getUTCFullYear();
  let latch: () => void = () => {};
  const released = new Promise<void>(resolve => { latch = resolve; });
  if (options.barrier) realSetTimeout(latch, 1500); // safety net only: a broken pool then fails on `peak`
  const body = (url: string): string | null => {
    if (url === STRATEGIC_FINDER_URL) return TICKERS.filter(t => FUNDS[t] === 'strategic').map(t => catalogRow(t, 'strategic')).join('');
    if (url === GEARED_FINDER_URL) return TICKERS.filter(t => FUNDS[t] === 'geared').map(t => catalogRow(t, 'geared')).join('');
    if (url === HOLDINGS_ALL_URL) return holdingsCsvFor(TICKERS);
    if (url === PERFORMANCE_URL) return PERFORMANCE_CSV;
    if (url === SPLITS_URL) return SPLITS_CSV;
    if (url === NAV_HISTORY_ALL_URL || url === NASDAQ_LISTED_URL || url === NASDAQ_OTHER_LISTED_URL) return null;
    if (/our-etfs\/(?:strategic|leveraged-and-inverse)\/\w+$/.test(url)) return FUND_PAGE;
    const file = url.match(/ByFund\/(\w+)-(historical_nav|psdlyhld)\.csv$/);
    if (file) return file[2] === 'psdlyhld' ? holdingsCsvFor([file[1]]) : navCsvFor(file[1]);
    const dist = url.match(/distributionsummary\?fund=\w+&year=(\d+)/);
    if (dist && options.distributionYears) {
      return options.distributionYears.includes(Number(dist[1])) ? DISTRIBUTIONS_JSON.replace(/\d{4}(-\d\d-\d\dT)/g, `${dist[1]}$1`) : '[]';
    }
    // the sample year moves to the asked year: the endpoint never answers a year with ex-dates of another one
    if (dist) return Number(dist[1]) === year ? DISTRIBUTIONS_JSON.replace(/\d{4}(-\d\d-\d\dT)/g, `${year}$1`) : '[]';
    if (SWING_CHART_URL.test(url)) return JSON.stringify(swingChart());
    return null;
  };
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    state.urls.push(url);
    const staged = FUND_STAGE.test(url);
    if (staged) { state.inFlight++; state.peak = Math.max(state.peak, state.inFlight); }
    try {
      if (staged) {
        if (options.barrier && state.inFlight >= options.barrier) latch();
        await (options.barrier ? released : new Promise(resolve => realSetTimeout(resolve, 1)));
      }
      const text = options.fail?.(url) ? null : body(url);
      return text === null ? new Response('missing', { status: 404, statusText: 'Not Found' }) : new Response(text);
    } finally {
      if (staged) state.inFlight--;
    }
  }) as unknown as typeof fetch;
  return state;
}

type Repo = { mod: Updater; api: string; run: (override?: Partial<UpdaterConfig>) => Promise<void> };

/** Runs `fn` against a fresh temp copy of the updater, so main() writes into a temp api/ tree, removed afterwards. */
async function withRepo<T>(fn: (repo: Repo) => Promise<T>): Promise<T> {
  const root = mkdtempSync(path.join(os.tmpdir(), 'proshares-test-'));
  try {
    mkdirSync(path.join(root, 'scripts'));
    for (const name of ['update-data.ts', 'update-data.config.json']) copyFileSync(new URL(`./${name}`, pathToFileURL(__filename).href), path.join(root, 'scripts', name));
    mkdirSync(path.join(root, 'src'));
    copyFileSync(path.join(__dirname, '..', 'src', 'holding-ticker.ts'), path.join(root, 'src', 'holding-ticker.ts'));
    const mod = (await import(pathToFileURL(path.join(root, 'scripts', 'update-data.ts')).href)) as Updater;
    quiet();
    return await fn({ mod, api: path.join(root, 'api', 'proshares'), run: override => mod.main({ ...testConfig, ...override }) });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Every file under `dir`, sorted, as path -> mtime + content: equal snapshots mean nothing was written. */
function snapshot(dir: string, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(path.join(dir, prefix)).sort()) {
    const relative = path.join(prefix, name);
    const stat = statSync(path.join(dir, relative));
    if (stat.isDirectory()) Object.assign(out, snapshot(dir, relative));
    else out[relative] = `${stat.mtimeMs}:${readFileSync(path.join(dir, relative), 'utf8')}`;
  }
  return out;
}
const readIndex = (api: string): { funds: Record<string, any>[] } => JSON.parse(readFileSync(path.join(api, 'index.json'), 'utf8'));
const tickersIn = (api: string): string[] => readIndex(api).funds.map(fund => String(fund.ticker));

describe('pipeline', () => {
  test('a full run publishes every fund with a complete row and its meta file', async () => {
    const feed = mockFeed();
    await withRepo(async ({ api, run }) => {
      await run();
      const { funds } = readIndex(api);
      expect(funds.map(fund => fund.ticker)).toEqual(TICKERS);
      for (const row of funds) {
        expect(row.dataFile).toBe(`./funds/${row.ticker}/meta.json`);
        expect(existsSync(path.join(api, 'funds', row.ticker, 'meta.json'))).toBe(true);
        expect(row.metrics.returnsBasis.length).toBeGreaterThan(1);
        // the 52-week range keys from the published history pages (shared range-52w block)
        expect(Object.keys(row.metrics)).toEqual(expect.arrayContaining(['week52Low', 'week52High', 'range52w', 'range52wClose', 'range52wAsOf', 'range52wSince', 'range52wBasis']));
      }
      // the swing keys from the Yahoo daily closes (period1=0) of the funds the run updated (swing block)
      const SWING_KEYS = ['pctFrom52wHigh', 'athPrice', 'athDate', 'athBasis', 'pctFromAth', 'volatility1y', 'sigmaFromMean60d', 'high60d', 'low60d'];
      for (const row of funds) expect(Object.keys(row.metrics).slice(-51, -42)).toEqual(SWING_KEYS);
      for (const row of funds) expect(Object.keys(row.metrics).slice(-42, -34)).toEqual(['dividendRate', 'dividendGrowth', 'dividendGrowth3y', 'dividendGrowth5y', 'dividendStreak', 'dividendCut10y', 'paymentsPerYear', 'payFrequency']);
      // the 32 benchmark keys against SPY and QQQ (benchmark block) sit before the returns pair, read from the same chart request
      for (const row of funds) expect(Object.keys(row.metrics).slice(-34, -2)).toEqual(['perf1y', 'perf3y', 'perf5y', 'perf10y', 'perfSi', 'maxDrawdown1y', 'maxDrawdown3y', 'maxDrawdown5y', 'maxDrawdown10y', 'vsSpy1y', 'vsSpy3y', 'vsSpy5y', 'vsSpy10y', 'beta1ySpy', 'corr1ySpy', 'upCapture3ySpy', 'downCapture3ySpy', 'relStrength3mSpy', 'stressReturnSpy', 'stressBasisSpy', 'vsQqq1y', 'vsQqq3y', 'vsQqq5y', 'vsQqq10y', 'beta1yQqq', 'corr1yQqq', 'upCapture3yQqq', 'downCapture3yQqq', 'relStrength3mQqq', 'stressReturnQqq', 'stressBasisQqq', 'benchmarkAsOf']);
      expect(feed.urls.filter(url => SWING_CHART_URL.test(url)).map(url => /chart\/([^?]+)/.exec(url)?.[1]).sort()).toEqual([...TICKERS, 'QQQ', 'SPY'].sort()); // exactly the SPY and the QQQ chart more than before, no request per fund
      const byTicker = Object.fromEntries(funds.map(fund => [fund.ticker, fund]));
      expect([byTicker.NOBL.metrics.athBasis, byTicker.NOBL.metrics.athPrice, byTicker.NOBL.metrics.high60d, byTicker.NOBL.metrics.volatility1y]).toEqual(['daily closes since 2025-01-02', 69.9, 69.9, expect.any(Number)]);
      expect([byTicker.NOBL.metrics.dividendRate, byTicker.NOBL.metrics.dividendGrowth, byTicker.NOBL.metrics.dividendGrowth3y, byTicker.NOBL.metrics.dividendGrowth5y, byTicker.NOBL.metrics.dividendStreak, byTicker.NOBL.metrics.dividendCut10y, byTicker.NOBL.metrics.paymentsPerYear, byTicker.NOBL.metrics.payFrequency]).toEqual([0.25, null, null, null, null, null, 1, null]);
      // 300 mocked daily bars (the benchmarks answer the same ones): beta and correlation 1, relative strength 0, the horizons null
      expect([byTicker.NOBL.metrics.beta1ySpy, byTicker.NOBL.metrics.corr1ySpy, byTicker.NOBL.metrics.relStrength3mQqq, byTicker.NOBL.metrics.perf1y, byTicker.NOBL.metrics.vsSpy1y]).toEqual([1, 1, 0, null, null]);
      expect(byTicker.NOBL.metrics.ytd).toBe(12.35);
      expect(byTicker.IGHG.metrics.ytd).toBeNull(); // no performance row: null, never 0
      expect(byTicker.IGHG.metrics.performanceAsOf).toBeNull();
      // ranges.json (price-ranges block, tap mode) from the same chart, no extra request: the 300 mocked daily closes cover 1W to 6M, 1Y and longer are null
      const ranges = JSON.parse(readFileSync(path.join(api, 'ranges.json'), 'utf8'));
      expect([ranges.windows, ranges.counts, Object.keys(ranges.ranges)]).toEqual([['1W', '1M', '1Q', '6M', '1Y', '2Y', '3Y', '5Y', '10Y'], { symbols: 3 }, ['IGHG', 'NOBL', 'TQQQ']]);
      expect(ranges.ranges.NOBL).toEqual({ asOf: '2025-10-28', close: 69.9, since: '2025-01-02', low: [69.2, 66.9, 60.7, 51.6, null, null, null, null, null], high: [69.9, 69.9, 69.9, 69.9, null, null, null, null, null] });
      // candles.json (candles block, tap mode) from the same chart: the 300 mocked daily closes rise 0.1 a calendar day from 40 on 2025-01-02 to 69.9 on 2025-10-28 (a Tuesday)
      const candles = JSON.parse(readFileSync(path.join(api, 'candles.json'), 'utf8'));
      expect([candles.timeframes, candles.counts, Object.keys(candles.candles)]).toEqual([['D', 'W', 'M', 'Q', 'Y'], { symbols: 3 }, Object.keys(ranges.ranges)]);
      expect(candles.candles.NOBL).toEqual({ asOf: '2025-10-28', close: 69.9, since: '2025-01-02', D: [['2025-10-26', 69.7, 69.7, 69.7], ['2025-10-27', 69.8, 69.8, 69.8], ['2025-10-28', 69.9, 69.9, 69.9]], W: [['2025-10-13', 68.4, 69, 69], ['2025-10-20', 69.1, 69.7, 69.7], ['2025-10-27', 69.8, 69.9, 69.9]], M: [['2025-08-01', 61.1, 64.1, 64.1], ['2025-09-01', 64.2, 67.1, 67.1], ['2025-10-01', 67.2, 69.9, 69.9]], Q: [['2025-04-01', 48.9, 57.9, 57.9], ['2025-07-01', 58, 67.1, 67.1], ['2025-10-01', 67.2, 69.9, 69.9]], Y: [null, null, ['2025-01-01', 40, 69.9, 69.9]], ath: [[64.1, '2025-08-31'], [67.1, '2025-09-30']] });
      expect(process.exitCode).not.toBe(1);
    });
  });

  test('a filtered run (one ticker, batch size, filter, lost index) never shrinks the feed', async () => {
    mockFeed();
    await withRepo(async ({ api, run }) => {
      await run();
      const before = snapshot(path.join(api, 'funds'));
      await run({ tickers: ['NOBL'] });
      expect(tickersIn(api)).toEqual(TICKERS);
      expect(snapshot(path.join(api, 'funds'))).toEqual(before);
      await run({ maxFetches: 1 });
      expect(tickersIn(api)).toEqual(TICKERS);
      await run({ terRange: { min: 5, max: undefined } });
      expect(tickersIn(api)).toEqual(TICKERS);
      rmSync(path.join(api, 'index.json'));
      await run({ tickers: ['TQQQ'] });
      expect(tickersIn(api)).toEqual(TICKERS); // rebuilt from every funds/*/meta.json
    });
  });

  test('a second identical run writes nothing (zero diff)', async () => {
    mockFeed();
    await withRepo(async ({ api, run }) => {
      await run();
      const first = snapshot(api);
      expect(Object.keys(first).length).toBeGreaterThan(TICKERS.length * 3);
      await run();
      expect(snapshot(api)).toEqual(first);
    });
  });

  test('a failed source keeps the fund exactly as published', async () => {
    await withRepo(async ({ api, run }) => {
      mockFeed();
      await run();
      const published = snapshot(api);
      mockFeed({ fail: url => url.includes('/strategic/nobl') });
      await run();
      expect(snapshot(api)).toEqual(published);
      expect(tickersIn(api)).toEqual(TICKERS);
      expect(process.exitCode).not.toBe(1); // one failed fund among three is not a failed run
      mockFeed({ fail: url => url === PERFORMANCE_URL });
      await run();
      expect(snapshot(api)).toEqual(published);
      expect(process.exitCode).toBe(1); // every fund failed
    });
  });

  test('a fresh holdings download that fails the holdings guard (cut after its first position) keeps the fund exactly as published', async () => {
    const sheet = (rows: string[]): string => [...HOLDINGS_CSV.split('\n').slice(0, 4), ...rows].join('\n');
    const full = [
      '"TQQQ","ProShares UltraPro QQQ","NVDA","2379504","NVIDIA CORP",,,5127506,,1139690759,',
      '"TQQQ","ProShares UltraPro QQQ","AAPL","2046251","APPLE INC",,,3000000,,900000000,',
      '"TQQQ","ProShares UltraPro QQQ","MSFT","2588173","MICROSOFT CORP",,,2000000,,800000000,',
      '"TQQQ","ProShares UltraPro QQQ","","","NASDAQ 100 INDEX SWAP BARCLAYS CAPITAL",,,366121,10853353165,,',
      '"TQQQ","ProShares UltraPro QQQ","","","NET OTHER ASSETS (LIABILITIES)",,,9707363674,,9707363673.76,',
    ];
    const serve = (rows: string[]): void => {
      mockFeed();
      const feed = globalThis.fetch;
      globalThis.fetch = (async (input: unknown, init?: RequestInit) => (String(input).endsWith('ByFund/TQQQ-psdlyhld.csv') ? new Response(sheet(rows)) : feed(String(input), init))) as unknown as typeof fetch;
    };
    await withRepo(async ({ api, run }) => {
      serve(full);
      await run();
      const published = snapshot(api);
      expect(readIndex(api).funds.find(fund => fund.ticker === 'TQQQ')?.holdings).toBe(5);
      serve(full.slice(0, 1));
      await run({ tickers: ['TQQQ'] });
      expect(snapshot(api)).toEqual(published);
      expect(process.exitCode).toBe(1); // the only selected fund failed
      // NOBL has no relax entry: a download whose market values are gone (no weights) is rejected as well
      process.exitCode = 0;
      const feed = globalThis.fetch;
      const noValues = holdingsCsvFor(['NOBL']).replace(/,[\d.]+,$/gm, ',,');
      globalThis.fetch = (async (input: unknown, init?: RequestInit) => (String(input).endsWith('ByFund/NOBL-psdlyhld.csv') ? new Response(noValues) : feed(String(input), init))) as unknown as typeof fetch;
      await run({ tickers: ['NOBL'] });
      expect(snapshot(api)).toEqual(published);
      expect(process.exitCode).toBe(1);
    });
  });
});

describe('pipeline 2', () => {
  test('a geared fund passes the weight sum by its catalog objective without a relax entry, a strategic fund with the same sheet does not', async () => {
    // four equities (96%) plus a swap (199%): about 295% in all, normal for a +3x fund, broken for an unlevered one
    const swapSheet = (ticker: string): string => `${holdingsCsvFor([ticker])}\n"${ticker}","ProShares ${ticker}","","","NASDAQ 100 INDEX SWAP BARCLAYS CAPITAL",,,366121,1500000000,,`;
    mockFeed();
    const feed = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      const file = /ByFund\/(TQQQ|NOBL)-psdlyhld\.csv$/.exec(String(input));
      return file ? new Response(swapSheet(file[1])) : feed(String(input), init);
    }) as unknown as typeof fetch;
    await withRepo(async ({ api, run }) => {
      await run({ tickers: ['TQQQ', 'NOBL'] });
      const byTicker = Object.fromEntries(readIndex(api).funds.map(fund => [fund.ticker, fund]));
      expect(byTicker.TQQQ.dailyObjective).toBe('+3x');
      expect(byTicker.TQQQ.holdings).toBe(6);
      // rejected by the sum check: no files, but a catalog-only row like any new fund whose source failed
      expect(existsSync(path.join(api, 'funds', 'NOBL', 'meta.json'))).toBe(false);
      expect(byTicker.NOBL).toMatchObject({ dataFile: null, holdings: 0, history: 0 });
      expect(Object.keys(byTicker.NOBL.metrics)).toEqual(Object.keys(byTicker.TQQQ.metrics));
      expect(Object.values(byTicker.NOBL.metrics).filter(value => typeof value === 'number')).toEqual([]);
      expect(byTicker.NOBL.metrics.returnsBasis.length).toBeGreaterThan(1);
      expect(process.exitCode).not.toBe(1); // one of two selected funds failed
    });
  });

  test('a closed fund is never fetched or reported failed: its files stay as published, its index row says closed, a rerun writes nothing', async () => {
    await withRepo(async ({ mod, api, run }) => {
      const entry = { ticker: 'NOBL', closed: '2026-10-01', source: 'https://www.sec.gov/Archives/edgar/data/1/notice.htm' };
      expect(() => mod.closedFund([{ ...entry, closed: 'soon' }], 'NOBL')).toThrow('CLOSED_FUNDS');
      expect(mod.closedFund(mod.CLOSED_FUNDS, 'UCYB')?.closed).toBe('2026-10-12');
      expect(mod.closedFund([entry], 'nobl')).toEqual(entry);
      mockFeed();
      await run();
      const first = snapshot(api);
      const dataFile = readIndex(api).funds.find(fund => fund.ticker === 'NOBL')?.dataFile;
      // the guard would reject these holdings (no market values, so no weights)
      const feed = mockFeed();
      const inner = globalThis.fetch;
      const noValues = holdingsCsvFor(['NOBL']).replace(/,[\d.]+,$/gm, ',,');
      globalThis.fetch = (async (input: unknown, init?: RequestInit) => (String(input).endsWith('ByFund/NOBL-psdlyhld.csv') ? new Response(noValues) : inner(String(input), init))) as unknown as typeof fetch;
      mod.CLOSED_FUNDS.push(entry);
      try {
        await run({ tickers: ['NOBL'] });
        expect(feed.urls.filter(url => /nobl/i.test(url))).toEqual([]);
        expect(process.exitCode).not.toBe(1);
        const closed = snapshot(api);
        for (const file of Object.keys(first)) if (file !== 'index.json') expect([file, closed[file]]).toEqual([file, first[file]]);
        const rows = readIndex(api).funds;
        expect(rows.map(row => row.ticker)).toEqual(TICKERS);
        expect(rows.find(row => row.ticker === 'NOBL')).toMatchObject({ status: 'closed', closedDate: '2026-10-01', closedSource: entry.source, dataFile });
        expect(rows.filter(row => row.status === 'closed')).toHaveLength(1);
        await run();
        expect(snapshot(api)).toEqual(closed);
        // the live catalog drops the fund: its row survives and a one-ticker run of it is still accepted
        globalThis.fetch = (async (input: unknown, init?: RequestInit) => (String(input) === STRATEGIC_FINDER_URL ? new Response(catalogRow('IGHG', 'strategic')) : inner(String(input), init))) as unknown as typeof fetch;
        await run({ tickers: ['NOBL'] });
        expect(snapshot(api)).toEqual(closed);
        // on the REMOVED_FUNDS list: a run with TICKERS keeps it, a full run drops its row and files, and the next one does not bring it back
        mod.REMOVED_FUNDS.push('NOBL');
        await run({ tickers: ['NOBL'] });
        expect(readIndex(api).funds.map(row => row.ticker)).toEqual(TICKERS);
        mockFeed(); // the catalog lists it again
        for (let i = 0; i < 2; i++) {
          await run();
          expect(readIndex(api).funds.map(row => row.ticker)).toEqual(TICKERS.filter(ticker => ticker !== 'NOBL'));
          expect(Object.keys(snapshot(api)).filter(file => file.includes('NOBL'))).toEqual([]);
        }
        // a fund that is not launched yet has no row until it has data
        const rows0 = [{ ticker: 'NSCU', dataFile: null }, { ticker: 'SBEA', dataFile: './funds/SBEA/meta.json' }, { ticker: 'SSO', dataFile: null }];
        expect(mod.withoutRemovedFunds(rows0, rows0, { full: true, removed: mod.REMOVED_FUNDS, unlaunched: mod.UNLAUNCHED_FUNDS }).map((row: any) => row.ticker)).toEqual(['SBEA', 'SSO']);
      } finally {
        if (mod.REMOVED_FUNDS.includes('NOBL')) mod.REMOVED_FUNDS.splice(mod.REMOVED_FUNDS.indexOf('NOBL'), 1);
        mod.CLOSED_FUNDS.splice(mod.CLOSED_FUNDS.indexOf(entry), 1);
      }
    });
  });

  test('distributions: only the current and previous year are requested once rows are published, every year otherwise, reruns write nothing', async () => {
    const year = new Date().getUTCFullYear();
    const perYear = parseDistributionSummary(DISTRIBUTIONS_JSON).length;
    const distRequests = (feed: FeedState): string[] => feed.urls.filter(url => url.includes('distributionsummary?fund=NOBL')).map(url => url.slice(-4));
    const published = (api: string): { rows: Record<string, string>[]; refreshedAt?: string } =>
      JSON.parse(readFileSync(path.join(api, 'funds', 'NOBL', 'meta.json'), 'utf8')).distributions;
    await withRepo(async ({ api, run }) => {
      const years = [year, year - 1, year - 2, year - 3];
      const first = mockFeed({ distributionYears: years });
      await run({ tickers: ['NOBL'] });
      expect(distRequests(first)).toEqual([year, year - 1, year - 2, year - 3, year - 4, year - 5].map(String)); // full walk, two empty years stop it
      expect(published(api).rows.length).toBe(4 * perYear);
      expect(published(api).refreshedAt).toBe(new Date().toISOString().slice(0, 10));

      const before = snapshot(api);
      const second = mockFeed({ distributionYears: years });
      await run({ tickers: ['NOBL'] });
      expect(distRequests(second)).toEqual([String(year), String(year - 1)]);
      expect(snapshot(api)).toEqual(before); // zero diff on a rerun

      // older years are immutable history: kept from the published rows even if the source stops serving them
      mockFeed({ distributionYears: [year, year - 1] });
      await run({ tickers: ['NOBL'] });
      expect(published(api).rows.length).toBe(4 * perYear);

      // a stale refreshedAt triggers the full walk again, which then sees the source as it is now
      const metaFile = path.join(api, 'funds', 'NOBL', 'meta.json');
      const meta = JSON.parse(readFileSync(metaFile, 'utf8'));
      meta.distributions.refreshedAt = '2000-01-01';
      writeFileSync(metaFile, JSON.stringify(meta));
      const refresh = mockFeed({ distributionYears: [year, year - 1] });
      await run({ tickers: ['NOBL'] });
      expect(distRequests(refresh).length).toBe(4); // years with data, then two empty years
      expect(published(api).rows.length).toBe(2 * perYear);
      expect(published(api).refreshedAt).toBe(new Date().toISOString().slice(0, 10));
    });
  });

  test('distribution refresh is due after 90 days plus a per-ticker offset of under 30 days', () => {
    const now = new Date(Date.UTC(2026, 9, 3));
    const ago = (days: number): string => new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
    expect(distributionRefreshDue('NOBL', ago(89), now)).toBe(false);
    expect(distributionRefreshDue('NOBL', ago(120), now)).toBe(true);
    expect(distributionRefreshDue('NOBL', undefined, now)).toBe(false); // unknown stamp is backfilled, not refetched
    // the same stamp, different tickers: one is already due, the other waits for its offset
    expect([distributionRefreshDue('IGHG', ago(110), now), distributionRefreshDue('NOBL', ago(110), now)]).toEqual([true, false]);
  });

  test('TICKERS outside the live catalog and the published feed stops the run before any other request; a stale catalog-only row is dropped (Q27)', async () => {
    const feed = mockFeed();
    await withRepo(async ({ api, run }) => {
      await expect(run({ tickers: ['ZZZZ'] })).rejects.toThrow('TICKERS: ZZZZ not in the ProShares catalog or published feed; nothing was fetched or written');
      expect(readdirSync(path.join(api, 'funds'))).toEqual([]);
      expect(feed.urls).toEqual([STRATEGIC_FINDER_URL, GEARED_FINDER_URL]);
      await run({ tickers: ['NOBL'] });
      const index = readIndex(api);
      writeFileSync(path.join(api, 'index.json'), JSON.stringify({ ...index, funds: [...index.funds, { ...index.funds[0], ticker: 'ZZZZ', dataFile: null }] }));
      await expect(run({ tickers: ['ZZZZ'] })).rejects.toThrow('TICKERS: ZZZZ not in');
      await run({ tickers: ['NOBL'] });
      expect(tickersIn(api)).not.toContain('ZZZZ');
    });
  });
});

describe('pipeline 3', () => {
  test('HISTORY_RANGE keeps published NAV rows older than the window, only when the window joins them on its first day (Q29)', async () => {
    mockFeed();
    await withRepo(async ({ api, run }) => {
      const history = () => JSON.parse(readFileSync(path.join(api, 'funds', 'NOBL', 'meta.json'), 'utf8')).history.totalRows;
      // nothing published yet: the window is all there is
      await run({ tickers: ['NOBL'], historyRange: '1y' });
      expect(history()).toBe(2);
      await run({ tickers: ['NOBL'] });
      expect(history()).toBe(3);
      // the window's first day (Sep 17 2026) has the published NAV: the 2020 row stays, nothing is written
      const before = snapshot(api);
      await run({ tickers: ['NOBL'], historyRange: '1y' });
      expect(snapshot(api)).toEqual(before);
      // a revised (split-adjusted) NAV on that day: the fund is kept as published and reported failed
      mockFeedWith(url => (url.endsWith('ByFund/NOBL-historical_nav.csv') ? navCsvFor('NOBL').replace(',56.0278,55.8546,', ',28.0139,27.9273,') : null));
      await run({ tickers: ['NOBL'], historyRange: '1y' });
      expect(snapshot(api)).toEqual(before);
      expect(process.exitCode).toBe(1);
      process.exitCode = 0;
    });
  });

  test('stalest fund first: a deadline-truncated run refreshes the stalest, the next runs pick up the skipped funds', async () => {
    mockFeed();
    await withRepo(async ({ api, run }) => {
      await run();
      // published as-of dates: TQQQ stalest, then IGHG, then NOBL (alphabetical order would be IGHG, NOBL, TQQQ)
      const asOf: Record<string, string> = { TQQQ: 'Sep 01 2026', IGHG: 'Sep 05 2026', NOBL: 'Sep 10 2026' };
      const index = readIndex(api);
      for (const row of index.funds) { row.asOfDate = asOf[row.ticker]; row.netAssetsAsOf = asOf[row.ticker]; row.metrics.performanceAsOf = '2026-08-31'; }
      writeFileSync(path.join(api, 'index.json'), JSON.stringify(index));
      const published = Object.fromEntries(index.funds.map(row => [row.ticker, row]));
      expect(stalestFirst([{ ticker: 'IGHG' }, { ticker: 'NOBL' }, { ticker: 'TQQQ' }, { ticker: 'ZNEW' }], published).map(f => f.ticker)).toEqual(['ZNEW', 'TQQQ', 'IGHG', 'NOBL']);
      expect(publishedAsOf({ ...index.funds[0], dataFile: null })).toBeNull();

      // fake clock: the first fund page of each run "takes" 26 minutes (soft deadline 25), so each run handles exactly one fund
      let clock = realDateNow();
      Date.now = () => clock;
      const summary = path.join(path.dirname(api), 'summary.md');
      process.env.GITHUB_STEP_SUMMARY = summary;
      const order: string[] = [];
      const feed = globalThis.fetch;
      globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
        const page = /our-etfs\/(?:strategic|leveraged-and-inverse)\/(\w+)$/.exec(String(input));
        if (page) { order.push(page[1].toUpperCase()); clock += 26 * 60_000; }
        return feed(input as RequestInfo, init);
      }) as typeof fetch;
      const runs: string[][] = [];
      for (let i = 0; i < 3; i++) {
        order.length = 0;
        await run();
        runs.push([...order]);
      }
      expect(runs).toEqual([['TQQQ'], ['IGHG'], ['NOBL']]);
      expect(readFileSync(summary, 'utf8')).toContain('1 of 3 funds refreshed, 2 keep their published files, oldest remaining published as-of: 2026-09-05 (IGHG)');
      expect(tickersIn(api)).toEqual(TICKERS);
      expect(readIndex(api).funds.every(row => row.asOfDate === 'Sep 18 2026')).toBe(true);
    });
  });

  test('batches continue after the cursor and wrap; the cursor scope follows the selection', () => {
    const funds = ['AAA', 'BBB', 'CCC', 'DDD'].map(ticker => ({ ticker }));
    const tickers = (items: { ticker: string }[]) => items.map(item => item.ticker);
    expect(tickers(selectBatch(funds, 2, null))).toEqual(['AAA', 'BBB']);
    expect(tickers(selectBatch(funds, 2, 'BBB'))).toEqual(['CCC', 'DDD']);
    expect(tickers(selectBatch(funds, 3, 'CCC'))).toEqual(['DDD', 'AAA', 'BBB']);
    expect(selectBatch(funds, 0, 'BBB')).toHaveLength(4);
    const base = { tickers: [] as string[], category: '' };
    expect(cursorScope({ ...base, category: 'Equity' })).not.toBe(cursorScope(base));
    expect(cursorScope({ ...base, tickers: ['B', 'A'] })).toBe(cursorScope({ ...base, tickers: ['A', 'B'] }));
  });

  test('writes: stable serialization, rewrite only when bytes move, stamps ignored, pages paginated and pruned', async () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'proshares-writes-'));
    try {
      expect(serialize({ b: 1, a: 2 })).toBe('{\n "b": 1,\n "a": 2\n}\n');
      const plain = path.join(directory, 'plain.json');
      expect(await writeIfChanged(plain, 'one')).toBe('written');
      expect(await writeIfChanged(plain, 'one')).toBe('unchanged');
      expect(await writeIfChanged(plain, 'two')).toBe('written');
      const file = path.join(directory, 'index.json');
      const index = (stamp: string, ticker = 'AAA') => ({ generatedAt: stamp, source: { catalogReadAt: stamp }, funds: [{ ticker }] });
      expect(await writeJsonIfChanged(file, index('2026-10-01T00:00:00Z'))).toBe('written');
      expect(await writeJsonIfChanged(file, index('2026-10-02T00:00:00Z'))).toBe('unchanged');
      expect(await writeJsonIfChanged(file, index('2026-10-03T00:00:00Z', 'BBB'))).toBe('written');
      await atomicWrite(path.join(directory, 'x.json'), '{}');
      expect(readdirSync(directory).filter(name => name.includes('.tmp-'))).toEqual([]);

      const rows = [{ a: '1' }, { a: '2' }, { a: '3' }, { a: '4' }, { a: '5' }];
      const first = await writeSheetPages(directory, 'holdings', 'NOBL', ['a'], rows, 2);
      expect(first.manifest.pages).toEqual(['./holdings/001.json', './holdings/002.json', './holdings/003.json']);
      expect([first.manifest.totalRows, first.written]).toEqual([5, 3]);
      const last = JSON.parse(readFileSync(path.join(directory, 'holdings', pageName(3)), 'utf8'));
      expect(last).toMatchObject({ ticker: 'NOBL', page: 3, pageSize: 2, totalRows: 5, headers: ['a'], rows: [{ a: '5' }] });
      const second = await writeSheetPages(directory, 'holdings', 'NOBL', ['a'], rows.slice(0, 3), 2);
      expect([second.manifest.pages.length, second.removed, second.written]).toEqual([2, 1, 2]);
      expect(existsSync(path.join(directory, 'holdings', '003.json'))).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

/** mockFeed() plus `rewrite`: a non-null body from it answers that URL instead of the regular feed. */
function mockFeedWith(rewrite: (url: string) => string | null, options: FeedOptions = {}): FeedState {
  const state = mockFeed(options);
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const body = rewrite(String(input));
    return body === null ? inner(String(input), init) : new Response(body);
  }) as unknown as typeof fetch;
  return state;
}

describe('pipeline 4', () => {
  test('distributions: a block page answered with HTTP 200 fails the year and keeps the fund; a full walk keeps published years older than the walk', async () => {
    const year = new Date().getUTCFullYear();
    const perYear = parseDistributionSummary(DISTRIBUTIONS_JSON).length;
    const metaFile = (api: string): string => path.join(api, 'funds', 'NOBL', 'meta.json');
    const published = (api: string): { rows: Record<string, string>[]; refreshedAt?: string } => JSON.parse(readFileSync(metaFile(api), 'utf8')).distributions;
    await withRepo(async ({ api, run }) => {
      mockFeed({ distributionYears: [year, year - 2] });
      await run({ tickers: ['NOBL'] });
      expect(published(api).rows.length).toBe(2 * perYear);
      const before = snapshot(api);
      // recent mode: the current year answers a block page with HTTP 200, the fund keeps its published payouts
      mockFeedWith(url => (url.endsWith(`fund=NOBL&year=${year}`) ? '<html>Access denied</html>' : null), { distributionYears: [year, year - 2] });
      await run({ tickers: ['NOBL'] });
      expect(snapshot(api)).toEqual(before);
      expect(process.exitCode).toBe(1);
      process.exitCode = 0;
      // a refresh-due full walk meets two empty years and stops: the published older year survives it
      const meta = JSON.parse(readFileSync(metaFile(api), 'utf8'));
      meta.distributions.refreshedAt = '2000-01-01';
      writeFileSync(metaFile(api), JSON.stringify(meta));
      mockFeed({ distributionYears: [] });
      await run({ tickers: ['NOBL'] });
      expect(process.exitCode).not.toBe(1);
      expect(published(api).rows.map(row => row['Ex-Date'].slice(-4))).toEqual(Array(perYear).fill(String(year - 2)));
      expect(published(api).refreshedAt).toBe(new Date().toISOString().slice(0, 10));
    });
  });

  test('a bulk NAV fallback that starts after the published history keeps the fund; one that reaches back as far is used', async () => {
    const totalRows = (api: string): number => JSON.parse(readFileSync(path.join(api, 'funds', 'NOBL', 'meta.json'), 'utf8')).history.totalRows;
    const perFundDown = (url: string): boolean => url.endsWith('ByFund/NOBL-historical_nav.csv');
    await withRepo(async ({ api, run }) => {
      mockFeed();
      await run({ tickers: ['NOBL'] });
      expect(totalRows(api)).toBe(3); // Sep 2020 to Sep 2026
      const published = snapshot(api);
      mockFeedWith(url => (url === NAV_HISTORY_ALL_URL ? NAV_CSV : null), { fail: perFundDown }); // bulk slice starts Sep 17 2026
      await run({ tickers: ['NOBL'] });
      expect(snapshot(api)).toEqual(published);
      expect(process.exitCode).toBe(1);
      process.exitCode = 0;
      mockFeedWith(url => (url === NAV_HISTORY_ALL_URL ? navCsvFor('NOBL') : null), { fail: perFundDown });
      await run({ tickers: ['NOBL'] });
      expect(process.exitCode).not.toBe(1);
      expect(totalRows(api)).toBe(3);
    });
  });

  test('a renamed page id, a fund missing from the performance file or emptied values never write all-null TER, returns or weights over published ones', async () => {
    await withRepo(async ({ mod, api, run }) => {
      mockFeed();
      await run();
      const published = snapshot(api);
      const expectKept = async (tickers: string[]): Promise<void> => {
        await run({ tickers });
        expect(snapshot(api)).toEqual(published);
        expect(process.exitCode).toBe(1);
        process.exitCode = 0;
      };
      mockFeedWith(url => (/strategic\/nobl$/.test(url) ? FUND_PAGE.replace('snapshot-expenseRatio', 'snapshot-totalExpenseRatio') : null));
      await expectKept(['NOBL']);
      mockFeedWith(url => (url === PERFORMANCE_URL ? PERFORMANCE_CSV.split('\n').filter(line => !line.includes(',NOBL,')).join('\n') : null));
      await expectKept(['NOBL']);
      // a swap fund relaxed for numeric weights (+3x also relaxes the sum) whose market values and exposures come back empty
      mod.HOLDINGS_GUARD_RELAX.TQQQ = ['numeric'];
      try {
        mockFeedWith(url => (url.endsWith('ByFund/TQQQ-psdlyhld.csv') ? holdingsCsvFor(['TQQQ']).replace(/,[\d.]+,$/gm, ',,') : null));
        await expectKept(['TQQQ']);
      } finally {
        delete mod.HOLDINGS_GUARD_RELAX.TQQQ;
      }
    });
  });

  test('a new fund that no source answered is failed with a catalog-only row; that row is never read back as published data', async () => {
    // NOBL is new: its page is a block page answered with HTTP 200 and no official file carries it
    const silent = (url: string): boolean => url === PERFORMANCE_URL || url === HOLDINGS_ALL_URL || /ByFund\/NOBL-|fund=NOBL&/.test(url);
    const fresh = await withRepo(async ({ api, run }) => {
      mockFeed();
      await run({ tickers: ['NOBL'] });
      return readIndex(api).funds.find(fund => fund.ticker === 'NOBL');
    });
    await withRepo(async ({ api, run }) => {
      mockFeed();
      await run({ tickers: ['TQQQ'] });
      mockFeed({ fail: silent });
      const feed = globalThis.fetch;
      globalThis.fetch = (async (input: unknown, init?: RequestInit) => (/strategic\/nobl$/.test(String(input)) ? new Response('<html><body>Access denied</body></html>') : feed(String(input), init))) as unknown as typeof fetch;
      await run({ tickers: ['NOBL'] });
      expect(process.exitCode).toBe(1); // the only selected fund failed, never reported updated
      process.exitCode = 0;
      const byTicker = Object.fromEntries(readIndex(api).funds.map(fund => [fund.ticker, fund]));
      expect(byTicker.NOBL).toMatchObject({ dataFile: null, holdings: 0, history: 0, asOfDate: '—' });
      expect(Object.keys(byTicker.NOBL.metrics)).toEqual(Object.keys(byTicker.TQQQ.metrics));
      expect(existsSync(path.join(api, 'funds', 'NOBL'))).toBe(false);
      // the first good refresh publishes the same row as a fund that never had a catalog-only row
      mockFeed();
      await run({ tickers: ['NOBL'] });
      expect(readIndex(api).funds.find(fund => fund.ticker === 'NOBL')).toEqual(fresh);
      expect(fresh).toMatchObject({ dataFile: './funds/NOBL/meta.json', asOfDate: 'Sep 18 2026' });
    });
  });
});

describe('pipeline 5', () => {
  test('a relaxed guard still keeps numeric published weights from a sheet without any weight (Q24)', async () => {
    mockFeed();
    await withRepo(async ({ mod, api, run }) => {
      await run({ tickers: ['NOBL'] });
      const published = snapshot(api);
      const feed = globalThis.fetch;
      const noValues = holdingsCsvFor(['NOBL']).replace(/,[\d.]+,$/gm, ',,');
      globalThis.fetch = (async (input: unknown, init?: RequestInit) => (String(input).endsWith('ByFund/NOBL-psdlyhld.csv') ? new Response(noValues) : feed(String(input), init))) as unknown as typeof fetch;
      mod.HOLDINGS_GUARD_RELAX.NOBL = ['numeric', 'sum'];
      await run({ tickers: ['NOBL'] });
      expect(snapshot(api)).toEqual(published);
      expect(process.exitCode).toBe(1);
      expect(holdingsWeightCount(['Name', 'Weight'], [{ Name: 'A', Weight: '—' }, { Name: 'B', Weight: '2.5' }])).toBe(1);
    });
  });

  test('a published sheet with a stray weight in fewer than half of its rows does not block a sheet without weights (review B6, IQMM)', async () => {
    mockFeed();
    await withRepo(async ({ mod, api, run }) => {
      const feed = globalThis.fetch;
      const serve = (csv: string) => { globalThis.fetch = (async (input: unknown, init?: RequestInit) => (String(input).endsWith('ByFund/NOBL-psdlyhld.csv') ? new Response(csv) : feed(String(input), init))) as unknown as typeof fetch; };
      serve(holdingsCsvFor(['NOBL']));
      await run({ tickers: ['NOBL'], holdingsPageSize: 250 });
      // IQMM as published on 2026-10-28: 13 rows, every Weight '—' but one bill's 5.6140502443; here every NOBL row but the first
      const page = path.join(api, 'funds', 'NOBL', 'holdings', '001.json');
      const sheet = JSON.parse(readFileSync(page, 'utf8'));
      sheet.rows = sheet.rows.map((row: Record<string, string>, i: number) => ({ ...row, Weight: i === 0 ? '5.6140502443' : '—' }));
      writeFileSync(page, JSON.stringify(sheet));
      expect([sheet.rows.length >= 3, holdingsWeightCount(sheet.headers, sheet.rows)]).toEqual([true, 0]);
      serve(holdingsCsvFor(['NOBL']).replace(/,[\d.]+,$/gm, ',,'));
      mod.HOLDINGS_GUARD_RELAX.NOBL = ['numeric', 'sum'];
      try {
        await run({ tickers: ['NOBL'], holdingsPageSize: 250 });
        expect(process.exitCode ?? 0).toBe(0); // updated: before B6 "no row has a numeric weight, the published sheet had 1"
        expect(JSON.parse(readFileSync(page, 'utf8')).rows.every((row: Record<string, string>) => row.Weight !== '5.6140502443')).toBe(true);
      } finally {
        delete mod.HOLDINGS_GUARD_RELAX.NOBL;
      }
    });
  });

  test('NEW FUNDS announces a fund on its first successful publish, a failed new fund as not published yet (Q28)', async () => {
    const silent = (url: string): boolean => url === PERFORMANCE_URL || url === HOLDINGS_ALL_URL || /ByFund\/NOBL-|fund=NOBL&/.test(url);
    await withRepo(async ({ api, run }) => {
      mockFeed();
      await run({ tickers: ['TQQQ'] });
      const index = readIndex(api);
      writeFileSync(path.join(api, 'index.json'), JSON.stringify({ ...index, funds: [...index.funds.filter(row => row.ticker === 'TQQQ'), { ...index.funds.find(row => row.ticker === 'TQQQ'), ticker: 'IGHG', dataFile: null }] }));
      const summary = path.join(path.dirname(api), 'summary.md');
      process.env.GITHUB_STEP_SUMMARY = summary;
      const news = async (tickers: string[]): Promise<string[]> => {
        const lines: string[] = [];
        console.log = (line?: unknown) => { if (/^NEW FUNDS/.test(String(line))) lines.push(String(line)); };
        await run({ tickers });
        quiet();
        return lines;
      };
      mockFeed({ fail: silent });
      const feed = globalThis.fetch;
      globalThis.fetch = (async (input: unknown, init?: RequestInit) => (/strategic\/nobl$/.test(String(input)) ? new Response('<html><body>Access denied</body></html>') : feed(String(input), init))) as unknown as typeof fetch;
      expect(await news(['IGHG', 'NOBL'])).toEqual(['NEW FUNDS: IGHG', 'NEW FUNDS (not published yet): NOBL']);
      expect(readFileSync(summary, 'utf8')).toContain('### NEW FUNDS\n\nNEW FUNDS: IGHG\nNEW FUNDS (not published yet): NOBL\n');
      expect(await news(['IGHG', 'NOBL'])).toEqual([]);
      mockFeed();
      expect(await news(['NOBL'])).toEqual(['NEW FUNDS: NOBL']);
    });
  });
});

// ---------------------------------------------------------------------------
// network: timeouts, bounded retries, pacing, concurrency, certificate fallback
// ---------------------------------------------------------------------------

describe('network', () => {
  /** setTimeout that fires at once and records the requested delays, so retry back-offs cost nothing. */
  const instantTimers = (): number[] => {
    const delays: number[] = [];
    globalThis.setTimeout = ((fn: () => void, ms?: number) => { delays.push(Number(ms)); return realSetTimeout(fn, 0); }) as unknown as typeof setTimeout;
    return delays;
  };

  test('retries are bounded: permanent 4xx once, 403 twice, other failures maxRetries + 1 calls', async () => {
    instantTimers();
    const cases: [number, number, number][] = [[404, 3, 1], [403, 5, 2], [500, 2, 3], [500, 0, 1]];
    for (const [status, maxRetries, expectedCalls] of cases) {
      let calls = 0;
      globalThis.fetch = (async () => { calls++; return new Response('x', { status, statusText: 'Nope' }); }) as unknown as typeof fetch;
      await expect(fetchText('https://example.test/x', {}, { ...testConfig, maxRetries }, 'probe')).rejects.toThrow(`probe: HTTP ${status} Nope`);
      expect(calls, `${status}/${maxRetries}`).toBe(expectedCalls);
    }
    let attempts = 0;
    globalThis.fetch = (async () => { if (++attempts === 1) throw new Error('socket hang up'); return new Response('fine'); }) as unknown as typeof fetch;
    expect(await fetchText('https://example.test/x', {}, { ...testConfig, maxRetries: 2 }, 'probe')).toBe('fine');
    expect(attempts).toBe(2);
  });

  test('every request carries a timeout signal', async () => {
    let signal: AbortSignal | null | undefined;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => { signal = init?.signal; return new Response('ok'); }) as unknown as typeof fetch;
    await fetchText('https://example.test/x', {}, testConfig, 'probe');
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal!.aborted).toBe(false);
  });

  test('request lanes are reserved before awaiting: starts are spaced per lane, not bursted (fake clock)', async () => {
    const now = Date.now();
    Date.now = () => now;
    const delays = instantTimers();
    const config = { ...testConfig, requestSleep: 0.1 };
    await paceRequests({ ...config, concurrency: 5 }); // resets the lanes
    delays.length = 0;
    for (let i = 0; i < 12; i++) await paceRequests({ ...config, concurrency: 3 });
    // 3 lanes x 4 starts, 100 ms apart per lane: the first three start at once, then 100, 200 and 300 ms
    expect(delays.sort((a, b) => a - b)).toEqual([100, 100, 100, 200, 200, 200, 300, 300, 300]);
  });

  test('in-flight work: worker pool peak is 1 at limit 1 and N at limit N, a passed deadline starts nothing', async () => {
    const measure = async (limit: number): Promise<number> => {
      let active = 0;
      let peak = 0;
      await mapWithConcurrency([1, 2, 3, 4, 5, 6], limit, async () => {
        peak = Math.max(peak, ++active);
        await new Promise(resolve => realSetTimeout(resolve, 2));
        active--;
      });
      return peak;
    };
    expect(await measure(1)).toBe(1);
    expect(await measure(3)).toBe(3);
    let started = 0;
    await mapWithConcurrency([1, 2, 3], 2, async () => { started++; }, Date.now() - 1);
    expect(started).toBe(0);
  });
});

describe('network 2', () => {
  test('the real run fetches funds in parallel at CONCURRENCY=3 and one at a time at CONCURRENCY=1', async () => {
    await withRepo(async ({ run }) => {
      const serial = mockFeed();
      await run({ concurrency: 1 });
      expect(serial.peak).toBe(1);
      const parallel = mockFeed({ barrier: 3 });
      await run({ concurrency: 3, tickers: [] });
      expect(parallel.peak).toBe(3);
    });
  });

  test('HISTORY_RANGE and per-fund NAV and holdings requests use the official per-fund files', async () => {
    await withRepo(async ({ run }) => {
      const feed = mockFeed();
      await run({ tickers: ['NOBL'], historyRange: '1y' });
      expect(feed.urls).toContain(navHistoryUrl('NOBL'));
      expect(feed.urls).toContain(holdingsUrl('NOBL'));
      expect(feed.urls.filter(url => url.includes('distributionsummary?fund=NOBL')).length).toBeGreaterThan(0);
      expect(feed.urls.some(url => /TQQQ|IGHG/.test(url) && FUND_STAGE.test(url))).toBe(false);
    });
  });

  test('system CA: auto restarts once on certificate errors only, false and active leave fetch untouched', async () => {
    expect(isCertError({ code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' })).toBe(true);
    expect(isCertError(new Error('fetch failed', { cause: new Error('unable to get local issuer certificate') }))).toBe(true);
    expect(isCertError({ code: 'ECONNRESET' })).toBe(false);
    expect(isCertError(new Error('HTTP 403 Forbidden'))).toBe(false);
    quiet();
    const noReexec = (): never => { throw new Error('unexpected reexec'); };
    const stub = (async () => new Response('ok')) as unknown as typeof fetch;
    globalThis.fetch = stub;
    installSystemCa('false', noReexec, false);
    installSystemCa('auto', noReexec, true);
    installSystemCa('true', noReexec, true);
    expect(globalThis.fetch).toBe(stub);
    let restarts = 0;
    const reexec = (() => { restarts++; return undefined as never; }) as () => never;
    installSystemCa('true', reexec, false);
    expect(restarts).toBe(1);
    globalThis.fetch = (async () => { throw new Error('unable to get local issuer certificate'); }) as unknown as typeof fetch;
    installSystemCa('auto', reexec, false);
    await fetch('https://example.invalid');
    expect(restarts).toBe(2);
    globalThis.fetch = (async () => { throw Object.assign(new Error('reset'), { code: 'ECONNRESET' }); }) as unknown as typeof fetch;
    installSystemCa('auto', reexec, false);
    await expect(fetch('https://example.invalid')).rejects.toThrow('reset');
    expect(restarts).toBe(2);
  });
});
