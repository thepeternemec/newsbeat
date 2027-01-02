import { test, expect } from "@playwright/test";

test("the public playground matches locally and explains simulated news signals", async ({
  page,
  baseURL,
}) => {
  const unexpected: string[] = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL!).origin || url.pathname.startsWith("/api/")) {
      unexpected.push(url.toString());
      return route.abort();
    }
    return route.continue();
  });
  await page.goto("/playground");
  const matches = page.getByRole("status", { name: "Company matches" });
  const choose = (headline: string) =>
    page
      .getByRole("button")
      .filter({ has: page.getByText(headline, { exact: true }) })
      .click();
  await choose("Apple raises guidance after strong iPhone sales");
  await expect(matches).toContainText("AAPL");
  await choose("Apple juice maker raises guidance after strong sales");
  await expect(matches).toHaveText("No company match");
  await choose("Microsoft and NVIDIA expand cloud partnership");
  await expect(matches).toContainText("MSFT");
  await expect(matches).toContainText("NVDA");
  const input = page.getByRole("textbox", { name: /Headline/ });
  await input.fill("   ");
  const run = page.getByRole("button", { name: "Match headline" });
  await expect(run).toBeDisabled();
  await expect(matches).not.toContainText("MSFT");
  await input.fill("Ford recalls trucks after a safety review");
  await run.press("Enter");
  await expect(matches).toContainText("F · Ford");
  const signal = page.getByRole("status", { name: "Signal explanation" });
  await expect(signal).toContainText("Early watch");
  for (const [label, expected, scenario] of [
    ["Spike and reversal", "earlier 1% move", "reversal"],
    ["Price drop", "Market move", "move"],
    ["Missing baseline", "can’t measure", "missing"],
    ["Repeat news", "novelty", "repeat"],
    ["Quiet price", "Early watch", "quiet"],
  ]) {
    await page.getByRole("button", { name: new RegExp(label) }).click();
    await expect(signal).toContainText(expected);
    await expect(signal.locator("code")).toHaveText("npm run demo -- --scenario " + scenario);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
  await expect(page.getByRole("link", { name: /Report a mismatch/ })).toHaveAttribute(
    "href",
    "https://github.com/thepeternemec/newsbeat/issues/new?template=headline_example.yml",
  );
  await expect(page.getByRole("link", { name: /Add a test/ })).toHaveAttribute(
    "href",
    "https://github.com/thepeternemec/newsbeat/edit/main/examples/headlines.json",
  );
  expect(unexpected).toEqual([]);
});

test("contributors can copy an offline test or a mismatch without sending draft text", async ({
  page,
  baseURL,
}) => {
  const unexpected: string[] = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL!).origin || url.pathname.startsWith("/api/")) {
      unexpected.push(url.toString());
      return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value: string) => {
          document.body.dataset.copied = value;
        },
      },
    });
  });
  await page.goto("/playground");
  const input = page.getByRole("textbox", { name: /Headline/ });
  const match = page.getByRole("button", { name: "Match headline" });
  const headline = 'NVIDIA and Microsoft extend the "Cloud" deal';
  await input.fill("  " + headline + "  ");
  await match.click();
  const expected = page.getByRole("textbox", { name: "Expected tickers" });
  await expect(expected).toBeVisible({ timeout: 1500 });
  await expected.fill("nvda, msft");
  await page.getByRole("button", { name: "Copy test" }).click();
  const clipboard = () => page.locator("body").getAttribute("data-copied");
  expect(JSON.parse((await clipboard())!)).toEqual({ headline, expected: ["NVDA", "MSFT"] });
  await expected.fill("MSFT");
  const report = page.getByRole("button", { name: "Copy report" });
  await report.click();
  expect(await clipboard()).toContain(headline);
  expect(await clipboard()).toContain("Expected tickers\nMSFT\n");
  expect(await clipboard()).toContain("Observed tickers\nMSFT, NVDA");
  await expect(page.getByRole("button", { name: "Copy test" })).toHaveCount(0);
  expect(
    await page
      .locator("a")
      .evaluateAll((anchors) => anchors.every((a) => !decodeURI(a.href).includes("Cloud"))),
  ).toBe(true);
  await input.fill("Apple pie maker opens a new kitchen next month");
  await expect(report).toHaveCount(0);
  await match.click();
  await expect(expected).toHaveValue("");
  await page.getByRole("button", { name: "No stock", exact: true }).click();
  await page.getByRole("button", { name: "Copy test" }).click();
  expect(JSON.parse((await clipboard())!).expected).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(unexpected).toEqual([]);
});

test("case builder rejects duplicates and unknown tickers and keeps a manual copy path", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", { value: undefined }),
  );
  await page.goto("/playground");
  const input = page.getByRole("textbox", { name: /Headline/ });
  const match = page.getByRole("button", { name: "Match headline" });
  await input.fill("  APPLE raises guidance after strong iPhone sales  ");
  await match.click();
  await expect(page.getByText(/Already in the examples/i)).toBeVisible({ timeout: 1500 });
  await expect(page.getByRole("button", { name: "Copy test" })).toHaveCount(0);
  await input.fill("Ford recalls trucks after a safety review");
  await match.click();
  const expected = page.getByRole("textbox", { name: "Expected tickers" });
  for (const entry of ["XYZXYZXYZ", "F, f", "F, AAPL, TSLA, NVDA, MSFT"]) {
    await expected.fill(entry);
    await expect(page.getByRole("button", { name: /Copy (report|test)/ })).toHaveCount(0);
    await expect(page.getByRole("status", { name: "Test result" })).toContainText(
      /unknown|once|four/i,
    );
  }
  await expected.fill("F");
  await page.getByRole("button", { name: "Copy test" }).click();
  await expect(page.getByText(/select the text/i)).toBeVisible();
  expect(
    JSON.parse(await page.getByRole("textbox", { name: "Test JSON" }).inputValue()).expected,
  ).toEqual(["F"]);
});
