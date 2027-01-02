import assert from "node:assert/strict";
import { test } from "node:test";
import { STOCKS, type Report, DEVELOPING_NEWS_MS } from "@rarebird/contracts";
import { deduplicate, makeReport, mappingId } from "./matching.js";
import { buildFeed } from "./signals.js";
import { EDGAR_SOURCE } from "./providers/edgar.js";
import { emptyMemory, iso, pruneMemory } from "./memory.js";

const now = Date.parse("2026-12-30T16:40:00Z");
let seq = 0;
function story(title: string, source = "Wire", minutes = 10, ticker = "F"): Report {
  const id = "s" + ++seq;
  return {
    id,
    title,
    url: "https://example.test/" + id,
    source,
    published_at: iso(now - minutes * 60_000),
    first_seen_at: iso(now - Math.min(5, minutes) * 60_000),
    candidates: [STOCKS.find((s) => s.ticker === ticker)!.beat_id],
    scores: {},
  };
}
const feed = (reports: Report[]) =>
  buildFeed({ ...emptyMemory(), reports, generated_at: iso(now) }, now);
test("rewritten reports keep the first story, alternate publishers and stable timestamps across refreshes", () => {
  const a = story("Ford recalls 25,000 trucks over faulty brakes", "Motor Wire", 30);
  const b = story("Faulty brakes prompt Ford to recall 25000 trucks", "Morning Post", 20);
  const c = story(
    "UPDATE 1 - Ford recalls 25,000 trucks over faulty brakes By Reuters",
    "City News",
    10,
  );
  const grouped = deduplicate([a], [b, c]);
  assert.equal(grouped.length, 1);
  const first = grouped[0]!;
  assert.equal(first.id, a.id);
  assert.equal(first.first_seen_at, a.first_seen_at);
  assert.equal(first.published_at, a.published_at);
  assert.deepEqual(first.also_reported_by?.map((x) => x.url).sort(), [b.url, c.url].sort());
  assert.deepEqual(deduplicate(grouped, [b, c]), grouped);
  const later = 7 * 3600_000 + now;
  assert.deepEqual(
    deduplicate(grouped, [{ ...b, first_seen_at: iso(later), published_at: iso(later) }]),
    grouped,
  );
  assert.deepEqual(feed(grouped).reports[0]?.also_reported_by, first.also_reported_by);
  assert.equal(
    pruneMemory({ ...emptyMemory(), reports: grouped }, now + 12 * 3600_000).reports.length,
    0,
  );
});
test("publisher comparison counts are not deal quantities in controlling stake rewrites", () => {
  const first = story(
    "Ford moves to acquire controlling interest in parent company of Harbor Motors",
    "Daily",
    119,
  );
  const title = "Ford agrees to acquire controlling stake in Harbor Motors owner";
  const recap = story(title + ": 6 outlets compared", "Wire", 10);
  const combined = deduplicate([first], [recap]);
  assert.equal(combined.length, 1);
  assert.equal(combined[0]?.also_reported_by?.[0]?.title, recap.title);
  assert.deepEqual(deduplicate(combined, [recap]), combined);
  for (const other of [
    title.replace("Harbor", "Island"),
    title.replace("controlling", "minority"),
    title.replace("agrees to acquire", "considers acquiring"),
    title + " for $75m: 6 outlets compared",
    title + " with 6 outlets",
  ])
    assert.equal(deduplicate([first], [story(other, "Wire")]).length, 2, other);
});

