# Runnable examples

Run `npm ci` from the repository root first. The demo and local servers build the engine on startup.

## Walk through a news signal offline

```sh
npm run demo
npm run --silent demo -- --json
```

[news-to-signal.mjs](news-to-signal.mjs) constructs a fictional NVIDIA headline, resolves its company, supplies explicit fixture judgments and compares two fictional stock observations. The real signal selector returns a developing finding with the original fixture evidence attached.

The dataset is marked `synthetic_offline_example`. The example never reaches the app's feed, contacts a provider or writes a snapshot. The simulated model is identified as `synthetic-fixture`. This example demonstrates the data flow and acceptance rules.

Pick a row in the [playground](https://news-beat.vercel.app/playground) to get its local command. For example, compare two stories with the same closing price.

```sh
npm run demo -- --scenario quiet
npm run demo -- --scenario reversal
```

| Scenario   | Finding     | What to check                                      |
| ---------- | ----------- | -------------------------------------------------- |
| `quiet`    | Early watch | The largest move was 0.10%.                        |
| `reversal` | News watch  | The stock rose 1% before settling at +0.10%.       |
| `move`     | Market move | The stock closed 1.20% below its starting price.   |
| `missing`  | News watch  | With no baseline the reaction is unknown.          |
| `repeat`   | News watch  | The novelty score was 0.40, below the 0.65 cutoff. |

Run `npm run --silent demo -- --scenario missing --json` to see the missing reaction as `null`. To test a rejected company match, lower the fixture’s identity score below 0.90 and run the demo again.

## Add a matching example

The [playground](https://news-beat.vercel.app/playground) and the [matching checks](headlines.test.mjs) both read [headlines.json](headlines.json). Try a fictional headline in the playground and enter the tickers you expect. **Copy test** gives you a JSON object when the result matches. Add it to the array, separating entries with commas. If the result is wrong, [report the mismatch](https://github.com/thepeternemec/newsbeat/issues/new?template=headline_example.yml) with the tickers you expected.

```json
{ "headline": "Microsoft and NVIDIA expand cloud partnership", "expected": ["MSFT", "NVDA"] }
```

Use a new fictional headline of 12–500 characters. List each expected ticker once, in any order. Use `[]` for a headline that refers to no listed company. Run just the headline checks with one command.

```sh
npm run test:one -- headlines
```

## Read a saved feed

Start the local API in a separate terminal.

```sh
npm run start:api
```

Read one company from that server.

```sh
node examples/read-feed.mjs --base-url http://localhost:3013 --symbol NVDA
node examples/read-feed.mjs --base-url http://localhost:3013 --symbol AAPL --json
```

[read-feed.mjs](read-feed.mjs) makes one read, validates the response schema and preserves source evidence. When a snapshot contains reports but no accepted signals, it shows up to five headlines with their source links. It reports empty and unavailable snapshots, failed HTTP requests and unexpected HTML responses explicitly. Reading a feed never triggers collection or inference.

To use the web app's API instead, start `npm run dev` and use the default `http://localhost:3000` base URL. For a populated feed, follow [real collection setup](../docs/DEVELOPMENT.md).

## Embed or extend the engine

See [the usage guide](../docs/USAGE.md) for the public core exports and provider contract. The example tests run with `npm test` and do not call live providers.
