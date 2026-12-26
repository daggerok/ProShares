# ProShares ETFs

One searchable catalog of ProShares ETFs. Sort, filter and compare the funds by return, yield and cost, pick several into a Watchlist and see which holdings repeat across them. Live at https://daggerok.github.io/ProShares/

<a id="toc"></a>

- [Contents](#english)
  - [How to use](#how-to-use)
  - [Features](#features)
  - [Getting started](#getting-started)
  - [License](#license)
  - [Data reference](#reference)
    - [Column types and filters](#column-filters)
    - [Updating the data](#updating-the-data)
      - [Data sources](#data-sources)
      - [Metrics and caveats](#metrics)
      - [Update controls](#update-controls)
      - [Examples](#examples)
    - [Uploading the official holdings file](#holdings-upload)
    - [TypeScript and verification](#verification)
    - [Brands table](#brands-table)
    - [Sibling applications](#sibling-applications)
- [Оглавление](#russian)
  - [Как пользоваться](#kak-polzovatsya)
  - [Возможности](#vozmozhnosti)
  - [Запуск для разработки](#zapusk)
  - [Лицензия](#licenziya)
  - [Справочник по данным, на английском](#reference)
    - [Типы колонок и фильтры](#column-filters)
    - [Обновление данных](#updating-the-data)
      - [Источники данных](#data-sources)
      - [Метрики и оговорки](#metrics)
      - [Настройки обновления](#update-controls)
      - [Примеры](#examples)
    - [Загрузка официального файла с позициями](#holdings-upload)
    - [TypeScript и проверка](#verification)
    - [Таблица брендов](#brands-table)
    - [Соседние приложения](#sibling-applications)

---

<a id="english"></a>

<a id="how-to-use"></a>
## How to use

1. Open https://daggerok.github.io/ProShares/
2. Find funds with the search box or the filter row under the headers. A click on a header sorts by it, for example by `TR 1Y`, a second click turns the order around
3. Tick `Use` on the funds you want, the choice is remembered in this browser
4. Open the `Watchlist` tab: the holdings of the ticked funds are added up by security, and `# ETFs` says how many of the funds hold it
5. Open `Overview`, `Holdings`, `History` or `Distributions` for the fund you ticked last. A click on a ticker in the `ETFs` column of the Watchlist switches these tabs to that fund
6. Copy tickers or export the shown rows from the `☰` menu. The 📖 button opens the Guide with every column explained

[back to contents](#toc)

<a id="features"></a>
## Features

**Catalog**
- One row per ProShares ETF: NAV, net assets, expense ratio, dividend and SEC yield, payment frequency, place in the 52-week range, inception, number of holdings and history rows
- Returns: year to date, 1 year, 3, 5 and 10 years as a total (TR) and per year (CAGR), since inception, with the Return As Of date
- Sort by any column. The table starts with the largest Net Assets, an unavailable value is a dash and sorts last in both directions
- `Columns` menu to show or hide columns
- `Sticky #` keeps the rank of a fund when filters hide its neighbours
- `Asset classes` menu when the brand has more than one class
- A closed fund keeps its row with a `Closed` badge, the search finds it by the word `closed`

**Search and filters**
- Search by ticker, fund name, category, exchange, CUSIP or ISIN, on the other tabs by the rows of that tab. Every tab keeps its own search
- A click on the empty search box, or `/`, opens a hint with examples from the funds of this brand
- Filter row under the headers: AND, OR, NOT, ranges, dates, regex and empty-value rules, all listed in [Column types and filters](#column-filters)
- Column type badges with auto-detection, a click changes the type
- `Clear Filters`, a button above the table while something narrows it

**Watchlist and fund tabs**
- Tick `Use` fund by fund, or the switch on `All ETFs` for the whole catalog
- Watchlist adds up the holdings of the ticked funds, one row per security: `# ETFs`, `Weight Sum`, `Max Weight`
- Repeated holdings show the overlap: the more of your funds hold a stock, the more its rise helps and its fall hurts. The real effect also depends on the weight of the stock in each fund
- Funds whose holdings did not load are named with a `Retry` button, holdings older than 10 days are named with their date
- Overview, Holdings, History and Distributions of the chosen fund

**Export and tools**
- `Copy Tickers` copies the tickers of the shown rows
- `Export .csv` saves the shown rows of the open tab with all their columns
- `Export .txt` saves only the tickers of the shown rows, one per line in the shown order, each once. It is off on a table without a `Ticker` column
- `Upload / Drop holdings CSV` reads the official ProShares holdings file in the browser, until the page is reloaded, see [Uploading the official holdings file](#holdings-upload)
- `Blacklist` hides funds from the catalog and the selection
- `Clear` resets the chosen parts of the saved state, the theme stays
- Light, dark and auto theme
- 📖 Guide: how the page works and a reference of every column, with one search
- The selection, sort, filters, columns, blacklist and theme are kept only in this browser

**Data**
- A ready static feed in `api/proshares`, no server and no sign-in. The sources are in [Data sources](#data-sources)
- GitHub Actions updates it at least twice on every workday and once on Saturday, the hours are in [Update controls](#update-controls)
- The [ETFs hub](https://daggerok.github.io/ETFs/) shows the funds of all brands in one table from the same feeds

[back to contents](#toc)

<a id="getting-started"></a>
## Getting started

```bash
bunx degit daggerok/ProShares#main ./ProShares && cd ProShares
bun install
bun run serve                      # http://localhost:1234
bun test
bun run build                      # the static site into dist/
./scripts/update-data.ts -l 3      # update 3 funds as a test
./scripts/update-data.ts --help    # every control with its default
```

- Stack: Bun, Parcel, Tailwind CSS 4 and plain TypeScript, the app is `src/main.tsx`
- `bun run serve` and `bun run build` copy `api/` into `dist/api`. The committed feed is complete, the site works with no update run
- `bun run build-github-pages` builds for the `/ProShares/` public URL
- Data: `scripts/update-data.ts` writes `api/proshares`, the defaults are in `scripts/update-data.config.json`. More: [Updating the data](#updating-the-data)
- Tickers published from TradingView are left alone by the data runs on GitHub for 60 minutes, more: [Values from TradingView](https://github.com/daggerok/investments#tradingview)
- A pull request runs the tests and the build, a push to `main` and a finished data run publish the site to GitHub Pages

[back to contents](#toc)

<a id="license"></a>
## License

MIT, see [LICENSE](LICENSE)

ProShares® and the fund names/tickers referenced here are trademarks of ProShares Trust and ProShare Advisors LLC. This is an independent, unofficial tool; it is not affiliated with, endorsed by, or sponsored by ProShares. All data is reproduced from ProShares' own public pages and downloads and Yahoo Finance, for some tickers also from TradingView, for research purposes. All other trademarks, including index names, are the property of their respective owners. Nothing here is investment advice

[back to contents](#toc)

---

<a id="russian"></a>

Каталог ETF ProShares с поиском. Сортируй, фильтруй и сравнивай фонды по доходности, дивидендам и расходам, добавляй несколько в Watchlist и смотри, какие позиции в них повторяются. Открыто на https://daggerok.github.io/ProShares/ - интерфейс только на английском

<a id="kak-polzovatsya"></a>
## Как пользоваться

1. Открой https://daggerok.github.io/ProShares/
2. Найди фонды через строку поиска или строку фильтров под заголовками. Клик по заголовку сортирует по нему, например по `TR 1Y`, второй клик меняет порядок на обратный
3. Отметь `Use` у нужных фондов, выбор запоминается в этом браузере
4. Открой вкладку `Watchlist`: позиции отмеченных фондов сложены по бумагам, а `# ETFs` показывает, сколько из этих фондов держат бумагу
5. Открой `Overview`, `Holdings`, `History` или `Distributions` для фонда, отмеченного последним. Клик по тикеру в колонке `ETFs` на вкладке Watchlist переключает эти вкладки на тот фонд
6. Скопируй тикеры или выгрузи показанные строки через меню `☰`. Кнопка 📖 открывает Guide с объяснением каждой колонки

[к оглавлению](#toc)

<a id="vozmozhnosti"></a>
## Возможности

**Каталог**
- Одна строка на каждый ETF ProShares: NAV, активы фонда, коэффициент расходов, дивидендная доходность и SEC yield, частота выплат, место в диапазоне 52 недель, дата запуска, число позиций и строк истории
- Доходность: с начала года, за 1 год, за 3, 5 и 10 лет всего (TR) и в год (CAGR), с запуска фонда, с датой Return As Of
- Сортировка по любой колонке. Таблица начинается с самых больших Net Assets, недоступное значение показано прочерком и всегда стоит в конце
- Меню `Columns` для показа и скрытия колонок
- `Sticky #` сохраняет место фонда в списке, когда фильтры скрывают соседей
- Меню `Asset classes`, когда у бренда больше одного класса активов
- Закрытый фонд остаётся в таблице с меткой `Closed`, поиск находит его по слову `closed`

**Поиск и фильтры**
- Поиск по тикеру, названию фонда, категории, бирже, CUSIP или ISIN, на других вкладках по строкам этой вкладки. У каждой вкладки свой поиск
- Клик по пустой строке поиска или клавиша `/` открывает подсказку с примерами из фондов этого бренда
- Строка фильтров под заголовками: И, ИЛИ, НЕ, диапазоны, даты, регулярные выражения и правила для пустых значений, всё перечислено в разделе [Типы колонок и фильтры](#column-filters)
- Метки типов колонок с автоопределением, клик меняет тип
- `Clear Filters`, кнопка над таблицей, пока что-то её сужает

**Watchlist и вкладки фонда**
- Отмечай `Use` у отдельных фондов или включи переключатель на `All ETFs` для всего каталога
- Watchlist складывает позиции отмеченных фондов, одна строка на бумагу: `# ETFs`, `Weight Sum`, `Max Weight`
- Повторяющиеся позиции показывают пересечение: чем больше твоих фондов держат акцию, тем сильнее помогает её рост и вредит падение. Настоящий эффект зависит ещё и от веса акции в каждом фонде
- Фонды, чьи позиции не загрузились, названы рядом с кнопкой `Retry`, позиции старше 10 дней названы с их датой
- Overview, Holdings, History и Distributions выбранного фонда

**Экспорт и инструменты**
- `Copy Tickers` копирует тикеры показанных строк
- `Export .csv` сохраняет показанные строки открытой вкладки со всеми колонками
- `Export .txt` сохраняет только тикеры показанных строк, по одному в строке в показанном порядке, каждый один раз. Он выключен на таблице без колонки `Ticker`
- `Upload / Drop holdings CSV` читает официальный файл позиций ProShares прямо в браузере, до перезагрузки страницы, подробнее в разделе [Загрузка официального файла с позициями](#holdings-upload)
- `Blacklist` скрывает фонды из каталога и из выбранных
- `Clear` сбрасывает выбранные части сохранённого состояния, тема остаётся
- Светлая, тёмная и автоматическая тема
- 📖 Guide: как работает страница и справочник по каждой колонке, с одним поиском
- Выбранные фонды, сортировка, фильтры, колонки, чёрный список и тема хранятся только в этом браузере

**Данные**
- Готовые статические данные в `api/proshares`, без сервера и без входа. Источники в разделе [Источники данных](#data-sources)
- GitHub Actions обновляет их не реже двух раз каждый рабочий день и один раз в субботу, часы в разделе [Настройки обновления](#update-controls)
- [Хаб ETFs](https://daggerok.github.io/ETFs/) показывает фонды всех брендов в одной таблице из тех же данных

[к оглавлению](#toc)

<a id="zapusk"></a>
## Запуск для разработки

```bash
bunx degit daggerok/ProShares#main ./ProShares && cd ProShares
bun install
bun run serve                      # http://localhost:1234
bun test
bun run build                      # статический сайт в dist/
./scripts/update-data.ts -l 3      # обновить 3 фонда для проверки
./scripts/update-data.ts --help    # все настройки со значениями по умолчанию
```

- Стек: Bun, Parcel, Tailwind CSS 4 и обычный TypeScript, приложение в `src/main.tsx`
- `bun run serve` и `bun run build` копируют `api/` в `dist/api`. Данные в репозитории полные, сайт работает без запуска обновления
- `bun run build-github-pages` собирает сайт для публичного адреса `/ProShares/`
- Данные: `scripts/update-data.ts` пишет `api/proshares`, значения по умолчанию в `scripts/update-data.config.json`. Подробнее: [Обновление данных](#updating-the-data)
- Тикеры, опубликованные из TradingView, обновления на GitHub не трогают 60 минут, подробнее: [Значения из TradingView](https://github.com/daggerok/investments#tradingview)
- Pull request запускает тесты и сборку, push в `main` и завершённое обновление данных публикуют сайт на GitHub Pages

[к оглавлению](#toc)

<a id="licenziya"></a>
## Лицензия

MIT, см. [LICENSE](LICENSE)

ProShares® и упомянутые здесь названия и тикеры фондов - товарные знаки ProShares Trust и ProShare Advisors LLC. Это независимый неофициальный инструмент без связи, одобрения или спонсорства со стороны ProShares. Все данные взяты из собственных открытых страниц и загрузок ProShares и Yahoo Finance, для некоторых тикеров также из TradingView, в исследовательских целях. Все остальные товарные знаки, включая названия индексов, принадлежат их владельцам. Здесь нет инвестиционных рекомендаций

[к оглавлению](#toc)

---

<a id="reference"></a>

Data reference: filters, sources, metrics and controls, in English only

<a id="column-filters"></a>
## Column types and filters

Every column of the ETF catalog and of the Watchlist, Holdings, History and Distributions tabs has a type: text (`ABC`), number (`123`), percentage (`%`), money (`$`), date (`D`), date and time (`DT`) or time of day (`T`). The type is detected from the texts the column shows (80% of the filled cells must agree, otherwise text) and is written in the badge next to the column title: click it to cycle the type, Shift+click to return to auto-detection. Dates are read as `2024-06-15`, `6/15/2024`, `15.06.2024`, `Jun 15, 2024` or `15-Jun-2024`, date and time as `2024-06-15T09:30:00Z` or `2024-06-15 09:30`, time as `09:30`, `16:00:00` or `9:30 PM`

A row of filter inputs sits under the column headers (the `Filters` button hides it; `Clear Filters`, a button above the table while something narrows it, empties these filters and the search). Filters of different columns are combined with AND, the search box applies on top, and Copy Tickers and the exports use the filtered rows. Filters and type overrides are remembered in the browser. `Sticky #` (next to `Filters`, off by default, remembered in the browser) numbers the rows by their rank in the table sorted by the current column before the column filters, so a filtered fund keeps its rank and the numbers keep gaps; the sort, the search and the category and blacklist choices rank again. The catalog starts sorted by Net Assets, largest first, unavailable values sort last in both directions, and every export starts with the `#` column. The action buttons (Copy Tickers, Upload / Drop holdings CSV, Export .csv, Export .txt, Clear, Blacklist) sit in the `☰ Actions` menu at the right end of the toolbar: `Enter`, `Space` or the down arrow opens it, the arrows move between the items, `Esc` or a click outside closes it. The 📖 button right before ☰ opens the Guide: how the page works and a reference of every column with its type badge and header tooltip, found by one search; ✕, `Esc` or a click on the dim page closes it. The red `Clear` item opens a dialog that lists what can be reset (the selection, searches, sort order, open tab, shown asset classes, shown columns, column filters and types, `Filters` on or off, `Sticky #`, remembered table views and the blacklist), all ticked the first time and afterwards as they were left at the last OK; `Enter` confirms, `Esc` or a click outside cancels, the theme is always kept, so the page looks like a first visit (also after a reload)

Inside one filter: a space means AND, a comma means OR, a leading `!` means NOT, `?` matches an empty or unavailable value and `!?` a value that is there; a value that is unavailable matches only `?` and negated conditions. An unquoted space ends the value, so quote values that contain one (`>="2024-06-15 09:30"`)

| Type | Examples |
| --- | --- |
| Text | `bank` contains, `"two words"`, `!bank`, `=exact`, `^starts`, `ends$`, `/regex/`, `tech, health` |
| Number, percentage, money | `>10`, `>=10 <50`, `=22` (matches what rounds to 22), `!=22`, `10..50`, `..50`, `10..`, `>1B` and `K` `M` `B` `T` suffixes, an optional `$` or `%` |
| Date, date and time | `>2024-06-01`, `2024` (the whole year), `2024-06` (the whole month), `2024-01..2024-06`, `today`, `yesterday`, `-7d..` (the last 7 days), `+2w`, `-3m`, `-1y` |
| Time | `>09:30`, `09:30..16:00`, `=12:00` (the whole minute) |

The `Columns` menu next to `Filters` lists every column of the ETF table from the first to the last, all of them shown by default, with a search box and the `All`, `Clear`, `Toggle` and `Reset` buttons. `Use` and `Ticker` are listed but locked. Hiding a column only removes it from the table: the filters, the sorting, the exports and Copy Tickers still use it. The choice is remembered in the browser (localStorage, never the data) and the menu is shown on the ETF catalog only

When the brand has more than one asset class, they are one `Asset classes` multi-select next to the `All ETFs` pill: every class is selected by default (= all ETFs), `Only` or unchecking narrows the table, and the `All ETFs` pill is lit only while nothing narrows it (all or none of the classes checked); clicking the pill clears the selection. The choice is remembered in the browser (localStorage, never the data)

[back to contents](#toc)

<a id="updating-the-data"></a>
## Updating the static ProShares data

Run the updater with Bun:

```bash
bun test
./scripts/update-data.ts
```

Every control has a default in `scripts/update-data.config.json` (flat object, string values). The updater, the `--help` text, the README table below and the workflow all use the same `resolveControls` function from `scripts/update-data.ts`. Precedence: file defaults < `advanced` JSON < nonblank workflow inputs < environment variable (legacy aliases such as `PROSHARES_TICKERS` still work). A blank workflow input inherits the file value; `advanced` can set a key to an empty string on purpose. Unknown keys, non-scalar values, multi-line values and invalid numbers, booleans or ranges are rejected before any request or write.

Run `./scripts/update-data.ts -h` (or `--help`) to print every control with its default and usage examples.

The **Update ProShares ETF data** GitHub Actions workflow (`.github/workflows/update-data.yml`) runs on its schedule, see [Update controls](#update-controls), and on manual dispatch. It exposes the most common controls as inputs (at most 25 including `advanced`), accepts every other control through the `advanced` JSON input, and commits `api/proshares/**` and nothing else - a data run never rewrites app code or CI config. All supplied filters use **AND** logic.

Updater output shows the catalog header, then numbered per-fund `ok` or `FAILED` lines **on completion**, followed by totals; it does not print per-fund start lines. Filtered funds appear in the final count only. Actual retry and fallback warnings are retained for diagnosis.

<a id="data-sources"></a>
### Data sources

The app reads the static feed `./api/proshares`, built from: the official ProShares ETF finder, per-fund product pages and distribution summary, plus the official daily holdings, NAV history, performance and split files; Yahoo Finance daily charts for the swing, dividend and benchmark metrics, the price ranges and the candles

| Block | Source | Notes |
| --- | --- | --- |
| Fund universe, name, asset class, marketing category, geared strategy, daily objective, index/benchmark, net assets, inception date, fact-sheet link | [`/our-etfs/find-proshares-etfs`](https://www.proshares.com/our-etfs/find-proshares-etfs) (56 strategic ETFs) + [`/our-etfs/find-leveraged-and-inverse-etfs`](https://www.proshares.com/our-etfs/find-leveraged-and-inverse-etfs) (117 geared ETFs) | The two finder tables are server-rendered and carry the provider's own vocabulary. Their "All ETFs" counts (56 + 117 = **173**) match the official data host's ticker set exactly - no fund is missing on either side. |
| CUSIP, expense ratio, NAV, market price, trading volume, 30-day median bid/ask spread, distribution frequency, SEC 30-Day Yield (where published), 12-Month Yield, characteristics (# holdings, P/E, P/B, average market cap, weighted average yield to maturity), exposures (country/currency/sector weights), month-end + quarter-end total returns | per-fund product page `https://www.proshares.com/our-etfs/strategic/<ticker>` and `https://www.proshares.com/our-etfs/leveraged-and-inverse/<ticker>` | Server-rendered HTML parsed by stable element ids (`snapshot-*`, `price-*`, `characteristics-*`, `distributions-sec30DayYield`, `distributions-12MonthYield`, `month-end-total-returns*`) plus the page-embedded exposure JSON blocks; no browser and no JavaScript execution is needed. |
| Daily holdings (every position of every fund) | [`psdlyhld.csv`](https://accounts.profunds.com/etfdata/psdlyhld.csv) - all funds - or `…/ByFund/<TICKER>-psdlyhld.csv` per fund | The official ProShares/ProFunds data host (a plain Apache directory listing). The file starts with a 4-line preamble (`PORTFOLIO HOLDINGS INFORMATION`, `AS OF <date>`, a blank line) and then `Fund Ticker, Fund Name, Security Ticker, Security Sedol, Security Description, Coupon, Maturity Date, Shares/Contracts, Exposure Value (Notional + G/L), Market Value`. `.xls` twins exist; the CSV is used. The Security Ticker is the local exchange code without an exchange (EFAD lists `TEL` for Telenor and `NEM` for Nemetschek), so a bare ticker is published only for a U.S. listing: a ticker the Nasdaq Trader symbol directory lists, held under a North American SEDOL (starting with `2`) or under a name of the same company; other rows, and every swap, future, currency contract and debt row, publish `-`. When the symbol directory fails, the file's ticker is published as before. The file has no ISIN and no currency, so a few local lines also fit a U.S. listing of another security: a short per-fund table (`TICKER_EXCEPTIONS` in the updater, each entry with its evidence) publishes `-` for them (SAP and ASML in EFAD and EUDV, ASML in TINY, BHP and Rio Tinto in ION, APA Group in EFAD and TOLZ, Auckland Airport in TOLZ) |
| NAV, shares outstanding and total net assets history | [`historical_nav.csv`](https://accounts.profunds.com/etfdata/historical_nav.csv) - all funds - or `…/ByFund/<TICKER>-historical_nav.csv` per fund | The per-fund file is the "NAV History" link on every fund page. Columns: `Date, ProShares Name, Ticker, NAV, Prior NAV, NAV Change (%), NAV Change ($), Shares Outstanding (000), Assets Under Management`; dated `MM/DD/YYYY`, descending. |
| Returns (NAV and market price, month-end and quarter-end) | [`etf_performance.csv`](https://accounts.profunds.com/etfdata/etf_performance.csv) | `Fund Name, Fund Symbol, Return Type (NAV/MARKET), Data Period (MONTH/QUARTER), Return Effective Date, 1-Month, 3-Month, 6-Month, Year-To-Date, 1-Year, 3-Year, 5-Year, 10-Year, Return Since Inception, Inception Date`. The feed keeps the NAV basis, matching every other return figure. |
| Splits | [`etf_splits.csv`](https://accounts.profunds.com/etfdata/etf_splits.csv) | `Symbol, Name, Pre Split Cusip, Post Split Cusip, Split Type, Ratio, Date of Split`; the published NAV history is **not** split-adjusted, so returns always come from the official performance file and split dates are only reported in `meta.json`. |
| Distribution history (declare/ex/record/payable dates, cash, capital gains, return of capital) | `https://www.proshares.com/api/distributionsummary?fund=<TICKER>&year=<YYYY>` | The endpoint that hydrates the fund page's own Distributions tab. Plain JSON, one object per payout (`CashDividendPerShare`, `Dividend`, `EffectiveDate`, `ExDate`, `PayableDate`, `RecordDate`, `LongTermCapGains`, `ShortTermCapGains`, `ReturnOfCapital`, `SpecialPerShare`, `OtherPerShare`, `Symbol`). A year without payouts answers `[]`; the `year` parameter is required (a blank year returns the site's HTTP 500 error page). |
| Listing exchange (Overview only) | [Nasdaq Trader symbol directory](https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt) + `otherlisted.txt` | ProShares does not print the listing exchange on its pages; the symbol directory resolves it by ticker. A dash when the ticker is not listed there. |

Every one of those sources is official and machine-readable: the whole feed is built without scraping a single document, without a headless browser and without a third-party data vendor.

#### Why the ProShares/ProFunds data host

`accounts.profunds.com/etfdata` is the distribution host ProShares itself links to from every fund page ("NAV History" -> `ByFund/<TICKER>-historical_nav.csv`). Its directory listing is the authoritative fund universe for the data files, and the bulk files (`psdlyhld.csv`, `historical_nav.csv`, `etf_performance.csv`, `etf_splits.csv`) are refreshed every trading day right after NAV publication - the same numbers the website renders.

<a id="metrics"></a>
### Metrics and caveats

Official NAV, price, yield and return figures are copied from ProShares sources as published; the only computed values are premium/discount, position weights and cumulative 3Y/5Y/10Y returns, each labelled as derived in `meta.json`. A missing figure is shown as a dash and is never treated as zero.

| Metric | Status | Reason |
| --- | --- | --- |
| **SEC Yield (30-day)** | 41 populated / 132 with a dash in the current feed | **Official ProShares field, not a universal data limitation.** `distributions-sec30DayYield` reports NOBL 2.09%, IGHG 5.42%, HYHG 6.85% on sampled pages (as of 8/31/2026; values can change). The current 173-fund refresh records 132 fund pages without a published SEC 30-day field, including TQQQ, AGQ, BOIL, SPCF, IQMM, UCOP, UPAL and UPLT; their values stay `null`/a dash, even if they pay distributions. IGHG/HYHG also show a distinct *Weighted Average Yield to Maturity*; IQMM reports **SEC 7-Day Yield**, not SEC 30-Day Yield - do not substitute either. `meta.yields.secYieldKind` records the per-fund source or omission; these counts may change with future publications. |
| **Dividend Yield** | a dash for 24 of 173 funds | **21 have no payouts in the published official distribution histories:** ACQQ, ACRT, ACSP, AGQ, BOIL, DAT, EUO, GLL, KOLD, OND, SCO, SVXY, UCO, UGL, ULE, UVXY, VIXM, VIXY, YCL, YCS, ZSL. **3 paid but have no published frequency:** UCOP, UPAL, UPLT each have June/September payouts; without a provider cadence an annualized estimate would be a guess. Where a fund has a published cadence and an actual payout but no official 12-Month Yield, the updater instead labels a computed **indicated yield** (`latest dividend × payments/yr ÷ NAV`) with the explanation in `meta.yields.effectiveYieldBasis` / `metrics.dividendYieldBasisText`. IQMM pays Weekly and has 3.6013% indicated (not an official 12-Month Yield); SPCF paid and shows 1.8668% indicated. Counts reflect the currently committed feed and may change on refresh. |
| **Net assets (AUM)** | `aum` text and `aumValue` always agree | Both come from the newest row of the official NAV history file (`netAssetsAsOf` is that row's date); the fund page value is used only when the file has no value. |
| **Young-fund horizons** | `null`, never `0` | 1Y/3Y/5Y/10Y returns (and `siAnn` under one year) are published only when the fund is old enough at the table date (calendar anniversary of its inception, inclusive). An `irregular` distribution cadence gives no indicated yield (no guessed payment count). |
| **Consistency** | per fund, all or nothing | If the performance file, NAV history, distribution history or holdings failed for an already published fund, the previous complete files are kept. Files are written atomically; pages first, then `meta.json`, stale pages last. `index.json` lists every fund that has a `meta.json` and is not rewritten when only `generatedAt`/`catalogReadAt` moved. `NEW FUNDS: ...` is printed (and added to the step summary) when a fund is published for the first time, also when its first read failed and a later run succeeds; `NEW FUNDS (not published yet): ...` names new catalog funds whose first read failed. A catalog-only row that the live catalog no longer lists (an old mistyped `TICKERS` entry) is dropped. Dates are read as plain calendar text, never through the machine's time zone. |
| **Run order and soft deadline** | stalest first | An unbounded run (`MAX_FETCHES=0`) processes funds without published data first, then the oldest published as-of date (`asOfDate`, `netAssetsAsOf`, `metrics.performanceAsOf`), ties alphabetical. The run stops taking new funds after 25 minutes and still writes the index; the skipped funds keep their published files and are first in line next time, so the tail of the list never starves. The log and the step summary report how many funds were refreshed and the oldest remaining as-of date. A bounded run (`MAX_FETCHES` > 0) keeps walking the alphabetical cursor. |
| **Distribution Frequency** | `00 - None` in the catalog for 19 funds | The provider omits cadence for 16 without payouts **and** UCOP, UPAL, UPLT, which paid twice but still have no declared frequency. The raw feed retains the missing label, a dash; the catalog formats it as `00 - None` (no published schedule, **not** proof of no payouts), monthly as `01 - Monthly`, quarterly `04 - Quarterly`, semiannual `06 - Semi-annually`, annual `12 - Annually`, irregular `99 - Irregular`. The updater reads `distributions-distributionFrequency` or `snapshot-distributions`. IQMM's published `Weekly` displays verbatim; no cadence is inferred from dates. |
| **TR 1Y / 3Y / 5Y / 10Y, CAGR 3Y / 5Y / 10Y, SI Ann., mo1 / mo3 / mo6** | a dash for funds without a published tenor | Blanks match the official `etf_performance.csv`; do not treat them as zero or backfill an annualized figure with a cumulative one. In the current feed (generated 2026-09-24T04:14:19Z): `tr1y` 16 nulls, `tr3y` 37, `tr5y` 48, `tr10y` 60, `cagr3y` 37, `cagr5y` 48, `cagr10y` 60, `siAnn` 16, `mo1` 3, `mo3` 6, `mo6` 10. Many are young relative to the last official month-end cutoff (e.g. ACQQ/ACRT/ACSP, EQQQ, SKHU, SPCF, BUYB, IQMM). Quarter-end date missing for 5 (ACQQ, ACRT, ACSP, EQQQ, SKHU). |
| **`returnsBasis`, `performanceAsOf`** | present on every `funds[].metrics` | The last two keys of `metrics`. `returnsBasis` is a non-empty label of how returns are computed: official ProShares NAV total returns from `etf_performance.csv` (month-end), with cumulative 3Y/5Y/10Y derived from the published annualized figures. `performanceAsOf` is the ISO `YYYY-MM-DD` `Return Effective Date` of that performance table row (the month-end the returns are as of, not the NAV date); `null` only when the fund has no published performance row. |
| **Expense Ratio (Gross / Net)** | 0 blank values in the current feed | Some strategic funds publish only one `Expense Ratio`, so the updater uses that same published number for both display fields; it does **not** imply a separately published gross ratio. Funds that publish distinct gross/net values (e.g. TQQQ 0.97%/0.82%) retain both verbatim; the headline `ter`/`terValue` is net. Provenance and any waiver footnote live in `meta.expenseRatio`. In the current feed all 173 index `terValue`, `terGrossValue`, `terNetValue` and per-fund gross/net values are populated. |
| **Expense Ratio (Net) footnote** | fixed | **Fixable gap - now fixed.** 4 funds (EZJ, PEX, TOLZ, UCYB) publish `1.17%*` etc with footnote markers. Updater now strips via `cleanRatioText` / `ratioValue` / `expenseRatioFootnote` - `terValue` now 0 nulls (was 4). |
| **ISIN, FIGI, position CUSIP** | a dash when not officially supplied | All 173 funds have a published fund-level CUSIP, but no fund-level ISIN in the current source (173 null); ProShares does not supply FIGI or per-position CUSIP in the holdings CSV. Positions with a `Security Sedol` use that SEDOL in the `Identifier` column, including bonds; derivatives/cash without one remain blank instead of inventing an identifier. |
| **Premium / Discount** | computed, 0 blank in current feed | The fund page renders NAV and market price but links to a separate tool for premium/discount. The feed computes `(market price − NAV) / NAV × 100` from those two official numbers and says so in `meta.json`; no third-party value is substituted. |
| **Listing exchange** | from Nasdaq Trader; 0 blank in current feed | Not published on ProShares pages; the official Nasdaq Trader symbol directory resolves all 173 current tickers. A future newly listed fund absent from the directory would honestly show a dash. |
| **Weight per position** | computed | The official holdings file has no weight column. The updater computes `position market value (or notional exposure for derivatives) ÷ fund net assets implied by the file's summed market values × 100`, reproducing the published page weights (previously verified for NOBL BDX `1.73%`, TQQQ NVDA `3.11%` and a Barclays swap `29.64%`, AGQ Silver DEC26 `77.04%`, IGHG Morgan Stanley `1.62%`, and several others). ProShares renders `--` for residual `Net Other Assets (Liabilities)` and its cash equivalents (`TREASURY BILL`, `PROSHARES GENIUS MNY MKT ETF`) -> those keep a dash as weight (`isWeightlessRow`). Bond/future/swap rows do carry a weight. Some geared funds legitimately total roughly −300% to +300%, not a feed error. |
| **Cumulative TR 3Y/5Y/10Y** | derived from the official annualized figures | ProShares publishes annualized 3Y/5Y/10Y (and since-inception) returns only; the cumulative tenors are derived as `(1 + annualized)^n − 1` and labelled as derived in `meta.json`. |
| **Holdings for brand-new funds** | 0 missing in current feed | All 173 current funds have holdings/history pages. A future brand-new fund may precede its first published holdings file; only then should the Holdings tab show an explanatory empty state. |

`metrics.dividendYieldBasis` is a short code for the definition behind `dividendYield` (`null` exactly when the yield is `null`). The former free text of that key now lives in `metrics.dividendYieldBasisText`.

| Code | Meaning for ProShares |
| --- | --- |
| `official-trailing-12m` | The official ProShares 12-Month Yield from the fund page (sum of the last 12 months of dividends over the last month's NAV) |
| `indicated` | No official yield: regular distributions of a year / last close, computed by the updater |
| `null` | No yield (no distributions, or no published frequency to annualize) |

`official-distribution-rate`, `official-other` and `computed-trailing-12m` are not produced for new data; `official-other` appears only when an older row with unrecognized text is migrated.

- Swing metrics (shared `swing` block, the formulas of the Stocks feed) from the Yahoo Finance daily closes since listing (chart API, split-adjusted, not dividend-adjusted; the published NAV and market price history is not split-adjusted), with the last close as the price. Read for every fund the run updates (none after the 25-minute soft deadline); a failed chart, or one that starts more than 31 days after the published history, keeps the published values; `null` (never `0`) when the history is too short:
  - `pctFrom52wHigh` - last close against the highest close of the last 52 weeks, in percent
  - `athPrice`, `athDate`, `athBasis` - highest close of the whole history, its date and the history it covers (`daily closes since <first date>`)
  - `pctFromAth` - last close against `athPrice`, in percent
  - `volatility1y` - annualized volatility of the last 252 daily log returns, in percent (needs 253 closes)
  - `sigmaFromMean60d` - distance of the last close from the mean of the last 60 closes, in sample standard deviations
  - `high60d`, `low60d` - highest and lowest of the last 60 closes
- Dividend metrics (shared `dividends` block, the formulas of the Stocks feed) from the Yahoo Finance dividend events of the daily chart since listing (split adjusted; the published distribution table is not), read from the same Yahoo request as the swing metrics (no extra request); a failed or truncated chart keeps the published values; `null` (never `0`) when unknown:
  - `dividendRate` - the last N regular distributions (N 52, 12, 4, 2, 1 by `payFrequency`) counted back from the newest while it is within 1.5 periods of the last bar, else the regular ones of the last 12 calendar months; a special distribution (more than 3 times the usual one) is left out, a cut of a quarterly or slower payer counts at its new level
  - `dividendGrowth`, `dividendGrowth3y`, `dividendGrowth5y` - last complete calendar year against 1, 3, 5 years earlier (3 and 5 as a yearly rate), the listing year is never a base
  - `dividendStreak` - complete calendar years in a row with a higher sum
  - `dividendCut10y` - `true` when a year of the last 10 paid more than 20% less than its base year and the next year did not come back
  - `paymentsPerYear` - the regular distributions summed in `dividendRate`
  - `payFrequency` - `weekly`, `monthly`, `quarterly`, `semiannual`, `annual` or `irregular` from the calendar months of the distributions with ex-dates in the last 12 months; `null` for a fund under a year old that is not visibly monthly
- Benchmark metrics (shared `benchmark` block) against SPY and QQQ from the same Yahoo daily chart (`close` for price metrics, `adjclose` for total-return metrics), read from the same Yahoo request as the swing metrics, plus one SPY and one QQQ chart per run; horizons start on the calendar date 1, 3, 5 or 10 years before the last bar; a failed or incomplete chart keeps the published values; `null` (never `0`) for a fund younger than the horizon:
  - `perf1y`, `perf3y`, `perf5y`, `perf10y`, `perfSi` - price return over the horizon and since listing (split adjusted, dividends not included), in percent
  - `maxDrawdown1y`, `maxDrawdown3y`, `maxDrawdown5y`, `maxDrawdown10y` - deepest fall from a running peak of the adjusted close, in percent
  - `vsSpy1y` ... `vsSpy10y`, `vsQqq1y` ... `vsQqq10y` - total-return CAGR minus the benchmark's over the same dates, in percentage points a year
  - `beta1ySpy`, `corr1ySpy`, `beta1yQqq`, `corr1yQqq` - beta and correlation of the last 252 daily log returns against the benchmark
  - `upCapture3ySpy`, `downCapture3ySpy`, `upCapture3yQqq`, `downCapture3yQqq` - upside and downside capture over the last 36 complete months, in percent
  - `relStrength3mSpy`, `relStrength3mQqq` - 3-month price return minus the benchmark's, in percentage points
  - `stressReturnSpy`, `stressBasisSpy`, `stressReturnQqq`, `stressBasisQqq` - total return during the benchmark's latest fall of 10% or more in the last 5 years, and that episode (`SPY -19% 2025-02-19 to 2025-04-08`)
  - `benchmarkAsOf` - last date the fund and SPY (else QQQ) have in common
- Price ranges (shared `price-ranges` block, the rules of the Stocks feed and of the workspace pattern `price-ranges-feed`) in `api/proshares/ranges.json`, not in `index.json`: per fund the lowest and highest daily close (split adjusted, not dividend adjusted) of nine windows `1W`, `1M`, `1Q`, `6M`, `1Y`, `2Y`, `3Y`, `5Y`, `10Y`, with the last close (`close`, `asOf`) and the first one (`since`), one fund per line. Read from the same Yahoo request as the swing metrics (no extra request). A window starts 7 days (1W) or 1 to 120 calendar months before the last close and includes that day; a window the fund is too young for is `null` in `low` and `high` (never a range since listing). A failed or truncated chart keeps the published entry, a fund without data has none, `generatedAt` moves only when a range moved
- Candles (shared `candles` block, the rules of the Stocks feed and of the workspace pattern `candles-feed`) in `api/proshares/candles.json`, not in `index.json`: per fund the last three candles (the one before the previous, the previous, the current) of `D`, `W`, `M`, `Q`, `Y` by daily closes (split adjusted, not dividend adjusted; a candle is `[start, low, high, close]`, a week starts on Monday, `null` for a period without bars) and the highest close before the previous and before the current month (`ath`), with the last close (`close`, `asOf`) and the first one (`since`), one fund per line. Read from the same Yahoo request as the swing metrics (no extra request). A failed or truncated chart keeps the published entry, a fund without data has none, `generatedAt` moves only when a candle moved

These counts describe the **2026-09-24T04:14:19Z committed feed**, after a separately pushed data update that regenerated all 173 fund metadata files. The 132 missing SEC 30-day yields reflect pages without that field in this run, not a claim that those funds can never publish it; recheck on subsequent updates.

<a id="update-controls"></a>
### Update controls

| Control | Default | Meaning |
| --- | --: | --- |
| `MAX_FETCHES` | `0` | Funds to process; `0` = full pass. A positive value takes the next batch after the cursor in `api/proshares/update-state.json`, wrapping around at the end. The cursor is scoped to the catalog-level selection (`TICKERS`, `CATEGORY`, `AUM`); a `TICKERS` run never reads, writes or deletes it. The run also stops taking new funds after 25 minutes and still writes the index. |
| `REQUEST_SLEEP` | `2` | Seconds between outgoing request starts, paced per worker lane (the lane slot is reserved before waiting); every request has a 45 s timeout and a 403 is retried at most once; keeps requests polite to proshares.com and the data host. |
| `CONCURRENCY` | `3` | Parallel fund workers (about 1.5 requests per second with `REQUEST_SLEEP=2`); keep low, proshares.com sits behind a WAF that answers 403 while throttling. |
| `AUM` | `":"` | `min:max` net-asset range; also accepts `nano`/`micro`/`small`/`mid`/`large` presets and `K`/`M`/`B`/`T` suffixes. |
| `TER` | `":"` | Expense-ratio range in percent, `min:max`. |
| `DIVIDEND_YIELD` | `":"` | `min:max` against the same official 12-Month or computed indicated value that the feed shows (requires fetching official distribution rows when 12-Month Yield is absent). |
| `SEC_YIELD` | `":"` | Inclusive `min:max` against the official SEC 30-Day Yield on each fund page; `:` imposes no restriction, but an active bound excludes a fund whose page omits this field. |
| `TICKERS` | `""` | Space, comma or semicolon separated ticker allowlist; ANDed with the other filters, never overriding them. An entry that is not a ticker, or a ticker that is neither in the live catalog nor a published fund, is an error before any fund request (nothing is written). |
| `CATEGORY` | `""` | Substring match on the ProShares asset class (Equity, Fixed Income, Commodity, Crypto-Linked, Cash, Alternative, Volatility). |
| `HOLDINGS_PAGE_SIZE` | `250` | Rows per generated holdings JSON page. |
| `HISTORY_PAGE_SIZE` | `1000` | Rows per generated history JSON page (alias `HISTORICAL_PAGE_SIZE`). |
| `HISTORY_RANGE` | `max` | NAV-history window: `max` or a number of years, months or days such as `10y`, `36m` or `90d`; a zero window (`0y`) is an error. A window refreshes only its own days: published rows older than the window are kept, and only when the published history has the window's first day with the same NAV (the history has no market price); a gap or a revised (split-adjusted) NAV keeps the fund as published and reports it failed. A fund with no published history gets just the window. |
| `DISTRIBUTION_YEARS` | `10` | Calendar years of distribution history per fund (the endpoint is year-scoped). A fund that already publishes distributions re-reads only the current and previous year and keeps the older published rows; a full walk of all years runs when nothing is published yet or `distributions.refreshedAt` in its `meta.json` is 90 to 120 days old (a per-ticker offset spreads the refreshes over several runs). |
| `MAX_RETRIES` | `3` | Retries after the initial request for network errors and HTTP 403/408/425/429/5xx; integer of at least 1. |
| `STORE_RAW_DOWNLOADS` | `false` | Keep one raw sample of each source under `api/proshares/raw`. |
| `VERBOSE` | `false` | Print per-fund retry and fallback notices. |
| `USE_SYSTEM_CA` | `auto` | TLS trust store: `auto` restarts the updater once with Bun's `--use-system-ca` when a request fails with an untrusted-certificate error; `true` always uses the system CA store; `false` never restarts. Not an individual workflow input: use `advanced`, the config file or the CLI environment. |
| `PERFORMANCE_YTD` / `_1Y` / `_3Y` / `_5Y` / `_10Y` | `":"` | Annualized-return `min:max` ranges per tenor (set through `advanced` in the workflow). |
| `TOTAL_RETURN_YTD` / `_1Y` / `_3Y` / `_5Y` / `_10Y` | `":"` | Cumulative-return `min:max` ranges per tenor (set through `advanced` in the workflow). |

Workflow inputs: `tickers`, `max_fetches`, `request_sleep`, `concurrency`, `category`, `aum`, `ter`, `dividend_yield`, `sec_yield`, `holdings_page_size`, `history_page_size`, `history_range`, `distribution_years`, `max_retries`, `store_raw_downloads`, `verbose` and `advanced`. The remaining controls are reachable through `advanced`, for example `{"PERFORMANCE_1Y": "5:", "TOTAL_RETURN_YTD": ":20"}`.

There is no `SKIP_YAHOO` switch or Yahoo fallback: this updater uses the official ProShares pages, data host and distributions API. `SKIP_YAHOO` is not a control: it is rejected as an unknown key in the config file, `advanced` JSON and workflow inputs, and an environment variable of that name is ignored.

`TICKERS` combines with the AUM/TER/yield filters using AND logic; it does not override them. A young fund that lacks a requested 3Y/5Y/10Y figure passes a return filter (nothing is invented), while a fund without AUM/TER under an active AUM/TER filter fails it. Funds that did not update successfully keep their previously published metadata and data files, so a bounded or partly failed run can never empty the site.

The data commit of the workflow (and of `investments/scripts/update-data.sh`) is the shared `scripts/data-commit.ts`: a run whose values did not change commits nothing (our own `generatedAt`-like stamps are ignored, issuer dates such as `asOf` are data), every data commit is `chore(data): update data`, and 10 or more data commits in a row at the tip of `main` become one commit (`--force-with-lease`, the files stay the same and no other commit is rewritten; repository variable `SQUASH_AFTER`, `0` = never).

The data schedule of the workflow: it starts every workday at 8:29, 19:36 and 22:33, and on Saturday at 8:29 New York time, minutes computed for this repo from measured run times so that the data apps sharing a source start one after another instead of all at once. `scripts/slot-guard.ts` lets one successful run serve a slot (from one planned start to the next, read from the workflow's own cron lines): a late or second automatic start (the schedule, or a dispatch with `advanced` `{"starter":"..."}`) ends green in seconds, a manual run always runs.

<a id="examples"></a>
### Examples

```bash
./scripts/update-data.ts -l 3   # for tests: 3 funds, same as MAX_FETCHES=3
MAX_FETCHES=10 ./scripts/update-data.ts
TICKERS="NOBL TQQQ IGHG" ./scripts/update-data.ts
CATEGORY=Commodity AUM="300M:" ./scripts/update-data.ts
DISTRIBUTION_YEARS=20 HISTORY_RANGE=5y ./scripts/update-data.ts
STORE_RAW_DOWNLOADS=1 ./scripts/update-data.ts
```

Manual workflow run with advanced overrides (blank inputs inherit `scripts/update-data.config.json`):

```json
{"PERFORMANCE_1Y": "5:", "HISTORY_RANGE": "10y"}
```

[back to contents](#toc)

<a id="holdings-upload"></a>
## Uploading the official holdings file in the browser

The dropzone in the toolbar accepts the official ProShares daily holdings download - either one fund's own file (`NOBL-psdlyhld.csv`, the "Download Holdings" link target of every fund page) or the all-funds `psdlyhld.csv`. It is parsed in the browser (the file is sent nowhere) and shows the same tickers as the published holdings: the updater writes `api/proshares/us-listings.json`, the part of the Nasdaq Trader symbol directory that the holdings file names, and the page reads it, so a local exchange code of a foreign line shows `-`. A symbol that file does not know yet, or all of them when it cannot be read, keeps the file's ticker, except swaps, futures and debt lines. The parsed rows are merged into the catalog and overrides that fund's holdings for the session; the static feed is untouched and the upload disappears on reload. Holdings files for funds that are not in the catalog are added as `Uploaded` entries so a brand-new ETF can still be inspected.

[back to contents](#toc)

<a id="verification"></a>
## TypeScript and verification

The browser app lives in `src/`: `index.html` is the markup, `index.css` Tailwind CSS 4 with the component styles, `main.tsx` the TypeScript app. Parcel bundles them into `dist/`. Bun runs TypeScript out of the box, so there is no `tsconfig.json` and no `typescript` package, and none is added. `.github/workflows/github-pages.yml` deploys `dist/` to GitHub Pages

Verification before every publish:

```bash
bun install --frozen-lockfile
bun test
bun build --target=bun scripts/update-data.ts --outfile=/dev/null
git diff --check
```

`bun test` runs `scripts/update-data.test.ts`, small samples inside the file, and checks that the config file has exactly the controls of the updater. It does not check types

[back to contents](#toc)

<a id="brands-table"></a>
## Brands table

| Brand | Where to get the data |
| --- | --- |
| **AAM** | [aamlive.com](https://www.aamlive.com/ETF) \| [AAM](https://daggerok.github.io/AAM/) |
| **abrdn (Aberdeen)** | [aberdeeninvestments.com](https://www.aberdeeninvestments.com/en-us/investor/funds/etfs) \| [aberdeen](https://daggerok.github.io/aberdeen/) |
| **Amplify** | [amplifyetfs.com](https://amplifyetfs.com/) \| [Amplify](https://daggerok.github.io/Amplify/) |
| **ARK Invest** | [ark-funds.com](https://www.ark-funds.com/our-etfs/) \| [ARK](https://daggerok.github.io/ARK/) |
| **Capital Group** | [capitalgroup.com](https://www.capitalgroup.com/advisor/investments/exchange-traded-funds.html) \| [Capital-Group](https://daggerok.github.io/Capital-Group/) |
| **Fidelity** | [fidelity.com](https://www.fidelity.com/etfs) \| [Fidelity](https://daggerok.github.io/Fidelity/) |
| **First Trust** | [ftportfolios.com](https://www.ftportfolios.com/Retail/etf/etflist.aspx) \| [First-Trust](https://daggerok.github.io/First-Trust/) |
| **Franklin Templeton** | [franklintempleton.com](https://www.franklintempleton.com/investments/options/exchange-traded-funds) \| [Franklin](https://daggerok.github.io/Franklin/) |
| **Global X** | [globalxetfs.com/explore](https://www.globalxetfs.com/explore) \| [Global-X](https://daggerok.github.io/Global-X/) |
| **Goldman Sachs** | [am.gs.com](https://am.gs.com/en-us/individual/funds?locale=en-us&audience=individual&sf=funds&filters=funds%7CETF&limit=100) \| [Goldman-Sachs](https://daggerok.github.io/Goldman-Sachs/) |
| **Invesco** | [invesco.com](https://www.invesco.com/us/en/financial-products/etfs.html) \| [Invesco](https://daggerok.github.io/Invesco/) |
| **iShares** | [ishares.com](https://www.ishares.com/) \| [iShares](https://daggerok.github.io/iShares/) |
| **JPMorgan** | [am.jpmorgan.com](https://am.jpmorgan.com/us/en/asset-management/adv/products/fund-explorer/etf) \| [JPMorgan](https://daggerok.github.io/JPMorgan/) |
| **NEOS** | [neosfunds.com](https://neosfunds.com/#explore-etfs) \| [Neos](https://daggerok.github.io/Neos/) |
| **Northern Trust** | [etfs.ntam.northerntrust.com](https://etfs.ntam.northerntrust.com/us/en/individual/funds) \| [Northern-Trust](https://daggerok.github.io/Northern-Trust/) |
| **Pacer ETFs** | [paceretfs.com](https://www.paceretfs.com/products/) \| [Pacer](https://daggerok.github.io/Pacer/) |
| **Parametric** | [eatonvance.com](https://www.eatonvance.com/products/etfs.html) \| [Parametric](https://daggerok.github.io/Parametric/) |
| **ProShares** | [proshares.com](https://www.proshares.com/our-etfs/find-proshares-etfs) \| [ProShares](https://daggerok.github.io/ProShares/) |
| **Schwab** | [schwabassetmanagement.com](https://www.schwabassetmanagement.com/products) \| [Schwab](https://daggerok.github.io/Schwab/) |
| **SP Funds** | [sp-funds.com](https://www.sp-funds.com/) \| [SP-Funds](https://daggerok.github.io/SP-Funds/) |
| **SPDR** | [ssga.com](https://www.ssga.com/us/en/intermediary/etfs/fund-finder) \| [SPDR](https://daggerok.github.io/SPDR/) |
| **Sprott ETFs** | [sprottetfs.com](https://sprottetfs.com/) \| [Sprott](https://daggerok.github.io/Sprott/) |
| **Tema ETFs** | [temaetfs.com](https://temaetfs.com/funds) \| [Tema](https://daggerok.github.io/Tema/) |
| **Themes ETFs** | [themesetfs.com/etfs](https://themesetfs.com/etfs) \| [Themes](https://daggerok.github.io/Themes/) |
| **VanEck** | [vaneck.com](https://www.vaneck.com/us/en/etf-mutual-fund-finder/) \| [VanEck](https://daggerok.github.io/VanEck/) |
| **Vanguard** | [investor.vanguard.com](https://investor.vanguard.com/etf/list) \| [Vanguard](https://daggerok.github.io/Vanguard/) |
| **VictoryShares** | [vcm.com VictoryShares ETFs](https://www.vcm.com/products/victoryshares-etfs/victoryshares-etfs-list) \| [VictoryShares](https://daggerok.github.io/VictoryShares/) |
| **WisdomTree** | [wisdomtree.com](https://www.wisdomtree.com/investments) \| [WisdomTree](https://daggerok.github.io/WisdomTree/) |
| **Xtrackers** | [etf.dws.com](https://etf.dws.com/en-us/etf-products/) \| [Xtrackers](https://daggerok.github.io/Xtrackers/) |

[back to contents](#toc)

<a id="sibling-applications"></a>
## Sibling applications

| Application | Data provider | Repository |
| --- | --- | --- |
| AAM | Official AAM catalog/detail HTML + full holdings XLS + SEC N-PORT holdings fallback + Yahoo market history/dividends | [AAM](https://github.com/daggerok/AAM) |
| abrdn (Aberdeen) | Official Aberdeen gateway + SEC N-PORT holdings fallback + Yahoo history/dividends | [aberdeen](https://github.com/daggerok/aberdeen) |
| Amplify | Amplify ETFs Firestore data feed + SEC EDGAR N-PORT-P holdings fallback + Yahoo Finance history/dividends | [Amplify](https://github.com/daggerok/Amplify) |
| ARK Invest | ark-funds.com fund pages + overview/NAV-history/performance JSON + official daily holdings CSV + SEC EDGAR N-PORT-P holdings fallback + Yahoo Finance distributions/history fallback | [ARK](https://github.com/daggerok/ARK) |
| Capital Group | Official Capital Group fund data + SEC N-PORT holdings fallback + Yahoo history fallback | [Capital-Group](https://github.com/daggerok/Capital-Group) |
| Fidelity | SEC EDGAR N-PORT-P + Yahoo Finance | [Fidelity](https://github.com/daggerok/Fidelity) |
| First Trust | ftportfolios.com official ETF list + fund summary, holdings, distribution and price-history export pages + SEC EDGAR N-PORT-P holdings fallback + Yahoo Finance history fallback | [First-Trust](https://github.com/daggerok/First-Trust) |
| Franklin Templeton | franklintempleton.com ETF listings + product pages + SEC EDGAR N-PORT-P | [Franklin](https://github.com/daggerok/Franklin) |
| Global X | globalxetfs.com Next.js catalog and fund pages + dated full-holdings CSV | [Global-X](https://github.com/daggerok/Global-X) |
| Goldman Sachs | am.gs.com fund data API (catalog, fund details, daily full holdings) + SEC EDGAR N-PORT-P holdings fallback | [Goldman-Sachs](https://github.com/daggerok/Goldman-Sachs) |
| Invesco | invesco.com fund pages and sitemap + official Invesco fund API (monthly returns, NAV, AUM, yields, daily holdings, expense ratio) + SEC EDGAR N-PORT-P holdings fallback + Yahoo Finance history/dividends | [Invesco](https://github.com/daggerok/Invesco) |
| iShares | iShares (BlackRock) product workbooks | [iShares](https://github.com/daggerok/iShares) |
| JPMorgan | am.jpmorgan.com fund explorer + product-data JSON | [JPMorgan](https://github.com/daggerok/JPMorgan) |
| NEOS | neosfunds.com lineup table + official fund pages + daily holdings CSV | [Neos](https://github.com/daggerok/Neos) |
| Northern Trust | etfs.ntam.northerntrust.com funds list + per-fund CSV/JSON downloads | [Northern-Trust](https://github.com/daggerok/Northern-Trust) |
| Pacer ETFs | paceretfs.com product catalog and fund pages (Cloudflare WAF; r.jina.ai proxy fallback) + SEC EDGAR N-PORT-P (Pacer Funds Trust) + Yahoo Finance history/dividends | [Pacer](https://github.com/daggerok/Pacer) |
| Parametric | eatonvance.com ETF catalog and Parametric product pages + SEC EDGAR N-PORT-P holdings + Yahoo Finance history/dividends | [Parametric](https://github.com/daggerok/Parametric) |
| ProShares | proshares.com ETF finder + fund pages + official data host | [ProShares](https://github.com/daggerok/ProShares) |
| Schwab | schwabassetmanagement.com product pages + CSV exports | [Schwab](https://github.com/daggerok/Schwab) |
| SP Funds | sp-funds.com homepage catalog, fund pages and daily holdings CSV + SEC EDGAR N-PORT-P holdings fallback + Yahoo Finance history/dividends | [SP-Funds](https://github.com/daggerok/SP-Funds) |
| SPDR | SSGA / State Street public feeds | [SPDR](https://github.com/daggerok/SPDR) |
| Sprott ETFs | sprottetfs.com fund pages + SEC EDGAR N-PORT-P (Sprott Funds Trust) + Yahoo Finance history/dividends | [Sprott](https://github.com/daggerok/Sprott) |
| Tema ETFs | Tema official fund pages + dated daily holdings CSV; SEC EDGAR N-PORT-P holdings fallback only + Yahoo Finance price/history/dividend fallback | [Tema](https://github.com/daggerok/Tema) |
| Themes ETFs | themesetfs.com catalog + daily holdings CSV + Yahoo Finance history/dividends + SEC N-PORT-P holdings fallback | [Themes](https://github.com/daggerok/Themes) |
| VanEck | vaneck.com ETF finder + product pages | [VanEck](https://github.com/daggerok/VanEck) |
| Vanguard | Vanguard product pages + SEC EDGAR N-PORT-P | [Vanguard](https://github.com/daggerok/Vanguard) |
| VictoryShares | VCM VictoryShares catalog and product JSON + SEC EDGAR N-PORT-P holdings fallback + Yahoo Finance adjusted-market-price history | [VictoryShares](https://github.com/daggerok/VictoryShares) |
| WisdomTree | WisdomTree product table + SEC EDGAR N-PORT-P + Yahoo Finance | [WisdomTree](https://github.com/daggerok/WisdomTree) |
| Xtrackers | Official DWS catalog/US sitemap + PDP/XLSX + SEC N-PORT-P holdings fallback + Yahoo Finance daily prices/history/dividends | [Xtrackers](https://github.com/daggerok/Xtrackers) |

[back to contents](#toc)