test("government award rewrites retain the first source, amount and publication clock", () => {
  const rows = [
    "What is the Pentagon's no-bid Ford deal? Up to $1.75 billion",
    "Pentagon Ford deal: $1.75 Billion No-Bid Award Precedes CEO Visit",
    "Pentagon’s No-Bid Ford Deal Could Reach $1.75 Billion",
    "Pentagon Awards Ford Contract Worth Up to 1.75 Billion Dollars",
    "Pentagon No-Bid Ford Contract: What It Is Worth and Why It Faces Questions",
  ].map((text, i) => story(text, "Desk " + i, 50 - i * 10));
  const grouped = deduplicate([], rows.slice().reverse());
  assert.equal(grouped.length, 1);
  const [lead, ...copies] = rows;
  assert.equal(grouped[0]!.id, lead!.id);
  assert.equal(grouped[0]!.published_at, lead!.published_at);
  assert.equal(grouped[0]!.first_seen_at, lead!.first_seen_at);
  assert.deepEqual(
    grouped[0]!.also_reported_by?.map((x) => x.url),
    copies.map((x) => x.url),
  );
  assert.deepEqual(deduplicate(grouped, rows), grouped);
});

test("an omitted contract value cannot bridge different amounts, even on the next refresh", () => {
  const bare = story("NASA no-bid Ford deal faces questions", "Daily", 40);
  const award = story("Ford wins no-bid NASA contract for $150m", "Wire", 30);
  const other = story("Ford wins no-bid NASA contract for $175m", "Morning", 20);
  const first = deduplicate([], [bare, award]);
  assert.equal(first.length, 1);
  assert.equal(deduplicate(first, [other]).length, 2);
  assert.equal(deduplicate([], [bare, award, other]).length, 2);
  const generic = story("NASA awards Ford a $150m contract", "Post", 50);
  const later = { ...bare, published_at: iso(now - 10 * 60_000) };
  assert.equal(deduplicate([generic], [later]).length, 2);
  const corroborated = deduplicate([generic], [award]);
  assert.equal(corroborated.length, 1);
  assert.equal(deduplicate(corroborated, [later]).length, 1);
  assert.equal(deduplicate([generic], [award, later]).length, 1);
});

test("similar contracts with new facts or a different outcome stay separate", () => {
  const lead = story("Ford wins Pentagon no-bid contract for $2bn", "Wire", 40);
  for (const title of [
    "Ford wins Pentagon no-bid contract for €2bn",
    "Ford wins Pentagon no-bid contract for $2.3bn",
    "Ford wins Pentagon no-bid contract for $2bn, $25m paid so far",
    "Ford wins NASA no-bid contract for $2bn",
    "Pentagon cancels Ford no-bid contract for $2bn",
    "Ford no-bid Pentagon contract for $2bn: Why it was canceled",
    "Ford no-bid Pentagon contract for $2bn: Why it was rejected",
    "Ford no-bid Pentagon contract for $2bn: Why it was proposed",
    "Ford no-bid Pentagon contract for $2bn: What delayed the award",
    "Ford no-bid Pentagon contract for $2bn: How it was extended",
    "Pentagon may award Ford no-bid contract for $2bn",
    "Pentagon denies Ford no-bid contract for $2bn",
    "Pentagon extends Ford no-bid contract for $2bn",
    "Ford wins second Pentagon no-bid contract for $2bn",
  ])
    assert.equal(deduplicate([lead], [story(title, "Daily", 30)]).length, 2, title);
  const copy = story("Ford awarded $2 billion no-bid Pentagon deal", "Daily", 5);
  assert.equal(deduplicate([lead], [copy]).length, 1);
  assert.equal(deduplicate([lead], [{ ...copy, source: lead.source }]).length, 2);
  assert.equal(deduplicate([lead], [{ ...copy, published_at: iso(now - 4 * 3600_000) }]).length, 2);
  const forms = ["truck", "battery"].map((kind, i) =>
    story(`Ford wins Pentagon no-bid ${kind} contract for $2bn`, "Daily " + i),
  );
  assert.equal(deduplicate([], forms).length, 2);
});

