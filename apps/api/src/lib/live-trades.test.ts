import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { STOCKS } from "@rarebird/contracts";
import { createApi, liveTradesEnabled } from "../index.js";
import { emptyMemory } from "./memory.js";

const endpoint = "/api/local/trades";
const headers = { host: "127.0.0.1:3013", "sec-fetch-site": "same-origin" };
const api = createApi({ read: async () => emptyMemory() });
const now = Date.parse("2026-12-30T16:10:00.000Z");
const tick = { T: "t", S: "AAPL", p: 100, t: "2026-12-30T16:09:59.123456789Z" };

class Socket extends EventTarget {
  sent: unknown[] = [];
  closed = false;
  constructor(readonly url: string) {
    super();
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  receive(...rows: unknown[]) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(rows) }));
  }
  close() {
    this.closed = true;
    this.dispatchEvent(new Event("close"));
  }
}

function setup(t: TestContext) {
  const saved = process.env;
  process.env = {
    NEWSBEAT_LIVE_SYMBOLS: "AAPL, BRK.B,AAPL",
    ALPACA_API_KEY: "offline",
    ALPACA_SECRET_KEY: "test-secret",
  };
  const sockets: Socket[] = [];
  t.mock.method(
    globalThis,
    "WebSocket",
    function (url: string) {
      const socket = new Socket(url);
      sockets.push(socket);
      return socket;
    },
    {},
  );
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now });
  t.after(() => {
    process.env = saved;
    for (const socket of sockets) if (!socket.closed) socket.close();
  });
  return sockets;
}

test("only explicit local same-origin reads can open a bounded catalog subscription", async (t) => {
  const sockets = setup(t);
  const larger = STOCKS.slice(0, 13).map((s) => s.ticker);
  for (const value of ["", "AAPL,", "aapl", "BRK-B", "AAPL,*", larger.join(",")]) {
    process.env.NEWSBEAT_LIVE_SYMBOLS = value;
    assert.equal(liveTradesEnabled(), false);
    assert.equal((await api.request(endpoint, { headers })).status, 404);
  }
  process.env.NEWSBEAT_LIVE_SYMBOLS = larger.slice(0, 12).join(",");
  for (const flag of ["VERCEL", "VERCEL_ENV"]) {
    process.env[flag] = "1";
    assert.equal(liveTradesEnabled(), false);
    assert.equal((await api.request(endpoint, { headers })).status, 404);
    delete process.env[flag];
  }
  assert.equal(liveTradesEnabled(), true);
  for (const blocked of [
    { ...headers, host: "localhost.example" },
    { ...headers, host: "0.0.0.0" },
    { ...headers, origin: "http://127.0.0.1:8080" },
    { ...headers, "sec-fetch-site": "cross-site" },
    { ...headers, "sec-fetch-site": "same-site" },
    { host: "localhost" },
  ])
    assert.equal((await api.request(endpoint, { headers: blocked })).status, 404);
  assert.equal((await api.request(endpoint, { headers, method: "HEAD" })).status, 404);
  for (const path of ["/api/feed", "/api/search?q=AAPL", "/api/health"])
    assert.equal((await api.request(path, { headers })).status, 200);
  delete process.env.ALPACA_SECRET_KEY;
  const empty = await api.request(endpoint, { headers });
  assert.equal(
    await empty.text(),
    'event: unavailable\ndata: {"error":"missing_stock_credentials"}\n\n',
  );
  assert.equal(sockets.length, 0);
});

test("tabs share authentication and only receive the latest validated trade per symbol per second", async (t) => {
  const sockets = setup(t);
  const abort = new AbortController();
  const response = await api.request(endpoint + "?symbol=TSLA", { headers, signal: abort.signal });
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  assert.match(response.headers.get("cache-control")!, /no-store/);
  const reader = response.body!.getReader();
  const socket = sockets[0]!;
  assert.equal(socket.url, "wss://stream.data.alpaca.markets/v2/iex");
  socket.dispatchEvent(new Event("open"));
  socket.receive({ T: "success", msg: "connected" });
  socket.receive(tick, { T: "subscription", trades: ["AAPL", "BRK.B"] });
  assert.deepEqual(socket.sent, [{ action: "auth", key: "offline", secret: "test-secret" }]);
  socket.receive({ T: "success", msg: "authenticated" });
  assert.deepEqual(socket.sent[1], { action: "subscribe", trades: ["AAPL", "BRK.B"] });
  socket.receive(tick);
  socket.receive({ T: "subscription", trades: ["BRK.B", "AAPL"] });
  const ready = 'data: {"feed":"iex","trades":[]}\n\n';
  assert.equal(new TextDecoder().decode((await reader.read()).value), ready);
  const another = await api.request(endpoint, {
    headers: { host: "[::1]", origin: "http://[::1]" },
  });
  const second = another.body!.getReader();
  assert.equal(new TextDecoder().decode((await second.read()).value), ready);
  assert.equal(sockets.length, 1);

  socket.receive({ ...tick, t: "2026-12-30T16:09:00Z" });
  t.mock.timers.tick(1000);
  socket.receive(tick, { ...tick, p: 101, t: "2026-12-30T16:09:59.123456790Z" }, tick);
  t.mock.timers.tick(999);
  socket.receive(
    { ...tick, S: "BRK.B", p: 480, t: "2026-12-30T16:10:00Z" },
    { ...tick, S: "TSLA" },
    { ...tick, S: "aapl" },
    { ...tick, t: "bad" },
    { ...tick, t: "2026-12-30T16:10:02Z" },
    ...[0, -1, "123", null].map((p) => ({ ...tick, p, t: "2026-12-30T16:10:00Z" })),
  );
  t.mock.timers.tick(1);
  const body = `data: ${JSON.stringify({
    feed: "iex",
    trades: [
      { symbol: "AAPL", price: 101, observed_at: "2026-12-30T16:09:59.123Z" },
      { symbol: "BRK.B", price: 480, observed_at: "2026-12-30T16:10:00.000Z" },
    ],
  })}\n\n`;
  for (const tab of [reader, second])
    assert.equal(new TextDecoder().decode((await tab.read()).value), body);
  abort.abort();
  assert.equal((await reader.read()).done, true);
  assert.equal(socket.closed, false);
  socket.receive(tick);
  t.mock.timers.tick(1000);
  socket.close();
  assert.equal((await second.read()).done, true);
});

test("cancellation, provider failure and handshake deadlines close once without retries", async (t) => {
  const sockets = setup(t);
  process.env.NEWSBEAT_STOCK_FEED = "sip";
  for (const reason of ["cancel", "auth error", "timeout", "socket error", "wrong subscription"]) {
    const response = await api.request(endpoint, { headers });
    const socket = sockets.at(-1)!;
    assert.equal(socket.url, "wss://stream.data.alpaca.markets/v2/sip");
    socket.dispatchEvent(new Event("open"));
    if (reason === "cancel") await response.body!.cancel();
    else {
      if (reason === "auth error") socket.receive({ T: "error", msg: "test-secret" });
      if (reason === "timeout") t.mock.timers.tick(10_000);
      if (reason === "socket error") socket.dispatchEvent(new Event("error"));
      if (reason === "wrong subscription")
        socket.receive(
          { T: "success", msg: "authenticated" },
          { T: "subscription", trades: ["*"] },
        );
      assert.equal(await response.text(), "");
    }
    assert.equal(socket.closed, true);
    t.mock.timers.tick(60_000);
  }
  assert.equal(sockets.length, 5);
});
