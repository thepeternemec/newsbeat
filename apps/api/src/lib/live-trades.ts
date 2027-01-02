import { STOCKS } from "@rarebird/contracts";
import { credentials } from "./minute-bars.js";

const known = new Set(STOCKS.map((stock) => stock.ticker));
const encoder = new TextEncoder();
type Trade = { symbol: string; price: number; observed_at: string };

function configuredSymbols() {
  const { VERCEL, VERCEL_ENV, NEWSBEAT_LIVE_SYMBOLS } = process.env;
  if (VERCEL || VERCEL_ENV || !NEWSBEAT_LIVE_SYMBOLS) return null;
  const symbols = new Set(NEWSBEAT_LIVE_SYMBOLS.split(",").map((s) => s.trim()));
  return symbols.size <= 12 && [...symbols].every((s) => known.has(s)) ? symbols : null;
}

export function liveTradesEnabled(): boolean {
  return configuredSymbols() !== null;
}

function localBrowser({ method, headers, url, signal }: Request) {
  const host = headers.get("host");
  const origin = headers.get("origin");
  const site = headers.get("sec-fetch-site");
  // Next can normalize the request URL to localhost even for a different Host.
  if (!host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)) return false;
  if (origin !== null && origin !== `${new URL(url).protocol}//${host}`) return false;
  return method === "GET" && !signal.aborted && (site === "same-origin" || (!site && !!origin));
}

function tradeTime(value: unknown, now: number) {
  if (typeof value !== "string") return null;
  const time = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(value);
  if (!time) return null;
  // Order at provider precision even when two prints fall in one millisecond.
  const stamp = `${time[1]}.${(time[2] ?? "").padEnd(9, "0")}`;
  const observed_at = stamp.slice(0, 23) + "Z";
  const at = Date.parse(observed_at);
  return at <= now && now - at < 60_000 && new Date(at).toISOString() === observed_at
    ? { stamp, observed_at }
    : null;
}

// Shared by all tabs in this server process. Only this endpoint can start the socket.
let subscribe: ReturnType<typeof connect> | undefined;

export function liveTrades(request: Request) {
  const symbols = configuredSymbols();
  if (!symbols || !localBrowser(request)) return null;
  const keys = credentials();
  if (!keys) return 'event: unavailable\ndata: {"error":"missing_stock_credentials"}\n\n';
  subscribe ??= connect(symbols, keys);
  return subscribe(request.signal);
}

function connect(symbols: Set<string>, keys: NonNullable<ReturnType<typeof credentials>>) {
  const feed = process.env.NEWSBEAT_STOCK_FEED === "sip" ? "sip" : "iex";
  const socket = new WebSocket(`wss://stream.data.alpaca.markets/v2/${feed}`);
  const tabs = new Map<ReadableStreamDefaultController<Uint8Array>, () => void>();
  const latest = new Map<string, string>();
  const pending = new Map<string, Trade>();
  const frame = (trades: Trade[]) =>
    encoder.encode(`data: ${JSON.stringify({ feed, trades })}\n\n`);
  let state: "opening" | "auth" | "subscribing" | "ready" | "closed" = "opening";
  const deadline = setTimeout(close, 10_000);
  let timer: ReturnType<typeof setInterval> | undefined;

  function close() {
    if (state === "closed") return;
    state = "closed";
    subscribe = undefined;
    clearTimeout(deadline);
    clearInterval(timer);
    socket.close();
    for (const end of tabs.values()) end();
  }

  function flush() {
    const bytes = frame([...pending.values()]);
    pending.clear();
    for (const tab of tabs.keys()) {
      if ((tab.desiredSize ?? 0) > 0) tab.enqueue(bytes);
    }
  }

  socket.addEventListener("close", close);
  socket.addEventListener("error", close);
  socket.addEventListener("open", () => {
    if (state !== "opening") return;
    state = "auth";
    try {
      const key = keys["APCA-API-KEY-ID"];
      const secret = keys["APCA-API-SECRET-KEY"];
      socket.send(JSON.stringify({ action: "auth", key, secret }));
    } catch {
      close();
    }
  });
  socket.addEventListener("message", ({ data }) => {
    if (state === "closed") return;
    try {
      const rows = JSON.parse(data);
      if (!Array.isArray(rows)) return close();
      const now = Date.now();
      for (const row of rows) {
        if (row?.T === "error") return close();
        if (state === "auth" && row?.T === "success" && row.msg === "authenticated") {
          state = "subscribing";
          socket.send(JSON.stringify({ action: "subscribe", trades: [...symbols] }));
        } else if (state === "subscribing" && row?.T === "subscription") {
          if (
            !Array.isArray(row.trades) ||
            row.trades.length !== symbols.size ||
            ![...symbols].every((s) => row.trades.includes(s))
          )
            return close();
          state = "ready";
          clearTimeout(deadline);
          flush();
          timer = setInterval(() => {
            if (pending.size) flush();
          }, 1000);
        } else if (state === "ready" && row?.T === "t") {
          const { S: symbol, p: price, t } = row;
          if (!symbols.has(symbol) || !Number.isFinite(price) || price <= 0) continue;
          const time = tradeTime(t, now);
          if (!time || time.stamp <= (latest.get(symbol) ?? "")) continue;
          latest.set(symbol, time.stamp);
          pending.set(symbol, { symbol, price, observed_at: time.observed_at });
        }
      }
    } catch {
      close();
    }
  });

  return (signal: AbortSignal) => {
    let leave: () => void;
    return new ReadableStream<Uint8Array>({
      start(tab) {
        function end() {
          leave();
          tab.close();
        }
        leave = () => {
          signal.removeEventListener("abort", end);
          tabs.delete(tab);
          if (!tabs.size) close();
        };
        tabs.set(tab, end);
        signal.addEventListener("abort", end);
        if (state === "ready") tab.enqueue(frame([]));
      },
      cancel() {
        leave();
      },
    });
  };
}