test("near-simultaneous growth roundups need the same companies, topic and compatible year", () => {
  const issuers = STOCKS.filter((s) => ["HD", "ELF", "CAVA"].includes(s.ticker)).map(
    (s) => s.beat_id,
  );
  const headline = (label: string, source: string, minutes = 4) => ({
    ...story("Home Depot, Cava and e.l.f. " + label, source, minutes),
    candidates: issuers,
  });
  const base = headline("Beauty Expand Growth Plans", "Daily");
  const copy = headline("Beauty Expand Growth Plans for 2027", "Wire", 3);
  const recap = headline("Expand Despite Market Headwinds", "Evening", 2);
  const rows = deduplicate([], [base, copy, recap]);
  assert.equal(rows.length, 1);
  assert.equal(
    deduplicate(rows, [headline("Beauty Expand Growth Plans for 2028", "New")]).length,
    2,
  );
  assert.equal(
    deduplicate([base], [headline("Expand Despite Market Headwinds", "New", 30)]).length,
    2,
  );
  assert.equal(deduplicate([base], [headline("Expand Recall of Faulty Goods", "New")]).length, 2);
  assert.equal(deduplicate([base], [headline("May Expand Growth Plans", "New")]).length, 2);
  assert.equal(
    deduplicate([base], [headline("Beauty to expand growth plans after recall", "New")]).length,
    2,
  );
  assert.equal(deduplicate([base], [{ ...copy, candidates: issuers.slice(1) }]).length, 2);
});

test("monthly loss recaps need matching incident details, not just a shared ticker", () => {
  const lead = story(
    "March crypto hacker losses fall to $130 million, Ford Spring Festival attack largest single case",
    "Daily",
    10,
  );
  const copy = story(
    "Ford's Spring Festival hack topped March crypto losses, researchers say",
    "Wire",
    8,
  );
  assert.equal(deduplicate([lead], [copy]).length, 1);
  for (const title of [
    copy.title.replace("March", "May"),
    copy.title.replace("Spring Festival", "New Year"),
    copy.title.replace("Spring Festival", "Summer Festival"),
    copy.title.replace("topped", "did not top"),
  ]) {
    assert.equal(deduplicate([lead], [{ ...copy, title }]).length, 2, title);
  }
});

