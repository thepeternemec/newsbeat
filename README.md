<h1 align="center">NewsBeat</h1>

<p align="center"><strong>What changed at a company, and has the stock moved yet?</strong></p>

<p align="center">
  <a href="https://github.com/thepeternemec/newsbeat/actions/workflows/ci.yml"><img alt="Core checks" src="https://github.com/thepeternemec/newsbeat/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
  <a href="https://github.com/thepeternemec/newsbeat/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22"><img alt="Good first issues" src="https://img.shields.io/github/issues/thepeternemec/newsbeat/good%20first%20issue?label=good%20first%20issues&amp;color=8250df&amp;labelColor=202B38" /></a>
  <a href="https://nodejs.org/en/download"><img alt="Node.js 22.9+" src="https://img.shields.io/badge/Node.js-22.9%2B-238553?logo=nodedotjs&amp;logoColor=white&amp;labelColor=202B38" /></a>
  <a href="packages/contracts/src"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" /></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-F7AE24?labelColor=202B38" /></a>
  <a href="CONTRIBUTING.md"><img alt="Contributions welcome" src="https://img.shields.io/badge/PRs-welcome-17B7CE?labelColor=202B38" /></a>
</p>

<p align="center">
  <a href="https://news-beat.vercel.app/"><strong>Open the terminal</strong></a> ·
  <a href="https://news-beat.vercel.app/playground"><strong>Try the playground</strong></a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="https://news-beat.vercel.app/developers">Feed API</a> ·
  <a href="docs/README.md">Developer guide</a> ·
  <a href="#help-improve-one-story">Contribute</a>
</p>

**NewsBeat is an open-source stock news terminal.** Follow a story from the publisher’s timestamp to the moment NewsBeat first saw it. When prices are available, see how far the stock moved from its pre-news price, including spikes that reversed.

