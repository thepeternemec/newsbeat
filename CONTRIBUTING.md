# Contributing to NewsBeat

A single headline can help us catch a bad company match. You can contribute an example, test a fix or improve the docs. Please follow our [code of conduct](CODE_OF_CONDUCT.md).

## Try a headline without installing anything

Open the [playground](https://news-beat.vercel.app/playground) and try these fictional headlines.

| Headline                                             | Expected match |
| ---------------------------------------------------- | -------------- |
| Apple raises guidance after strong iPhone sales      | `AAPL`         |
| Apple juice maker raises guidance after strong sales | None           |

Change a few words and select **Match headline**. Enter the tickers you expected, or choose **No stock**. If the result surprises you, select **Copy report** and paste it into a [headline issue](https://github.com/thepeternemec/newsbeat/issues/new?template=headline_example.yml). If the result looks right, [add a test](#add-a-test-from-your-browser). Nothing is posted automatically.

For a [bug in the live feed](https://github.com/thepeternemec/newsbeat/issues/new?template=bug_report.yml), include the public link and the time you saw it with a time zone. Leave out credentials, private snapshots and full articles. [Report security issues privately](SECURITY.md).

## Pick a first change

Browse [all good first issues](https://github.com/thepeternemec/newsbeat/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) or [just those without an assignee or linked pull request](https://github.com/thepeternemec/newsbeat/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22%20no%3Aassignee%20-linked%3Apr). Check the [open pull requests](https://github.com/thepeternemec/newsbeat/pulls) for an existing fix and leave a comment if you want to coordinate with others.

| What you noticed                              | Where to start                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| A company name matched the wrong stock        | [Matching rules](apps/api/src/lib/company-matcher.ts) · [Company matching tests](apps/api/src/lib/matching.test.ts) |
| A second publisher made an old story look new | [Story grouping tests](apps/api/src/lib/stories.test.ts)                                                            |
| A stock moved before the story qualified      | [Early price checks](apps/api/src/lib/early-prices.test.ts) · [Market open replay](apps/api/src/lib/core.test.ts)   |
| A headline got the wrong topic                | [Terminal topic tests](apps/web/e2e/news-topic.spec.ts)                                                             |
| A setup step was unclear                      | [Development guide](docs/DEVELOPMENT.md)                                                                            |

## Add a test from your browser

1. Try a new fictional headline in the [playground](https://news-beat.vercel.app/playground). When the result matches your expectation, select **Copy test**. [See the format](examples/README.md#add-a-matching-example).
2. [Edit the examples on GitHub](https://github.com/thepeternemec/newsbeat/edit/main/examples/headlines.json). Add a comma after the last object, then paste your test on a new line before the closing `]`. If someone already added a similar case, explain what yours tests differently.
3. Propose the change from your fork. Open a pull request and explain which mistake your example guards against. GitHub Actions checks your example with the same matcher that runs in the playground.

## Run locally

[Fork NewsBeat](https://github.com/thepeternemec/newsbeat/fork), clone your fork and create a branch. Use Node.js 22.9 or later and npm. From the repository root, run the offline example.

```sh
npm ci
npm run demo
```

Run `npm run dev` to open the [local app](http://localhost:3000) or [local playground](http://localhost:3000/playground). For a focused check, run `npm run test:one -- matching` or replace `matching` with `headlines`, `rss` or `stories`. Run `npm run test:one` to list the available test suites.

For early watches, replay [a scenario](examples/README.md#walk-through-a-news-signal-offline) and run `npm run test:one -- early-prices` for trading hours or `npm run test:one -- core` for the opening sequence. The [development guide](docs/DEVELOPMENT.md) covers browser tests and optional data sources. [Git hooks](.githooks/README.md) are optional.

## Get your first pull request reviewed

1. Make one focused change. For a bug fix, include a small test that reproduces the problem. Use fictional data and keep live collection, stock requests and paid inference off.
2. Run `npm run check`. For terminal changes, run the [browser checks](docs/DEVELOPMENT.md#browser-checks) too. Check the [signal rules](docs/ARCHITECTURE.md) for engine changes and update the [usage guide](docs/USAGE.md) if a public interface changes.
3. Push your branch and [open a pull request](https://github.com/thepeternemec/newsbeat/compare) against `thepeternemec/newsbeat:main`. Link the issue, show what changed and say which checks you ran. If you're stuck, a draft with one specific question helps reviewers.
4. Mark the pull request ready for review when you're happy with it. Check the GitHub Actions results and push any follow-up changes to the same branch.