test("recall counts keep their scale when publishers abbreviate thousands", () => {
  const lead = story("Ford recalls 25K trucks over faulty brakes", "Motor Wire", 30);
  const copy = story("Ford recalls 25,000 trucks over faulty brakes", "Morning Post", 20);
  const smaller = story("Ford recalls 25 trucks over faulty brakes", "City News", 10);
  const grouped = deduplicate([lead], [copy, smaller]);
  assert.deepEqual(
    grouped.map((row) => row.id),
    [smaller.id, lead.id],
  );
  assert.deepEqual(
    grouped[1]!.also_reported_by?.map((row) => row.id),
    [copy.id],
  );
});
test("thousands match the full count without rounding", () => {
  for (const [amount, count] of [
    ["1.001 thousand", "1,001"],
    [".5K", "500"],
    ["1,000K", "1,000,000"],
  ] as const) {
    const a = story(`Ford recalls ${amount} trucks over faulty brakes`, "Wire");
    const b = story(`Ford recalls ${count} trucks over faulty brakes`, "Daily");
    assert.equal(deduplicate([a], [b]).length, 1, amount);
  }
});
test("currency markers stay with the amount when publishers abbreviate thousands", () => {
  for (const [a, b, expected] of [
    ["25K USD in", "$25,000 in", 1],
    ["25K USD in", "25,000", 2],
    ["£ 1.5k in", "£1,500 in", 1],
    ["£ 1.5k in", "€ 1,500 in", 2],
    ["25K EUR in", "€25,000 in", 1],
    ["25K GBP in", "£25,000 in", 1],
    ["25K EUR in", "25,000", 2],
  ] as const) {
    const lead = story(`Ford announces ${a} retention bonuses for plant workers`, "Wire");
    const copy = story(`Ford announces ${b} retention bonuses for plant workers`, "Daily");
    assert.equal(deduplicate([lead], [copy]).length, expected, a);
  }
});
test("CAD is still a word outside an amount", () => {
  const a = story("Ford launches CAD training for vehicle engineers", "Wire");
  const b = story("Ford launches safety training for vehicle engineers", "Daily");
  assert.equal(deduplicate([a], [b]).length, 2);
});
test("equal numbers in different currencies stay separate", () => {
  const bonus = (amount: string, source: string) =>
    story(`Ford announces ${amount} in retention bonuses for plant workers`, source);
  for (const [a, b, count] of [
    ["C$25K", "US$25,000", 2],
    ["A$25K", "C$25,000", 2],
    ["HK$25K", "$25,000", 2],
    ["¥25K", "₹25,000", 2],
    ["C$25K", "25,000 CAD", 1],
    ["AUD 25K", "A$25,000", 1],
    ["C$25K", "25,000CAD", 1],
    ["US$25K", "$25,000", 1],
  ] as const) {
    assert.equal(deduplicate([bonus(a, "Wire")], [bonus(b, "Daily")]).length, count, a);
  }
});
test("retirement rules and annual filings keep their labels", () => {
  for (const [a, b] of [
    ["401k rules", "401(k) rules"],
    ["annual 10K filing", "annual 10-K filing"],
  ] as const) {
    const lead = story(`Ford revises employee disclosures in ${a}`, "Wire");
    const copy = story(`Ford revises employee disclosures in ${b}`, "Daily");
    assert.equal(deduplicate([lead], [copy]).length, 1, a);
  }
});
test("a publisher's Form 8K is a filing, not a quantity", () => {
  const lead = story("Ford discloses factory closure in Form 8K filing", "Wire");
  const copy = story("Ford discloses factory closure in Form 8-K filing", "Daily");
  assert.equal(deduplicate([lead], [copy]).length, 1);
});
test("a separate K in K-Cup or K-12 does not multiply the preceding count", () => {
  const lead = story(
    "Amazon recalls 25 K-Cup coffee makers over faulty cables",
    "Wire",
    10,
    "AMZN",
  );
  const other = story("Amazon recalls 25,000 coffee makers over faulty cables", "Daily", 5, "AMZN");
  assert.equal(deduplicate([lead], [other]).length, 2);

  const schools = (n: string, source: string) =>
    story(`Apple signs contracts with ${n} K-12 schools for classroom devices`, source, 10, "AAPL");
  const compact = schools("25K", "Wire");
  assert.equal(deduplicate([compact], [schools("25,000", "Post")]).length, 1);
  assert.equal(deduplicate([compact], [schools("25", "Daily")]).length, 2);
});
test("K in a display resolution or retirement plan is not a quantity", () => {
  for (const [a, b, expected] of [
    ["4K monitors", "4,000 monitors", 2],
    ["4K-compatible monitors", "4,000 compatible monitors", 2],
    ["8K UHD monitors", "8,000 UHD monitors", 2],
    ["4K trucks", "4,000 trucks", 1],
    ["401K trucks", "401,000 trucks", 1],
  ] as const) {
    const first = story(`Ford recalls ${a} over faulty power cables`, "Wire");
    const second = story(`Ford recalls ${b} over faulty power cables`, "Daily");
    assert.equal(deduplicate([first], [second]).length, expected, a);
  }
  const benefits = story("Ford cuts 401k benefits for plant workers", "Wire");
  const rewrite = story("Ford cuts 401(k) benefits for plant workers", "Daily");
  assert.equal(deduplicate([benefits], [rewrite]).length, 1);
  const plan = story("Ford raises employee 401(k) contributions", "Wire");
  const copy = story("Ford raises employee 401k contributions", "Daily");
  const count = story("Ford raises employee 401,000 contributions", "Post");
  assert.equal(deduplicate([plan], [copy]).length, 1);
  assert.equal(deduplicate([copy], [count]).length, 2);
});
test("a product description or retirement plan can include K without specifying a count", () => {
  for (const [a, b, expected] of [
    ["4K projectors", "4,000 projectors", 2],
    ["4K security cameras", "4,000 security cameras", 2],
    ["4K Ultra HD televisions", "4,000 Ultra HD televisions", 2],
    ["4K OLED monitors", "4,000 OLED monitors", 2],
    ["$4K OLED monitors", "$4,000 OLED monitors", 1],
    ["14K gold necklaces", "14,000 gold necklaces", 2],
  ] as const) {
    const lead = story("Retailer recalls " + a + " after safety complaints", "Wire");
    const copy = story("Retailer recalls " + b + " after safety complaints", "Daily");
    assert.equal(deduplicate([lead], [copy]).length, expected, a);
  }
  const plan = story("Ford changes employee 401k retirement plans", "Wire");
  const copy = story("Ford changes employee 401(k) retirement plans", "Daily");
  const count = story("Ford changes employee 401,000 retirement plans", "Post");
  assert.equal(deduplicate([plan], [copy]).length, 1);
  assert.equal(deduplicate([plan], [count]).length, 2);
});
for (const [first, second, groups] of [
  ["4K gaming monitors", "4,000 gaming monitors", 2],
  ["4K 120Hz monitors", "4,000 120Hz monitors", 2],
  ["10K annual report", "10-K annual report", 1],
  ["401k changes", "401,000 changes", 2],
  ["25 million USD", "25 million GBP", 2],
  ["25 million USD", "$25m", 1],
  ["25 billion GBP", "£25bn", 1],
  ["4K Ultra-HD TVs", "4,000 Ultra-HD TVs", 2],
  ["4K gaming monitors", "4 gaming monitors", 2],
  ["$4K gaming monitors", "$4,000 gaming monitors", 1],
  ["401k for employees", "401(k) for employees", 1],
  ["401k limits", "401,000 limits", 2],
  ["10K with SEC", "10-K with SEC", 1],
  ["10K filing", "10-K filing", 1],
  ["10K trucks", "10,000 trucks", 1],
  ["25K JPY in retention bonuses", "25,000 retention bonuses", 2],
  ["25K INR", "25,000", 2],
  ["25K GBp", "25,000", 2],
  ["25K dollars", "25,000", 2],
  ["25K dollars", "$25,000", 1],
  ["25 thousand USD", "$25,000", 1],
  ["1.5 K USD", "$1,500", 1],
  ["25 K CAD", "25,000CAD", 1],
  ["25 thousand dollars", "25,000", 2],
  ["25KCAD", "C$25,000", 1],
  ["25KCHF", "CHF 25,000", 1],
  ["25K GBp", "25,000 pence", 1],
  ["25K yen", "25,000", 2],
  ["25K rupees", "25,000", 2],
  ["25K Australian dollars", "25,000 US dollars", 2],
  ["25K INR", "₹25,000", 1],
  ["JPY 25K", "25,000 JPY", 1],
  ["25K GBp", "25,000 GBP", 2],
  ["25K CHF", "25,000", 2],
  ["25K CHF", "CHF 25,000", 1],
  ["25K GBp", "25,000 GBX", 1],
  ["25K CAD", "25,000CAD", 1],
  ["all 4K trucks", "all 4,000 trucks", 1],
  ["4K trucks with defective displays", "4,000 trucks with defective displays", 1],
  ["25K JPY", "25,000 INR", 2],
  ["$.5 million", "$5 million", 2],
  ["$1,500", "$1.500", 2],
] as const) {
  test(`grouping keeps the units in “${first}” and “${second}”`, () => {
    const a = story(`Ford announces ${first} for plant workers`, "Wire");
    const b = story(`Ford announces ${second} for plant workers`, "Daily");
    assert.equal(deduplicate([a], [b]).length, groups);
    assert.equal(deduplicate([b], [a]).length, groups);
  });
}

