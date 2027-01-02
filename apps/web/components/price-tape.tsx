import { lazy, Suspense, useState } from "react";
import type { Quote } from "@rarebird/contracts";
import { currentQuote, MinuteMove, minuteChange, price } from "./stock-observation";
import { Strip } from "./terminal-signals";
import { companies } from "@/lib/report-companies";

const LiveTrades = lazy(() => import("./live-trades"));

type Props = {
  quotes: Map<string, Quote>;
  ticker: string;
  select: (ticker: string) => void;
  now: number;
  local: boolean;
  paused: boolean;
};

function ranked(quotes: Map<string, Quote>, now: number) {
  return [...quotes.values()].sort(
    (a, b) =>
      Number(currentQuote(b, now)) - Number(currentQuote(a, now)) ||
      (currentQuote(a, now)
        ? Math.abs(minuteChange(b) ?? 0) - Math.abs(minuteChange(a) ?? 0)
        : b.observed_at.localeCompare(a.observed_at)) ||
      a.symbol.localeCompare(b.symbol),
  );
}

export function CompanyPrices({ quotes, now, ticker, select }: Omit<Props, "local" | "paused">) {
  if (!quotes.size)
    return (
      <div className="prices-empty">
        <strong>No stock prices in this view</strong>
        <p>NewsBeat checks stocks with developing stories during US trading hours.</p>
        <a href="/about#prices">How price checks work ↗</a>
      </div>
    );
  return (
    <>
      <div className="price-row terminal-labels">
        <span>Ticker</span>
        <span>Last USD</span>
        <span title="Largest absolute one-minute changes first">1m % ▼</span>
        <span>Feed</span>
        <span>UTC</span>
      </div>
      {ranked(quotes, now).map((q) => {
        const fresh = currentQuote(q, now);
        return (
          <button
            className="price-row"
            key={q.beat_id}
            type="button"
            aria-pressed={q.symbol === ticker}
            data-current={fresh}
            title={
              companies.get(q.beat_id)?.label +
              " · " +
              q.kind.replaceAll("_", " ") +
              " · " +
              q.observed_at
            }
            onClick={() => select(ticker === q.symbol ? "" : q.symbol)}
          >
            <b>{q.symbol}</b>
            <span>{price(q)}</span>
            {!fresh ? (
              <small>Last</small>
            ) : minuteChange(q) === null ? (
              <span>—</span>
            ) : (
              <MinuteMove quote={q} compact />
            )}
            <small>{q.feed.toUpperCase()}</small>
            <time dateTime={q.observed_at}>{q.observed_at.slice(11, 16)}</time>
          </button>
        );
      })}
    </>
  );
}

export default function PriceTape({ quotes, ticker, select, now, local, paused }: Props) {
  const [stream, setStream] = useState(false);
  const items = ranked(quotes, now);
  if (!items.length && !local) return null;
  return (
    <section className="signal-board board-line price-tape" aria-label="Stock prices">
      <div className="board-label">
        {stream ? "Trades" : "Prices"}
        <span>USD · UTC</span>
      </div>
      {stream ? (
        <Suspense fallback={<span className="trade-status">Connecting…</span>}>
          <LiveTrades paused={paused} />
        </Suspense>
      ) : !items.length ? (
        <span className="trade-status">No prices in view</span>
      ) : (
        <Strip label="Stock prices">
          {items.map((q) => {
            const fresh = currentQuote(q, now);
            const kind =
              q.kind === "minute_close" ? "1m close" : q.kind === "daily_close" ? "Close" : "Trade";
            const venue = q.feed.toUpperCase();
            const title = [
              companies.get(q.beat_id)?.label,
              "Alpaca " + venue + " " + kind,
              q.observed_at,
              ticker === q.symbol ? "Clear ticker filter" : "Filter headlines",
            ].join(" · ");
            return (
              <button
                type="button"
                className="tape-quote"
                data-current={fresh}
                key={q.beat_id}
                aria-pressed={ticker === q.symbol}
                onClick={() => select(ticker === q.symbol ? "" : q.symbol)}
                aria-description={title}
                title={title}
              >
                <b>{q.symbol}</b>
                <span>{price(q)}</span>
                {fresh && minuteChange(q) !== null ? (
                  <MinuteMove quote={q} />
                ) : (
                  <small>{fresh ? kind : "Last " + kind}</small>
                )}
                <time dateTime={q.observed_at}>
                  {venue} {q.observed_at.slice(11, q.kind === "trade" ? 19 : 16)}
                </time>
              </button>
            );
          })}
        </Strip>
      )}
      {local && (
        <button
          className="trade-toggle"
          type="button"
          aria-pressed={stream}
          onClick={() => setStream(!stream)}
        >
          {stream ? "Stop trades" : "Start trades"}
        </button>
      )}
    </section>
  );
}