[![NewsBeat terminal showing a fictional NVIDIA guidance update, the early watch, a company monitor and the news timeline](docs/terminal.png)](https://news-beat.vercel.app/)

_The terminal above uses fictional headlines and prices. [See the latest edition →](https://news-beat.vercel.app/)_

- **Prices** ranks the stocks in view by the size of their latest one-minute move. Select a ticker to filter the news. The story detail shows the last observed price, time, venue and minute range when available. [Stream individual trades locally](docs/DEVELOPMENT.md#local-trade-tape) with your own Alpaca connection.
- **Median pickup** shows how long it took NewsBeat to find stories published in the past hour of the displayed edition. The count beside it shows how many arrived in under two minutes. Select **News signals** to see pickup for developing stories alone. A one-minute collection interval covers one source at a time. [See the search schedule and timing limits](docs/ARCHITECTURE.md#collection).
- Select **Early watches** for fresh stories with TypeSafe AI evidence and an observed stock move below 0.35% from the pre-news price.
- **Last screen** explains why other stories missed the cut. For example, an empty watch list can mean the stock already moved or there was no price to compare.

## Why we built a terminal

It’s the opening bell. Four headlines repeat the same earnings numbers. The fifth says the company just cut its outlook. **That fifth headline is why we built NewsBeat.**

We started with a [feed of links to original reporting](docs/LEGACY.md). As the feed grew, we wanted to see the new detail, the ticker and the stock’s reaction on one screen.

What we love about the Bloomberg Terminal is how quickly a trader can pick up where they left off. A dozen headlines can arrive while you’re reading a filing, and you still know where to look. That idea inspired NewsBeat’s compact rows, consistent columns and keyboard shortcuts.

Our thanks to the team at Bloomberg for the inspiration, and to everyone [building NewsBeat in the open](CONTRIBUTING.md).

_NewsBeat is independent of Bloomberg, which does not sponsor or endorse the project. Bloomberg and Bloomberg Terminal are trademarks of Bloomberg Finance L.P. or its subsidiaries._

## Try it in your browser

[Open the playground](https://news-beat.vercel.app/playground) and change “Apple raises guidance after strong iPhone sales” to “Apple juice maker raises guidance after strong sales”. Does the stock ticker disappear? Try a company with a name that means two things.

Then compare **Quiet price** and **Spike and reversal**. Both finish up 0.10%. Only one qualifies for an early watch. The playground uses the real matcher and signal rules with fictional data. No setup, keys or account required.

## Quickstart

Install [Node.js 22.9 or later](https://nodejs.org/en/download) with npm. The first example runs offline after installation. You can try it without API keys, a database or a hosting account.

```sh
git clone https://github.com/thepeternemec/newsbeat.git
cd newsbeat
npm ci
npm run demo
```

The [example](examples/news-to-signal.mjs) sends a fictional guidance update through the company matcher and signal rules.

```text
NVDA · NVIDIA
NVIDIA raises revenue guidance after new orders
Pickup 60s
Finding: developing
Measured reaction: 0.10%
Largest observed move 0.10%
```

The story appeared at 14:20 UTC. NewsBeat first saw it at 14:21. The stock went from $100.00 before publication to $100.10 at 14:30.

Now run `npm run demo -- --scenario reversal`. The stock ends at the same price, but this time it touched $101 first. That earlier move disqualifies the early watch. [Try all five scenarios](examples/README.md#walk-through-a-news-signal-offline) or add `--json` to inspect the timestamps and simulated scores.

## Run your own terminal

You can open the interface immediately with `npm run dev`. The demo keeps its fictional data separate, so the local wire starts empty.

For **real news without API keys**, copy [`.env.example`](.env.example) to `.env.local` in the project root. Set `NEWSBEAT_COLLECTION_ENABLED=true` and leave provider credentials blank. With the dev server stopped, run these commands from the root.

```sh
npm run collect
npm run dev
```

Open [localhost:3000](http://localhost:3000). Each manual run checks five public feeds. Reports stay visible for up to 12 hours. Run `npm run collect` again to refresh.

The [hosted terminal](https://news-beat.vercel.app/) checks one rotating news source per minute. Its optional price screen checks up to 64 stocks with developing stories in a single request and skips empty minutes. [Configure your own schedule and providers](docs/DEVELOPMENT.md).

## How to read a signal

A new headline can be worth reading even when no signal qualifies. NewsBeat matches reports from Google News RSS, SEC filings and publishers against **1,528 stock symbols**. Coverage varies by source. Optional **TypeSafe AI** scoring checks company identity, relevance, novelty and materiality. Optional **Alpaca** observations supply the price comparison.

| Finding                     | What the evidence shows                                                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Early watch · `developing`  | A fresh, material story passed the novelty check. The scheduled screen measured a peak move below 0.35% across the observed window. |
| Market move · `market_move` | The stock moved at least 0.5% in either direction between comparable observations.                                                  |
| News watch · `news_watch`   | The report passed the evidence checks. The price evidence is missing or meets neither movement rule.                                |

Missing prices stay unknown. A measured move alone tells you neither what caused it nor what the stock will do next. [Read the timing and freshness rules](docs/ARCHITECTURE.md).

## Build with NewsBeat

The terminal and the API read the same saved edition. Public reads never trigger collection or paid inference.

- **Read a company feed** with [`/api/feed?symbol=NVDA`](https://news-beat.vercel.app/api/feed?symbol=NVDA) or the [validated JavaScript client](examples/README.md#read-a-saved-feed).
- **Run just the API** with `npm run start:api`. Check [local health](http://127.0.0.1:3013/api/health) and [search for a company](http://127.0.0.1:3013/api/search?q=NVIDIA).
- **Use the engine directly** in a TypeScript project. The [embedding guide](docs/USAGE.md) shows how to read a snapshot or supply your own news and price providers.

## Help improve one story

Contributors have already helped NewsBeat [tell Dow futures from Dow Inc](https://github.com/thepeternemec/newsbeat/pull/234), [recognize publisher suffixes](https://github.com/thepeternemec/newsbeat/pull/230) and [check when a stock started moving](https://github.com/thepeternemec/newsbeat/pull/233).

**Try a headline of your own.** Open the [playground](https://news-beat.vercel.app/playground), write a fictional headline, then enter the tickers you expect or choose **No stock**. You can do this even if every starter issue is taken.

- **Wrong company?** Copy the report into a [headline issue](https://github.com/thepeternemec/newsbeat/issues/new?template=headline_example.yml). Tell us which words made the difference.
- **Correct match?** [Add the test from your browser](CONTRIBUTING.md#add-a-test-from-your-browser). Each example runs in CI and appears in the playground once merged and deployed.
- **Ready to code?** Start with [issues without an assignee or linked PR](https://github.com/thepeternemec/newsbeat/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22%20no%3Aassignee%20-linked%3Apr). Check [open pull requests](https://github.com/thepeternemec/newsbeat/pulls) for work in progress. Follow the [contributing guide](CONTRIBUTING.md) and [code map](docs/README.md#code-map).

Questions and ideas are welcome in [GitHub Discussions](https://github.com/thepeternemec/newsbeat/discussions). For problems with live coverage, [report a feed issue](https://github.com/thepeternemec/newsbeat/issues/new?template=bug_report.yml).

[MIT license](LICENSE) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Project history](docs/LEGACY.md)
