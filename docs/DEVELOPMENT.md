# Development and operation

Use Node.js 22.9 or later and npm from the repository root. If you use nvm, run `nvm install` to select the version in `.nvmrc`.

```sh
npm ci
npm run demo
npm run dev
```

The [local terminal](http://localhost:3000) starts with an empty feed. The demo prints a synthetic example in your shell and keeps it out of the terminal’s saved data. You can run both without credentials. `.env.example` lists supported variables. Keep actual credentials in the root `.env.local` or the deployment's secret settings.

Run `npm run check` for formatting, production builds and behavior checks. `npm run format` applies the repository's formatter. `npm run build:core` builds only the contracts and engine when working without the frontend. `npm run start:api` serves the standalone API on port 3013 after building the core.

The [usage guide](USAGE.md) documents the reusable engine entry point. The [examples](../examples/README.md) include an offline walkthrough and a read-only feed client.

## One local collection

Copy `.env.example` to `.env.local`. Set `NEWSBEAT_COLLECTION_ENABLED=true`. For public news only, keep scoring off and leave stock credentials unset, including any shell variables named `APCA_API_KEY_ID` and `APCA_API_SECRET_KEY`. With stock credentials configured, a manual collection also requests quotes. The early signals switch controls scheduled runs.

```sh
npm run collect
```

The command loads the root `.env.local` and writes local snapshots to `.newsbeat-data/`. The web app loads the same root configuration locally and preserves explicit shell settings. Hosted deployments use their deployment environment. Restart the development server if its environment changes. Existing local snapshots remain readable while collection is paused. Set an absolute `NEWSBEAT_DATA_DIR` to use another local directory. Do not commit snapshots.

Stock quotes require `ALPACA_API_KEY` and `ALPACA_SECRET_KEY`. The existing `APCA_API_KEY_ID` and `APCA_API_SECRET_KEY` names also work. Quote availability and feed entitlement depend on that account. No trade orders are sent.

Enable TypeSafe only when intended. Set `TYPESAFE_API_KEY`, `NEWSBEAT_SCORING_ENABLED=true` and the selected `TYPESAFE_MODEL`. The default model is the preserved `jev-1.14.0`. The core validates the provider's original output. Model availability depends on the operator's account. Daily limits default to 144 questions and 12 calls, including failures and unresolved reservations.

## Local trade tape

For a personal watchlist, use an existing [Alpaca stock data stream](https://docs.alpaca.markets/us/docs/real-time-stock-pricing-data). Keep your key and secret in the root `.env.local` as `ALPACA_API_KEY` and `ALPACA_SECRET_KEY`. Add up to 12 uppercase symbols from the stock catalog.

```dotenv
NEWSBEAT_LIVE_SYMBOLS=AAPL,MSFT,NVDA
NEWSBEAT_STOCK_FEED=iex
```

Choose the feed your account can access. IEX covers trades on that exchange. Use `sip` only with the corresponding data access. Keep the news and scoring switches off if you only want the trade tape.

Run `npm run dev -- --hostname 127.0.0.1` and open [the local terminal](http://127.0.0.1:3000). Select **Start trades**. The first prices appear when trades arrive. The UI shows the last trade received for each symbol each second, with UTC timestamps. A trade disappears after 60 seconds. Select a symbol to open research or **Stop trades** to return to the news prices. If a connection fails, check your credentials and feed access before retrying.

Local tabs share one connection per server process. Hiding or pausing a tab releases its subscription. The last disconnect closes the connection. The local stream writes nothing to storage and never requests AI review. Vercel deployments use the existing scheduled prices only.

## Vercel

Set the Vercel root directory to `apps/web`. Use `cd ../.. && npm ci` for the install command. The checked-in [Vercel configuration](../apps/web/vercel.json) builds from the workspace root with `cd ../.. && npm run build`.

Connect an existing private Vercel Blob store to the deployment. The SDK uses `BLOB_STORE_ID` and the deployment’s OIDC identity. Legacy `BLOB_READ_WRITE_TOKEN` credentials still work. A store ID alone leaves local collection on disk. There is no Neon or Supabase runtime dependency. A deployment without storage shows an unavailable feed rather than starting an alternative service.

### Scheduled collection

`apps/web/vercel.json` schedules one job per UTC minute in production. `GET /api/cron/signals` handles the news check and optional price screen in one publication. The news-only operator route `GET /api/cron/refresh` shares that reservation. Configure `CRON_SECRET`, `NEWSBEAT_COLLECTION_ENABLED=true` and private Blob storage. Keep the token out of URLs and browser code. Vercel supplies `Authorization: Bearer <CRON_SECRET>`. Preview deployments cannot collect. To pause, disable the collection flag and redeploy. Remove the cron entry as well to stop invocations.

Each scheduled news run reads a single public source. That allows 1,440 scheduled invocations and at most 1,440 public source requests daily. Storage operations and public feed reads also count toward hosting usage. Duplicate invocations share one minute reservation. If a source fails, the previous edition ages normally. The next minute starts with its own source. Offline, hidden and paused tabs skip scheduled reads and catch up once when resumed.

Optional early watches use `GET /api/cron/signals` with the same cron authorization. Set `NEWSBEAT_EARLY_SIGNALS_ENABLED=true` with collection and Alpaca credentials to check one batch of up to 64 stocks with eligible developing news each minute during weekday US trading hours. The cap is 390 Alpaca requests per full session, with none during empty minutes. The 2027–2029 [NYSE calendar](https://www.nyse.com/trade/hours-calendars) in `apps/api/src/lib/early-prices.ts` skips scheduled holidays and limits early closes to 210 minutes. Extend those dates before 2030, when the price check falls back to regular weekday hours. News collection continues on holidays. The number of readers does not change it. Enable the separate scoring switch and TypeSafe key for at most six calls and 72 questions per UTC day. The example environment sets these limits for operator runs too. Zero caps disable paid work. Turn off the early signals switch and redeploy to stop scheduled provider calls while keeping news. The public feed exposes the latest attempt under `coverage.price_check` and prices under `quotes`. The unfiltered response includes the screening breakdown under `coverage.price_check.screen`.

## Browser checks

Run the following from the root with collection and provider credentials off.

```sh
npm exec -w rarebird-web -- playwright install chromium
npm run build
npm run start -w rarebird-web -- --hostname 127.0.0.1 --port 3012
```

In a second terminal, run the browser tests.

```sh
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3012 npm run test:ui
```

Fixtures block external requests and test desktop, 390-pixel phones and 320-pixel phones.

`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` can reuse an existing browser. `PLAYWRIGHT_OUTPUT_DIR` changes the temporary diagnostics destination.
