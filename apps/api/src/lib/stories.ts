import { DEVELOPING_NEWS_MS, STOCKS, useful, type Report } from "@rarebird/contracts";
import { EDGAR_SOURCE } from "./providers/edgar.js";

// This is editorial ordering of headlines. It does not assert a market reaction.
const commentary = [
  /\b(?:earnings|results?) (?:preview|recap|roundup)\b|\b(?:last (?:year|quarter)['’]s|what happened|a look back|investigation notice|class action reminder|law firm announces)\b/i,
  /\b(?:heavy volume in|in focus (?:as|after)|stock sees (?:elevated|heavy) volume|shares? edge[sd]? (?:up|down))\b/i,
  /\b(?:rallies|jumps?|slips?|slides?|surges?|soars?|sinks?|plunges?|climbs?|edges? (?:up|lower|higher|down))\s+(?:[\d.]+%|(?:as|after|on|amid|following)\b)/i,
  /\b(?:stock (?:in play today|draws trading attention|(?:among|one of) today['’]s most active|sees unusual volume|actively traded today)|busy (?:trading )?session)\b/i,
  /\?|^(?:opinion|analysis|explainer|reminder|how |why |what |should |is |will |can |could |top \d+)|\b(?:explained|here['’]s (?:why|how|where|when)|what (?:to know|it means)|predictions?|price targets?|investor alerts?|deadline alert|lead plaintiff|lawsuit investigation|reminds investors|ex[- ]dividend|years? ago|insider trading|stocks? to buy)\b/i,
  /\b(?:stocks?|shares?) (?:are |have )?(?:up|down|rall\w*|jump\w*|soar\w*|slide\w*|fell|fall\w*|ris\w*|rose|surge\w*|gain\w*|slip\w*|drop\w*|hold\w*)\b/i,
];
const actions = [
  // Require a specific action. A bare contract or lawsuit mention often comes from a recap.
  /\b(?:signed|secured|awarded|terminated|entered into|reaches|reached|renewed)\b.{0,50}\b(?:contract|agreement|settlement|license|pact|merger|partnership|order)\b/i,
  /\b(?:contract|settlement|agreement|pact) (?:was |is |has been )?(?:signed|reached|awarded|terminated|renewed)\b/i,
  /\b(?:probe|investigation|inquiry) (?:opens|begins|expands|widens|ends)\b/i,
  /\blawsuit (?:alleges|claims|accuses)\b|\b(?:court|judge)\b.{0,35}\b(?:dismisses|overturns|blocks|orders|rules)\b/i,
  /\b(?:FDA|regulators?)\b.{0,35}\b(?:grants?|clears?|authorizes?|places? .{0,30}on hold)\b/i,
  /\b(?:meets?|met|misses?|missed|fails? to meet)\b.{0,25}\bprimary (?:trial )?endpoints?\b/i,
  /\b(?:authorizes?|authorized|expands?|launches?)\b.{0,35}\b(?:share repurchase|stock buyback|buyback program)\b/i,
  /\b(?:prices?|issues?|offers?|files for)\s+(?:a )?[$£€][\d.,]+.{0,35}\b(?:notes|bonds|offering)\b/i,
  /\b(?:seeks?|raises?) (?:up to )?[$£€][\d.,]+.{0,22}\b(?:funding|financing|from|loan)\b/i,
  /\b(?:factory|plant|facility)\b.{0,35}\b(?:asks?|applies?|gets? approval) to build|\b(?:asks?|applies?) to build\b.{0,30}\b(?:factory|plant|facility)\b/i,
  /\b(?:seeks?|files for|gets?) (?:a )?(?:permit|approval) to (?:build|expand|open)\b/i,
  /\b(?:credentials?|records?|data|accounts?)\b.{0,20}\b(?:leaked|exposed|stolen)\b.{0,30}\b(?:breach|hack|cyberattack)\b/i,
  /\bwarns? of\b.{0,30}\b(?:security flaw|data leak|vulnerability|bypass(?:es|ing) (?:web |security )?protection)\b/i,
  /\b(?:names|hires|elects|promotes)\b.{1,55}\bas (?:its )?(?:new |interim )?(?:CEO|CFO|COO|president|chief (?:executive|financial|operating) officer)\b/i,
  /\b(?:approved|cleared|authorized|banned)\s+(?:in|by|for)\b/i,
  /\b(?:cut\w*|rais\w*|slash\w*|lower\w*|withdraw\w*|boost\w*|suspend\w*|revis\w*|updat\w*)\b.{0,32}\b(?:outlook|forecast|guidance|jobs?|workforce|dividend|production)\b/i,
  /\b(?:reports?|releases?|posts?|announces?|declares?)\b.{0,35}\b(?:results|earnings|sales|revenues?|profits?|loss|layoffs?|closure|buyback|dividend|merger|offering)\b/i,
  /\b(?:recalls?(?!\s*:)|in talks to acquire|investigates|(?:eyes|considers?|hints at) .{0,26}(?:acquisition|acquiring|asset sales?)|announces? (?:a |an )?(?:new |strategic |definitive )?(?:contract|acquisition|partnership|settlement))\b/i,
  /\b(?:expands?|opens?|launches|begins?|faces?|closes?)\b.{0,35}\b(?:recall|probe|investigation|trial|plants?|stores?|factory|facilit\w*)\b/i,
  /\b(?:in talks|to acquire|to buy(?! (?:now|today|in|before|and hold)\b)|to discontinue|to lay off|agrees to|files for|files suit|inks|acquires|appoints|resigns|cuts off|halts|shuts down|suspends|unveils|confirms|sues|approves|rejects|bans|orders recall|settles|discloses)\b/i,
  /\b(?:wins?|secures?|signs?|ends?|cancels?|terminates?|completes?|closes?|to pay)\b.{0,50}\b(?:contract|approval|reprieve|ruling|settlement|deal|agreement|partnership|bid|license|acquisition|merger)\b/i,
  /\b(?:FDA|FTC|DOJ|SEC|regulators?)\b.{0,30}\b(?:evaluates?|examines?|probes?|blocks?|charges?)\b/i,
  /\b(?:breach|outage|cyberattack|hack\w*)\b.{0,60}\b(?:expos\w*|affect\w*|hit\w*|disrupt\w*|leak\w*|confirm\w*)\b/i,
];

// Unreviewed matches stay eligible for discovery and price screening.
export function eligibleMatch(report: Report, id: string) {
  const judgment = report.scores[id];
  return !judgment || (useful(judgment) && judgment.novelty >= 0.65);
}

export function developingNews(report: Report, now: number) {
  const age = now - Date.parse(report.published_at);
  if (age < 0 || age >= DEVELOPING_NEWS_MS) return false;
  if (!report.candidates.some((id) => eligibleMatch(report, id))) return false;
  if (report.source === EDGAR_SOURCE) return true;
  return developingHeadline(report.title);
}

// The broad RSS filter must admit every development that the price screen can use.
export function developingHeadline(title: string) {
  return (
    !commentary.some((pattern) => pattern.test(title)) &&
    actions.some((pattern) => pattern.test(title))
  );
}

type Citation = NonNullable<Report["also_reported_by"]>[number];
function citation({ id, title, url, source, published_at, first_seen_at }: Citation): Citation {
  return { id, title, url, source, published_at, first_seen_at };
}
// Keep one link per additional publisher. Never attach another headline's
// judgment to the lead, or allow copies to refresh the discovery clock.
export function withSources(lead: Report, other: Report): Report {
  const links = [...(lead.also_reported_by ?? [])];
  for (const item of [other, ...(other.also_reported_by ?? [])]) {
    if (links.length === 4) break;
    if (
      [lead, ...links].some(
        (r) => r.url === item.url || r.source.toLowerCase() === item.source.toLowerCase(),
      )
    )
      continue;
    links.push(citation(item));
  }
  return links.length ? { ...lead, also_reported_by: links } : lead;
}

const companyWords = new Map(
  STOCKS.map((s) => [s.beat_id, new Set([s.ticker, s.label].join(" ").toLowerCase().split(/\W+/))]),
);
const stop = new Set(
  "a an and as at after amid by for from in into its of on over the to with this that new says said report reports reporting update news inc corp corporation company some than more about due because prompt prompts will could may".split(
    " ",
  ),
);
// Keep status and direction separate even when every other word agrees.
const distinctions = [
  /\b(?:deny|denies|denied|not|no|never|reject(?:s|ed)?|block(?:s|ed)?|against|loses?|lost|fails?)\b/,
  /\b(?:raises?|increases?|lifts?|raised|hikes?|boosts? (?:dividend|guidance|outlook))\b/,
  /\b(?:cuts?|lowers?|slashes?|reduces?|lowered)\b/,
  /\b(?:expands?|expanded|widens?|extends? recall)\b/,
  /\b(?:completes?|closes|closed|completed|finalizes?|approv\w*)\b/,
  /\b(?:considers?|explores?|in talks|may|could|eyes|hints?|plans?|potential|propos(?:e[sd]?|al)|seeks?)\b/,
  /\b(?:sues?|lawsuits?|sued|legal action)\b/,
  /\b(?:appeals?|overturn\w*|dismiss\w*|revers\w*)\b/,
  /\b(?:settles?|settlement|settled)\b/,
  /\b(?:investigat\w*|probes?)\b/,
  /\b(?:recall\w*)\b/,
  /\b(?:acqui\w*|takeover|buyout)\b/,
  /\b(?:cancel\w*|terminat\w*|revok\w*|revocation|withdraw\w*|rescind\w*|suspend\w*|halt\w*)\b/,
];
// GBp means pence. Preserve that distinction before folding case in either matching pass.
export function headlineText(title: string) {
  return title.normalize("NFKC").replace(/(?:\b|(?<=\d[kKmMbB]?))GBp(?=\b|\d)/g, "GBX");
}

function expandThousands(token: string, amount: string, offset: number, text: string) {
  const after = text.slice(offset + token.length);
  // A separate K can begin a product name or grade level, as in "25 K-12 schools".
  if (/\sk$/.test(token) && /^\p{Pd}\w/u.test(after)) return token;
  if (token.endsWith("k") && !/\p{Sc}/u.test(text[offset - 1] ?? "")) {
    // Look only a few words ahead for the product, allowing e.g. "4K Ultra-HD gaming TVs".
    if (
      /^(?:[248]|16)$/.test(amount) &&
      /^(?:[\s-]+(?!(?:with|for|over|in|of|to|and)\b)[a-z0-9]+){0,4}[\s-]+(?:uhd|hdr|monitors?|projectors?|cameras?|displays?|screens?|tvs?|televisions?|video)\b/.test(
        after,
      )
    )
      return token;
    if (
      /^(?:9|10|14|18|22|24)$/.test(amount) &&
      /^[\s-]+(?:white |rose |yellow )?gold\b/.test(after)
    )
      return token;
    if (
      amount === "401" &&
      /^(?:$|[\s-]+(?:for|changes?|limits?|rules?|options?|employer|plans?|accounts?|benefits?|contributions?|match(?:es|ing)?|retirement|savings|withdrawals?|rollovers?|balances?|investments?|fees?)\b)/.test(
        after,
      )
    )
      return token;
    if (
      (amount === "8" || amount === "10") &&
      /^\s+(?:with (?:the )?sec|(?:annual )?(?:filings?|reports?))\b/.test(after)
    )
      return token;
  }
  // Shift the decimal before converting so 1.001K is exactly 1,001.
  const count = Number(amount + "e3");
  return Number.isSafeInteger(count) ? String(count) : amount + "k";
}

// Accept a unit only next to an amount. Keep the currency even if it has no familiar symbol.
const currencyAliases = new Map([
  ["usd", "$"],
  ["us$", "$"],
  ["eur", "€"],
  ["gbp", "£"],
  ["inr", "₹"],
  ["jpy", "¥"],
  ["yen", "¥"],
  ["rupee", "₹"],
  ["rupees", "₹"],
  ["pence", "gbx¤"],
  ["cad", "c$"],
  ["ca$", "c$"],
  ["aud", "a$"],
  ["au$", "a$"],
]);
const currencyCodes = new Set([...Intl.supportedValuesOf("currency"), "GBX"]);
function currencyName(word: string) {
  // Mark other uppercase ISO codes with the generic currency sign in the fingerprint only.
  // Checking case first prevents words such as "all" from becoming currency codes.
  return currencyAliases.get(word.toLowerCase()) ?? (currencyCodes.has(word) ? word + "¤" : word);
}

const agencyName =
  /\b(?:pentagon|nasa|usaf|army|navy|air force|defense department|department of defense)\b/g;
const monthName =
  /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/;
const contractTerms = new Set(
  "contract deal bid award awarded win won worth value reach up no sole source face question".split(
    " ",
  ),
);

// A publisher may omit a figure from a short headline. Only allow that for
// specific events, with exact issuer sets and short publication windows.
function rewriteContext(text: string, terms: Set<string>, numbers: string, issuers: number) {
  const singleAmount = !numbers || /^\p{Sc}\d+(?:\.\d+)?[mb]?$/u.test(numbers);
  if (singleAmount && /\b(?:contract|deal)\b/.test(text)) {
    const agencies = text.match(agencyName);
    const direct = /\b(?:no[- ]bid|sole[- ]source)\b/.test(text);
    if (agencies?.length === 1 && (direct || (numbers && /\baward(?:s|ed)?\b/.test(text)))) {
      // "No-bid" describes procurement, and "could reach" qualifies the ceiling.
      // Preserve actual denials, proposals, other project names and later updates.
      const stage = text.replace(/\b(?:no[- ]bid|could reach(?= \p{Sc}\d))\b/gu, "");
      if (
        distinctions.some((p) => p.test(stage)) ||
        /\b(?:delay\w*|renew\w*|extend\w*|extension|second|another|additional)\b/.test(stage)
      )
        return;
      const agency = agencies[0]!.split(" ");
      const scope = [...terms].filter((word) => !contractTerms.has(word) && !agency.includes(word));
      return { key: "award:" + agencies[0] + ":" + scope.sort().join(" "), minutes: 60, direct };
    }
  }
  if (
    issuers >= 3 &&
    terms.has("expand") &&
    (!numbers || /^20\d\d$/.test(numbers)) &&
    !/\b(?:may|might|could|will|consider\w*|plan to)\b/.test(text) &&
    /\bexpand(?:s|ed)? (?:growth plans?|despite (?:market|economic) headwinds)\b/.test(text) &&
    [...terms].every((t) => /^(?:expand|growth|plan|despite|market|economic|headwind)$/.test(t))
  )
    return { key: "growth", minutes: 5 };
  if (singleAmount && /\b(?:topped|largest|biggest)\b/.test(text) && /\blosses\b/.test(text)) {
    const month = text.match(monthName)?.[0];
    // Keep an incident name such as "Spring Festival", omitting a repeated
    // issuer or the optional "Day" suffix in holiday coverage.
    const incident = text
      .replace(/ day (?=(?:hack|attack|breach)\b)/g, " ")
      .match(/(?:[\p{L}]+ ){1,2}(?=(?:hack|attack|breach)\b)/u)?.[0]
      .trim()
      .split(" ")
      .filter((word) => terms.has(word.replace(/s$/, "")))
      .join(" ");
    if (month && incident && !distinctions.some((p) => p.test(text.replace(month, ""))))
      return { key: "loss:" + month + ":" + incident, minutes: 10 };
  }
}

function fingerprint(row: Pick<Report, "title" | "candidates" | "published_at">) {
  const text = headlineText(row.title)
    .replace(
      /\b(?:[a-z]{3}|(?:us|ca|au)\$)(?=\s*\.?\d)|(?<=\d(?:\s*(?:[kmb]|thousand|million|billion|mn|bn))?\s*)(?:[a-z]{3}|pence|rupees?)\b/gi,
      currencyName,
    )
    .toLowerCase()
    .replace(/^(?:breaking(?: news)?|just in|flash|update\s*\d+)\s*[:|–—-]\s*/, "")
    // A syndicator's trailing comparison count describes coverage, not the transaction.
    .replace(/:\s*\d+ outlets compared\s*$/, "")
    .replace(
      /\b(?:agrees|moves) to acquire (?:a )?controlling (?:stake|interest) in (?:the )?/,
      "acquire controlling stake in ",
    )
    .replace(
      /\bacquire controlling stake in parent company of (.+)$/,
      "acquire controlling stake in $1 owner",
    )
    .replace(/\b(?:(us|canadian|australian) )?dollars?\b/g, (_, country) =>
      country === "canadian" ? "c$" : country === "australian" ? "a$" : "$",
    )
    .replace(/(\d),(?=\d{3}k?(?:\b|[a-z]{1,3}\p{Sc}))/gu, "$1")
    .replace(/(\p{Sc})\s+(?=\.?\d)/gu, "$1")
    .replace(/(?<!\d)\.(?=\d)/g, "0.")
    .replace(/(\d)\s*(?:billion|bn|b)\b/g, "$1b")
    .replace(/(\d)\s*(?:million|mn|m)\b/g, "$1m")
    // Move the unit in "25 K USD" without moving the next price in "2026 $25K".
    .replace(
      /(\d+(?:\.\d+)?(?:\s*(?:[mbk]|thousand))?)\s*([a-z]{1,2}\$|[a-z]{3}¤|\p{Sc})(?!\.?\d)/gu,
      "$2$1",
    )
    .replace(/\bform (8|10)k\b/g, "form $1-k")
    .replace(/(?<!\w)((?:\d*\.)?\d+)\s*(?:thousand|k)\b/g, expandThousands)
    .replace(/\b(8|10)-k\b/g, "$1k")
    .replace(/\b401\(k\)/g, "401k")
    .replace(/\((?:(?:nasdaq|nyse):\s*)?[a-z.]{1,6}\)/g, " ")
    .replace(/(\d)\s*(?:percent\b|%)/g, "$1%")
    .replace(/\b20\d\d (?=(?:stock )?(?:rally|gains|losses)\b)/g, "");
  const numbers = (
    text.match(/(?:\b[a-z]{1,2}\$|[a-z]{3}¤|\p{Sc})?\d+(?:\.\d+)?(?:[mb%]|k\b)?/gu) ?? []
  )
    .sort()
    .join(",");
  const legal = /\b(?:ruling|court win|reprieve|verdict|judgment)\b/.test(text);
  const subject = text.match(
    /\b(?:patent|antitrust|fraud|tax|privacy|opioid|copyright|trademark|employment)\b/,
  )?.[0];
  const stage = distinctions.map((p) => Number(p.test(text))).join("");
  const issuers = [...row.candidates].sort().join(",");
  const terms = new Set<string>();
  let subjectText = text.replace(/\bto (?:boost|close|expand|improve|help)\b.*$/, "");
  // Compare the award itself, keeping project names. Test all numbers and
  // status words against the full headline, including an explainer's subtitle.
  if (/\b(?:no[- ]bid|sole[- ]source)\b/.test(text))
    subjectText = subjectText
      .replace(/^what is (?:the )?/, "")
      .replace(/(?:[:?]\s*(?:what|how|why)\b|, and it\b|\bprecedes\b).*$/, "");
  for (const word of subjectText.match(/[\p{L}]{2,}/gu) ?? []) {
    if (stop.has(word) || row.candidates.some((id) => companyWords.get(id)?.has(word))) continue;
    const term = word
      .replace(/^(?:recalling|recalled|recalls)$/, "recall")
      .replace(/^(?:failure|failures|failed|fails)$/, "fail")
      .replace(/^(?:vehicles?|cars?|autos?)$/, "vehicle")
      .replace(/^(?:investigat\w*|probes?)$/, "probe")
      .replace(/^(?:expands?|expanded|widens?|widened)$/, "expand")
      .replace(/^(?:approved?|approves|approval)$/, "approve")
      .replace(/^(?:boosts?|raises?|hikes?|lifts?|increases?)$/, "raise")
      .replace(/^(?:cuts?|lowers?|slashes?|reduces?)$/, "cut")
      .replace(/^acqui(?:sition|res?|red|ring)$/, "acquire")
      .replace(/s$/, "");
    if (
      term === "ceo" ||
      term === "hint" ||
      term === "eye" ||
      term === "firm" ||
      term === "consider"
    )
      continue;
    terms.add(term);
  }
  const context =
    !legal && !subject ? rewriteContext(text, terms, numbers, row.candidates.length) : undefined;
  return {
    key: issuers + "|" + (context?.key ?? stage + "|" + numbers + "|" + legal),
    context,
    numbers,
    terms,
    at: Date.parse(row.published_at),
    legalAmount: legal && /[$£€]\d/.test(numbers),
    subject,
  };
}

type Signature = ReturnType<typeof fingerprint>;
// A headline without a value must not bridge two conflicting values. Carry
// forward only corroborating facts, without changing the original headline.
function includeDetail(lead: Signature, detail: Signature) {
  if (!lead.context || lead.key !== detail.key) return;
  lead.numbers ||= detail.numbers;
  if (detail.context?.direct) lead.context.direct = true;
}

function sameDevelopment(a: Signature, b: Signature) {
  const distance = Math.abs(a.at - b.at);
  if (distance > 6 * 3600_000) return false;
  if (a.context && b.context) {
    if (distance > a.context.minutes * 60_000) return false;
    if (a.numbers && b.numbers && a.numbers !== b.numbers) return false;
    // A generic award needs the same amount. An unpriced story needs the same method.
    if (a.context.direct === false || b.context.direct === false)
      return !!a.numbers && a.numbers === b.numbers;
    if (a.context.key.startsWith("loss:"))
      return [...a.terms].filter((t) => b.terms.has(t)).length >= 4;
    return true;
  }
  // A specific monetary ruling is often rewritten as a price recap or a question.
  if (a.subject && b.subject && a.subject !== b.subject) return false;
  if (a.legalAmount && distance <= 2 * 3600_000) return true;
  let common = 0;
  for (const word of a.terms) if (b.terms.has(word)) common++;
  const smaller = Math.min(a.terms.size, b.terms.size);
  const larger = Math.max(a.terms.size, b.terms.size);
  if (
    common === 2 &&
    common === smaller &&
    larger <= 3 &&
    distance <= 5 * 60_000 &&
    ["acquire", "startup"].every((t) => a.terms.has(t) && b.terms.has(t))
  )
    return true;
  if (common < 3) return false;
  if (common === smaller && larger <= smaller + 2) return true;
  return common >= 5 && common / larger >= 0.9;
}

// Only compare a bounded number of representatives for the same issuers
// and event. Do this at collection, never per page view.
export function groupStories(rows: Report[]) {
  const groups = new Map<string, { signature: Signature; index: number }[]>();
  // An alternate publisher may syndicate the same article again several hours later.
  const copies = new Map<string, number>();
  const result: Report[] = [];
  for (const report of rows) {
    if (report.source === EDGAR_SOURCE || !report.candidates.length) {
      result.push(report);
      continue;
    }
    const scored = Object.keys(report.scores).length > 0;
    const existing = copies.get(report.id);
    if (!scored && existing !== undefined) {
      result[existing] = withSources(result[existing]!, report);
      continue;
    }
    const signature = fingerprint(report);
    if (signature.context && (!signature.numbers || signature.context.direct === false)) {
      for (const copy of report.also_reported_by ?? [])
        includeDetail(signature, fingerprint({ ...copy, candidates: report.candidates }));
    }
    const bucket = groups.get(signature.key) ?? [];
    const match = scored
      ? undefined
      : bucket.find(
          ({ signature: other, index }) =>
            result[index]!.source.toLowerCase() !== report.source.toLowerCase() &&
            sameDevelopment(signature, other) &&
            !result[index]!.also_reported_by?.some(
              (copy) =>
                copy.source.toLowerCase() === report.source.toLowerCase() &&
                copy.title !== report.title,
            ),
        );
    if (match) {
      const lead = result[match.index]!;
      result[match.index] = withSources(lead, report);
      includeDetail(match.signature, signature);
    } else {
      bucket.unshift({ signature, index: result.length });
      if (bucket.length > 12) bucket.pop();
      groups.set(signature.key, bucket);
      result.push(report);
    }
    const index = match?.index ?? result.length - 1;
    for (const copy of result[index]!.also_reported_by ?? []) copies.set(copy.id, index);
  }
  return result;
}
