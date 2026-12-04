const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright-core");

const base = process.env.GAME_LAUNCH_TEST_URL || "http://127.0.0.1:8766/";
const origin = new URL(base).origin;
const root = path.join(__dirname, "..");
const fixtureDate = new Date("2026-12-03T06:30:00Z");
let server;
let browser;

function entry(id, title, date, platforms, genres = ["Adventure"]) {
  return {
    id, title, platforms, genre: genres, status: "upcoming", release_date: date,
    release_date_precision: "day", release_date_status: "unverified", popularity_score: 90,
    cover_image: `https://images.igdb.com/igdb/image/upload/t_cover_big/${id}.jpg`
  };
}

const games = [
  { ...entry("witchbrook", "Witchbrook", "2026-12-03", ["PC", "Nintendo Switch 2"], ["Indie"]),
    store_links: ["https://store.steampowered.com/app/1234/?tracking=test", "https://invalid.example/game"] },
  ...Array.from({ length: 9 }, (_, i) =>
    entry(`pc-${i}`, `PC forecast ${i + 1}`, "2026-12-03", ["PC"])),
  { ...entry("switch-game", "Switch forecast", "2026-12-03", ["Nintendo Switch 2"]),
    store_links: ["https://store.epicgames.com/p/sample-game"] },
  ...Array.from({ length: 5 }, (_, i) =>
    entry(`later-${i}`, `Later game ${i + 1}`, `2026-12-0${i + 4}`, ["PC"])),
  { ...entry("new-year", "New Year release", "2027-01-01", ["PC", "Nintendo Switch 2"]),
    release_date_status: "confirmed", release_date_platform: "PC",
    platform_releases: [
      { platform: "PC", date: "2027-01-01", precision: "day", confidence: "confirmed" },
      { platform: "Nintendo Switch 2", date: "2027-01-02", precision: "day", confidence: "estimated" },
    ] },
  entry("last-january", "End of January release", "2027-01-31", ["PC"]),
  entry("february", "February release", "2027-02-01", ["PC"]),
  entry("undated", "Undated game", "", ["PC"]),
];

before(async () => {
  if (!process.env.GAME_LAUNCH_TEST_URL) {
    server = spawn(process.env.GAME_LAUNCH_TEST_PYTHON || "python",
      ["-m", "http.server", "8766", "--bind", "127.0.0.1"], { cwd: root, stdio: "ignore" });
    await new Promise((resolve, reject) => {
      server.once("spawn", resolve);
      server.once("error", reject);
    });
  }
  let ready = false;
  for (let attempt = 0; attempt < 30 && !ready; attempt++) {
    try {
      ready = (await fetch(base, { signal: AbortSignal.timeout(1000) })).ok;
    } catch {}
    if (!ready) await delay(150);
  }
  assert.ok(ready, "Game Launch test server did not respond");
  browser = await chromium.launch({ channel: process.env.GAME_LAUNCH_BROWSER_CHANNEL || undefined });
});

after(async () => {
  try {
    await browser?.close();
  } finally {
    server?.kill();
  }
});

const environments = [
  { name: "desktop", viewport: { width: 1440, height: 960 }, reducedMotion: "no-preference" },
  { name: "phone", viewport: { width: 390, height: 844 }, reducedMotion: "reduce" },
];

