/// <reference types="bun" />

import { describe, expect, test } from 'bun:test';
import { listingSheet, type ListingSheet } from '../src/holding-ticker';
import { keptSheets, parseProSharesHoldingsUpload } from '../src/upload';
import { holdingsHeaders, holdingsRowsForCsv, parseHoldingsFile } from './update-data';

// Cut-down copy of the official psdlyhld.csv shape: swaps and futures carry exposure and no (or a small) market value,
// Treasury bills and the net-other-assets line carry the money. Amounts are made up.
const FILE = [
  'As of 10/23/2026',
  '',
  'Fund Ticker,Fund Name,Security Ticker,Security Sedol,Security Description,Coupon,Maturity Date,Shares/Contracts,Exposure Value (Notional + G/L),Market Value',
  'TQQQ,UltraPro QQQ,NVDA,2379504,NVIDIA CORP,,,1000,,"300,000.00"',
  'TQQQ,UltraPro QQQ,,,NASDAQ-100 INDEX SWAP BARCLAYS,,,500,"2,500,000.00",',
  'TQQQ,UltraPro QQQ,NQZ6,,NASDAQ 100 E-MINI DEC26,,,10,"400,000.00",',
  'TQQQ,UltraPro QQQ,,,TREASURY BILL,,12/31/2026,100000,,"600,000.00"',
  'TQQQ,UltraPro QQQ,,,NET OTHER ASSETS (LIABILITIES),,,,,"-50,000.00"',
  'SQQQ,UltraPro Short QQQ,,,NASDAQ-100 INDEX SWAP BARCLAYS,,,-500,"-2,000,000.00",',
  'SQQQ,UltraPro Short QQQ,,,TREASURY BILL,,12/31/2026,100000,,"700,000.00"',
  'SQQQ,UltraPro Short QQQ,,,NET OTHER ASSETS (LIABILITIES),,,,,"-20,000.00"',
  'NOBL,S&P 500 Dividend Aristocrats ETF,BDX,2087807,BECTON DICKINSON AND CO,,,100,,"170,000.00"',
  'NOBL,S&P 500 Dividend Aristocrats ETF,KO,2206657,COCA-COLA CO,,,100,,"165,000.00"',
  'NOBL,S&P 500 Dividend Aristocrats ETF,,,NET OTHER ASSETS (LIABILITIES),,,,,"-1,000.00"',
].join('\r\n');

describe('uploaded holdings file', () => {
  const uploaded = parseProSharesHoldingsUpload(FILE);
  const published = parseHoldingsFile(FILE);

  for (const ticker of ['TQQQ', 'SQQQ', 'NOBL']) {
    test(`${ticker} shows the weights of the published feed`, () => {
      const rows = published.funds.get(ticker)!.rows;
      const expected = holdingsRowsForCsv(rows, holdingsHeaders(rows)).map(row => [row.Name, row.Weight]);
      expect(uploaded.funds.get(ticker).rows.map((row: any) => [row.Name, row.Weight])).toEqual(expected);
    });
  }

  test('a swap weight is its exposure over the net assets, not over the sum of magnitudes', () => {
    expect(uploaded.funds.get('TQQQ').rows[1].Weight).toBe(((2_500_000 / 850_000) * 100).toFixed(10));
    expect(uploaded.funds.get('SQQQ').rows[0].Weight).toBe(((-2_000_000 / 680_000) * 100).toFixed(10));
  });

  test('shows the tickers of the published feed', () => {
    const file = [
      FILE.split('\r\n').slice(0, 3).join('\r\n'),
      'EFAD,MSCI EAFE Dividend Growers ETF,SAN,5671735,SANOFI,,,100,,"9,000.00"',
      'EFAD,MSCI EAFE Dividend Growers ETF,SAP,4846288,SAP SE,,,100,,"24,000.00"',
      'EFAD,MSCI EAFE Dividend Growers ETF,6702,6356945,FUJITSU LIMITED,,,100,,"2,000.00"',
      'EFAD,MSCI EAFE Dividend Growers ETF,BF/B,2146838,BROWN-FORMAN CORP-CLASS B,,,100,,"3,000.00"',
      'EFAD,MSCI EAFE Dividend Growers ETF,NQZ6,,NASDAQ 100 E-MINI DEC26,,,10,"400,000.00",',
    ].join('\r\n');
    const usListings = new Map([['SAN', 'Banco Santander, S.A.'], ['SAP', 'SAP SE ADS'], ['BF.B', 'Brown Forman Inc Class B']]);
    const rows = parseHoldingsFile(file).funds.get('EFAD')!.rows;
    const expected = holdingsRowsForCsv(rows, holdingsHeaders(rows), usListings, 'EFAD').map(row => row.Ticker);
    expect(expected).toEqual(['-', '-', '-', 'BF/B', '-']);
    const tickers = (sheet: ListingSheet | null) => parseProSharesHoldingsUpload(file, sheet).funds.get('EFAD').rows.map((row: any) => row.Ticker);
    expect(tickers(listingSheet(rows, usListings))).toEqual(expected);
    // no sheet, or a symbol that is not in it yet: the file's ticker, except the lines that never have one
    expect(tickers(null)).toEqual(['SAN', '-', '6702', 'BF/B', '-']);
    expect(tickers({ listed: {}, unlisted: ['SAN'] })).toEqual(['-', '-', '6702', 'BF/B', '-']);
  });

  test('keeps the published distributions and history', () => {
    const meta = { distributions: { rows: [['2026-09-23', '0.10']] }, history: { totalRows: 5 } };
    expect(keptSheets(meta, 'Quarterly')).toEqual(meta);
    expect(keptSheets(null, 'Quarterly').distributions).toEqual({ frequency: 'Quarterly', headers: ['Ex-Date', 'Amount'], rows: [] });
  });
});