test("a more precise story key does not reset a previous scoring reservation", () => {
  const prior = story("Ford raises funding by $1.5 million");
  const stock = prior.candidates[0]!;
  // The old reservation key folded currency signs and decimal punctuation into spaces.
  const legacy = story("ford raises funding by 1 5 million");
  assert.equal(mappingId(prior, stock), mappingId(legacy, stock));
});

test("a cached price headline and a new count keep separate IDs across refreshes", () => {
  // The earlier key discarded the dollar sign, giving both headlines the same ID.
  const prior = story("Ford announces $25K in bonuses for factory workers", "Wire", 20);
  const count = {
    ...story("Ford announces 25K in bonuses for factory workers", "Daily", 10),
    id: prior.id,
  };
  const grouped = deduplicate([prior], [count]);
  assert.equal(grouped.length, 2);
  assert.equal(new Set(grouped.map((row) => row.id)).size, 2);
  assert.equal(grouped.find((row) => row.title === prior.title)?.id, prior.id);
  assert.deepEqual(deduplicate(grouped, [count]), grouped);
});

test("exact matches keep monetary units and percentages before grouping rewrites", () => {
  const amounts = ["$25K", "€25K", "25K", "25K GBp", "25K GBP", "25%", "25"];
  const reports = amounts.map((amount, index) =>
    makeReport(
      `Ford announces ${amount} in retention bonuses for plant workers`,
      "https://example.test/" + index,
      "Wire " + index,
      iso(now - 60_000),
      now,
    )!,
  );
  assert.equal(new Set(reports.map((row) => row.id)).size, amounts.length);
  assert.equal(deduplicate([], reports).length, amounts.length);
});