for (const { name, viewport, reducedMotion } of environments) {
  test(`${name}: Radar, Calendar filters, shareable catalogue, details, and Watchlist Undo`, { timeout: 30000 }, async () => {
    const context = await browser.newContext({ viewport, reducedMotion, timezoneId: "Asia/Kolkata" });
    try {
      await context.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith("/data/games.json") && url.origin === origin) {
          return route.fulfill({ json: { metadata: { last_updated: fixtureDate.toISOString() }, games } });
        }
        if (url.hostname === "images.igdb.com") {
          return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="264" height="374"><rect width="264" height="374" fill="#244364"/></svg>' });
        }
        return url.origin === origin ? route.continue() : route.abort();
      });

      const page = await context.newPage();
      await page.clock.setFixedTime(fixtureDate);
      await page.goto(base);
      const radar = page.locator(".radar-card");
      await radar.nth(5).waitFor();
      assert.equal(await radar.count(), 6);
      assert.equal(await radar.first().locator(".radar-confidence").textContent(), "11 unverified");
      const layout = await page.evaluate(() => {
        const cards = [...document.querySelectorAll(".radar-card")];
        const headline = document.querySelector(".welcome-section").getBoundingClientRect();
        const stats = document.querySelector(".stats-grid").getBoundingClientRect();
        return { singleRow: new Set(cards.map(card => Math.round(card.getBoundingClientRect().top))).size === 1,
          right: stats.left >= headline.right, below: stats.top >= headline.bottom };
      });
      assert.equal(layout.singleRow, true);
      assert.equal(name === "desktop" ? layout.right : layout.below, true);
      await page.locator('a[href="#expected-next-month"]').press("Enter");
      await page.waitForURL("**/#expected-next-month");
      assert.equal(await page.getByRole("heading", { name: "Release date TBA", exact: true }).count(), 0);
      assert.equal(await page.getByRole("heading", { name: "Upcoming Releases", exact: true }).count(), 0);
      assert.equal(await page.locator("#monthlyGames").textContent(), "16");
      assert.equal(await page.locator("#nextMonthGames").textContent(), "2");
      assert.equal(await page.locator('a[href="#expected-next-month"]').count(), 1);
      assert.equal(await page.locator("#expected-next-month [data-detail]").count(), 2);
      assert.equal(await page.getByRole("heading", { name: "Expected this week", exact: true }).count(), 0);
      assert.equal(await radar.first().locator("img").getAttribute("fetchpriority"), "high");
      assert.equal(await radar.nth(5).locator("img").getAttribute("loading"), "lazy");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
      assert.equal(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches), reducedMotion === "reduce");
      const backgroundAnimation = await page.evaluate(() => getComputedStyle(document.body, "::before").animationName);
      assert.equal(backgroundAnimation, reducedMotion === "reduce" ? "none" : "blueprint-ambient-drift");

      await radar.first().press("Enter");
      const radarDetails = page.getByRole("dialog", { name: "Witchbrook" });
      await radarDetails.waitFor();
      assert.equal(new URL(page.url()).pathname, "/");
      const availability = radarDetails.getByRole("region", { name: "Where to get it" });
      assert.equal(await availability.getByRole("link", { name: "Steam" }).getAttribute("href"), "https://store.steampowered.com/app/1234/");
      await page.keyboard.press("Escape");
      await radarDetails.waitFor({ state: "hidden" });
      assert.equal(await radar.first().evaluate(card => card === document.activeElement), true);
      assert.equal(await page.getByRole("link", { name: /View Calendar agenda for/ }).count(), 0);
      await page.goto(new URL("pages/calendar.html?date=2026-12-03&unverified=1#agendaDate", base).href);
      const platform = page.getByRole("combobox", { name: "Agenda platform" });
      await platform.waitFor();
      assert.equal(new URL(page.url()).searchParams.get("date"), "2026-12-03");
      assert.ok(await page.getByRole("checkbox", { name: "Include unverified dates" }).isChecked());
      assert.equal(await page.locator(".agenda-total").textContent(), "11 releases");
      assert.match(await page.locator(".calendar-cover img").first().getAttribute("src"), /t_cover_small\//);
      await page.getByRole("button", { name: "Show more (8 of 11)" }).click();
      assert.equal(await page.locator("#calendarList article").count(), 11);
      await platform.selectOption("Nintendo Switch 2");
      assert.equal(await page.locator(".agenda-total").textContent(), "2 of 11 releases");
      await page.reload();
      await platform.waitFor();
      assert.equal(await platform.inputValue(), "Nintendo Switch 2");

      await page.goto(base);
      const search = page.getByRole("combobox", { name: "Search games" });
      await search.fill("witchbrook");
      await page.getByRole("option", { name: /Witchbrook/ }).waitFor();
      await search.press("ArrowDown");
      await search.press("Enter");
      const quickDetails = page.getByRole("dialog", { name: "Witchbrook" });
      await quickDetails.waitFor();
      assert.equal(await quickDetails.getByRole("link", { name: "Steam" }).getAttribute("href"), "https://store.steampowered.com/app/1234/");
      assert.equal(await quickDetails.getByRole("link").count(), 1);
      await quickDetails.getByRole("button", { name: "Add to Watchlist" }).click();
      await quickDetails.getByRole("button", { name: "Remove from Watchlist" }).click();
      await page.keyboard.press("Escape");
      await quickDetails.waitFor({ state: "hidden" });
      await search.press("Enter");
      await page.waitForURL("**/upcoming.html?q=witchbrook");
      await page.locator("#gameGrid h3").first().waitFor();
      assert.equal(await page.locator("#gameGrid h3").first().textContent(), "Witchbrook");

      await page.goto(base);
      assert.equal(await page.getByRole("heading", { name: "Browse by store" }).count(), 0);
      await page.goto(new URL("pages/upcoming.html?store=Epic+Games+Store", base).href);
      const store = page.getByRole("combobox", { name: "Filter by store" });
      await store.waitFor();
      assert.equal(await store.inputValue(), "Epic Games Store");
      assert.equal(await page.locator("#gameGrid h3").first().textContent(), "Switch forecast");
      await page.getByRole("button", { name: "Clear store: Epic Games Store" }).click();
      assert.equal(new URL(page.url()).searchParams.has("store"), false);

      await page.goto(base);
      await page.locator("#expected-next-month").getByRole("link", { name: /View all/ }).click();
      await page.getByRole("heading", { name: "January 2027 releases" }).waitFor();
      assert.equal(await page.locator(".agenda-total").textContent(), "2 releases");
      await page.getByRole("combobox", { name: "Agenda platform" }).selectOption("Nintendo Switch 2");
      assert.equal(await page.locator(".calendar-release-info time").first().getAttribute("datetime"), "2027-01-02");

      await page.goto(new URL("pages/upcoming.html?confidence=confirmed&platform=PC", base).href);
      await page.getByRole("combobox", { name: "Release date confidence" }).waitFor();
      assert.equal(await page.locator("#gameGrid h3").first().textContent(), "New Year release");
      await page.getByRole("combobox", { name: "Filter by platform" }).selectOption("Nintendo Switch 2");
      await page.getByText("No matching games found.", { exact: false }).waitFor();

      await page.goto(new URL("pages/upcoming.html?view=list&platform=Nintendo+Switch+2&genre=Indie&sort=title&q=witchbrook", base).href);
      const filtered = page.locator(".catalogue-list .game-card");
      await filtered.first().waitFor();
      assert.equal(await filtered.count(), 1);
      assert.equal(await filtered.locator("img").count(), 0);
      await filtered.getByRole("button", { name: "Witchbrook", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Witchbrook" });
      await dialog.waitFor();
      const centered = await dialog.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return Math.abs(rect.left + rect.right - document.documentElement.clientWidth) < 2 &&
          Math.abs(rect.top + rect.bottom - innerHeight) < 2;
      });
      assert.ok(centered);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await page.evaluate(() => document.activeElement.textContent), "Witchbrook");

      await filtered.getByRole("button", { name: "Add to watchlist: Witchbrook" }).click();
      await page.getByRole("link", { name: "Watchlist", exact: true }).click();
      const remove = page.getByRole("button", { name: "Remove from watchlist: Witchbrook" });
      await remove.waitFor();
      await remove.click();
      await remove.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Undo", exact: true }).click();
      await remove.waitFor();
    } finally {
      await context.close();
    }
  });
}
