import { STOCKS } from "@rarebird/contracts";
import { useEffect, useState } from "react";
import { dollars } from "./stock-observation";
import { Strip } from "./terminal-signals";

type Trade = { venue: string; symbol: string; price: number; observed_at: string };
const symbols = new Set(STOCKS.map((s) => s.ticker));

// Local trades stay separate from the published evidence and never affect a signal.
export default function LiveTrades({ paused }: { paused: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("Connecting…");
  const [trades, setTrades] = useState<Trade[]>([]);

  useEffect(() => {
    let source: EventSource | undefined;
    let expiry: number | undefined;
    const latest = new Map<string, Trade>();
    let venue = "";
    function disconnect(message: string) {
      source?.close();
      source = undefined;
      window.clearTimeout(expiry);
      latest.clear();
      setTrades([]);
      setStatus(message);
    }
    function publish() {
      window.clearTimeout(expiry);
      const now = Date.now();
      let next = Infinity;
      for (const [key, trade] of latest) {
        const remaining = Date.parse(trade.observed_at) + 60_000 - now;
        if (remaining <= 0) latest.delete(key);
        else next = Math.min(next, remaining);
      }
      setTrades([...latest.values()]);
      setStatus(venue + " · Waiting for trades");
      if (Number.isFinite(next)) expiry = window.setTimeout(publish, next + 1);
    }
    function connect() {
      if (paused || document.hidden) return disconnect("Paused");
      if (source) return;
      setStatus("Connecting…");
      const stream = new EventSource("/api/local/trades");
      source = stream;
      stream.onmessage = (event) => {
        if (source !== stream) return;
        try {
          const message = JSON.parse(event.data);
          if (
            !["iex", "sip"].includes(message.feed) ||
            !Array.isArray(message.trades) ||
            message.trades.length > 12
          )
            throw Error();
          venue = message.feed.toUpperCase();
          for (const row of message.trades) {
            const at = Date.parse(row.observed_at);
            if (
              !symbols.has(row.symbol) ||
              !Number.isFinite(row.price) ||
              row.price <= 0 ||
              typeof row.observed_at !== "string" ||
              !Number.isFinite(at) ||
              at > Date.now() ||
              new Date(at).toISOString() !== row.observed_at
            )
              continue;
            const prev = latest.get(row.symbol);
            if (!prev || at >= Date.parse(prev.observed_at))
              latest.set(row.symbol, { ...row, venue });
          }
          publish();
        } catch {
          disconnect("Stream unavailable");
        }
      };
      stream.addEventListener("unavailable", () => {
        if (source === stream) disconnect("Set local Alpaca keys");
      });
      stream.onerror = () => {
        if (source === stream) disconnect("Stream unavailable");
      };
    }
    connect();
    document.addEventListener("visibilitychange", connect);
    return () => {
      document.removeEventListener("visibilitychange", connect);
      source?.close();
      source = undefined;
      window.clearTimeout(expiry);
    };
  }, [paused, attempt]);

  if (!trades.length)
    return (
      <div className="trade-status" role="status">
        {status}
        {status === "Stream unavailable" && (
          <button type="button" onClick={() => setAttempt((a) => a + 1)}>
            Retry
          </button>
        )}
      </div>
    );
  return (
    <Strip label="Local stock trades">
      {trades.map((t) => (
        <a
          key={t.symbol}
          className="tape-quote"
          href={"/app?stock=" + encodeURIComponent(t.symbol)}
          title={"Research " + t.symbol + " · Alpaca " + t.venue + " trade"}
        >
          <b>{t.symbol}</b>
          <span key={t.observed_at} className="last-sale">
            {dollars(t.price)}
          </span>
          <small>{t.venue} trade</small>
          <time dateTime={t.observed_at}>{t.observed_at.slice(11, 19)}</time>
        </a>
      ))}
    </Strip>
  );
}