test("different wording and price formats can describe one ruling", () => {
  const facts = story(
    "Moderna secures $1.3bn reprieve in Covid vaccine patent dispute",
    "Health News",
    80,
    "MRNA",
  );
  const wire = story(
    "Moderna extends 2026 rally after $1.3bn patent reprieve",
    "Business Wire",
    73,
    "MRNA",
  );
  const recap = story(
    "What comes next for Moderna (NASDAQ:MRNA) after its USD 1.3 Billion court win?",
    "Wire",
    5,
    "MRNA",
  );
  const question = story(
    "Is more upside left for Moderna after the USD 1.3 billion ruling?",
    "Markets",
    3,
    "MRNA",
  );
  assert.equal(deduplicate([facts], [wire, recap, question]).length, 1);
  assert.equal(deduplicate([], [recap, question]).length, 1);
  assert.equal(
    deduplicate([facts], [story("Moderna wins $1.4 billion patent ruling", "Other", 4, "MRNA")])
      .length,
    2,
  );
});
test("shared tickers are not enough, and changes of terms, timing or stage are separate events", () => {
  for (const [a, b] of [
    [
      "Ford recalls 25,000 trucks over brake failures",
      "Ford recalls 55,000 trucks over brake failures",
    ],
    ["Ford recalls trucks over brake failures", "Ford recalls trucks over fuel leaks"],
    [
      "Ford eyes acquisition of a battery startup",
      "Ford completes acquisition of a battery startup",
    ],
    ["Ford recalls electric pickup trucks", "Ford expands recall of electric pickup trucks"],
    ["Ford raises full year earnings guidance", "Ford cuts full year earnings guidance"],
    ["Ford plans to open new factories in 2027", "Ford plans to open new factories in 2028"],
    ["Ford to acquire Delta Motors in cash deal", "Ford to acquire Echo Motors in cash deal"],
    ["Ford data breach investigation begins", "Ford data breach exposes driving licenses"],
    ["Ford wins $2 billion patent ruling", "Ford wins $2 billion tax ruling"],
    ["Ford wins $2 billion patent ruling", "Ford appeals $2 billion patent ruling"],
    ["Ford wins government supply contract", "Ford denies winning government supply contract"],
  ] as const)
    assert.equal(deduplicate([], [story(a, "First"), story(b, "Second")]).length, 2, b);
  const a = story("Ford recalls pickup trucks over a brake defect");
  const b = story("Pickup trucks recalled over brake defect by Ford", "Other");
  assert.equal(deduplicate([], [a, { ...b, candidates: ["other"] }]).length, 2);
  assert.equal(deduplicate([], [a, { ...b, published_at: iso(now - 9 * 3600_000) }]).length, 2);
  assert.equal(deduplicate([], [a, { ...b, source: EDGAR_SOURCE }]).length, 2);
});
test("fresh facts lead, and a reprint, stock recap, question or investor solicitation cannot renew priority", () => {
  const age = DEVELOPING_NEWS_MS / 60_000;
  const items = [
    story("Ford stock jumps after quarterly earnings", "Wire", 1),
    story("What comes next after the Ford recall?", "Markets", 2),
    story(
      "DEADLINE ALERT: Law firm reminds Ford investors of securities class action lawsuit",
      "Law",
      3,
    ),
    story("Ford shares rally as analysts raise price targets", "Wire", 4),
    story("Federal regulators expand investigation into Ford door handles", "Regulator", 16),
    story("Ford reports record quarterly earnings", "Wire", 20),
    story("Ford cuts full-year revenue guidance", "Wire", age),
    story("Ford announces a battery plant closure", "Wire", age + 10),
  ];
  const reprint = story(items.at(-1)!.title, "Second", 1);
  const result = feed(deduplicate(items, [reprint])).reports;
  assert.deepEqual(
    result.filter((r) => r.developing_news).map((r) => r.id),
    items.slice(4, 6).map((r) => r.id),
  );
  assert.equal(result[0]!.id, items[4]!.id);
  assert.equal(result[2]!.id, items[0]!.id);
  assert.equal(result.at(-1)?.published_at, items.at(-1)?.published_at);
});
test("a fresh filing can lead a busy first page without a model or price check", () => {
  const news = story(
    "Ford Motor Company · Form 8-K · 2.02 Results of operations",
    EDGAR_SOURCE,
    30,
  );
  const result = feed([
    ...Array.from({ length: 110 }, (_, i) => story("Ford share price recap " + i, "Market", 1)),
    news,
  ]);
  assert.equal(result.reports[0]?.id, news.id);
  assert.equal(result.reports.length, 100);
  assert.deepEqual(result.signals, []);
});

test("a named acquisition target can be a new detail after simultaneous speculation", () => {
  const a = story("Intel CEO Hints at Acquisition of Startup Chip Firm", "Market wire", 45, "INTC");
  const b = story(
    "Intel (INTC) Eyes Startup Acquisition to Close Tech Gap",
    "Company news",
    44,
    "INTC",
  );
  const update = story(
    "INTC: Intel May Acquire Chip Startup RosaicLabs",
    "Company news",
    12,
    "INTC",
  );
  const grouped = deduplicate([], [a, b, update]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0]!.id, update.id);
  assert.equal(grouped[1]!.also_reported_by?.[0]?.url, b.url);
  assert.deepEqual(deduplicate(grouped, [a, b, update]), grouped);
});

test("copies are bounded, stay with their own issuer, and keep source timestamps", () => {
  const lead = story("Ford recalls trucks over brake failures", "Original", 40);
  const copies = Array.from({ length: 8 }, (_, i) => story(lead.title, "Source " + i, 30 - i));
  const other = { ...story(lead.title, "Unrelated"), candidates: ["other"] };
  const rows = deduplicate([lead], [...copies, other]);
  assert.equal(rows.length, 2);
  const links = rows.find((r) => r.id === lead.id)!.also_reported_by!;
  assert.equal(links.length, 4);
  assert.equal(links[0]!.published_at, copies[0]!.published_at);
  assert.equal(links[0]!.first_seen_at, copies[0]!.first_seen_at);
  assert.equal(
    links.some((link) => "scores" in link),
    false,
  );
});
test("a recap cannot take the developing slot from a concrete update", () => {
  const headline = story(
    "Pfizer declares 43-cent dividend as patent deadline looms",
    "Wire",
    21,
    "PFE",
  );
  const roundup = story("Costco to open new stores in 2027. Here’s where", "Other", 1, "COST");
  assert.deepEqual(
    feed([roundup, headline]).reports.map((r) => r.id),
    [headline.id, roundup.id],
  );
});
test("signed agreements, official decisions and new operational facts can lead before any quote", () => {
  for (const title of [
    "Ford says it signed a long-term supply agreement with a battery maker",
    "Ford awarded $2 billion fleet contract",
    "Supply contract signed by Ford and battery maker",
    "Michigan battery plant: Ford asks to build early",
    "Ford reaches $300 million settlement with regulators",
    "Federal probe expands into defective Ford door handles",
    "Ford concealed a brake defect, new lawsuit alleges",
    "Ford asks to build battery factory ahead of schedule",
    "Ford seeks $2 billion from suppliers for battery plant",
    "Ford authorizes $1 billion share repurchase program",
    "Ford prices $500 million senior notes",
    "Driver credentials exposed in Ford data breach",
    "Ford warns of security flaw affecting connected vehicles",
    "Microsoft warns of browser feature bypassing web protection",
    "FDA grants priority review to new treatment",
    "New drug misses primary endpoint in Phase 3 trial",
    "Ford names Casey Lee as its new CFO",
  ]) {
    const item = story(title);
    const result = feed([item]);
    assert.equal(result.reports[0]?.developing_news, true, title);
    assert.deepEqual(result.signals, []);
  }
});

test("stock recaps and previews do not become catalysts by mentioning the same actions", () => {
  for (const title of [
    "Ford (NYSE:F) slips 4% after signing battery agreement",
    "Ford jumps after winning new supply deal",
    "Ford shares edge up after signing agreement",
    "Ford Stock Sees Elevated Volume: Company signed delivery contract",
    "Heavy volume in Ford stock as federal probe expands",
    "Ford signed agreement last year, here’s what happened",
    "Ford quarterly results preview: Company raises guidance",
    "Ford launches new savings deal for truck shoppers",
    "Analyst raises Ford price target after automaker reaches settlement",
    "How a new agreement could change Ford production",
    "Ford investigation notice: Law firm announces lawsuit",
    "Ford names top five factories for quality awards",
    "Ford is in focus after winning battery deal",
    "Ford CEO says rising energy costs could affect earnings",
    "Ford prices new Mustang at $42,000",
  ]) {
    assert.equal(feed([story(title)]).reports[0]?.developing_news, undefined, title);
  }
});

test("a reviewed issuer cannot suppress a pending peer's development or supply its score", () => {
  const joint = story("Ford signed a new supply contract with Tesla");
  const ford = joint.candidates[0]!,
    tesla = STOCKS.find((s) => s.ticker === "TSLA")!.beat_id;
  joint.candidates.push(tesla);
  const review = {
    identity: 0.99,
    relevance: 0.87,
    novelty: 0.2,
    materiality: 0.77,
    favorable: 0.3,
    adverse: 0.4,
    model: "test",
    request_hash: "test",
    scored_at: iso(now),
    sequence: 1,
  };
  joint.scores[ford] = review;
  const partial = feed([joint]);
  assert.equal(partial.reports[0]?.developing_news, true);
  assert.equal(partial.reports[0]?.scores[tesla], undefined);
  assert.deepEqual(
    partial.signals.map((s) => [s.ticker, s.kind]),
    [["F", "news_watch"]],
  );
  joint.scores[tesla] = { ...review, sequence: 2 };
  assert.equal(feed([joint]).reports[0]?.developing_news, undefined);
});
