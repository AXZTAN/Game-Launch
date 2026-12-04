function hasReleaseListing(game) {
  return !["cancelled", "excluded"].includes(game.status);
}

function releaseDatePassed(game) {
  return game.release_date_precision === "day" && Boolean(game.release_date) &&
    game.release_date < dateKey(new Date());
}

function isUpcoming(game) {
  return hasReleaseListing(game) && game.status !== "released" && !releaseDatePassed(game);
}

function releaseStatusLabel(game) {
  if (game.status === "released") return "Released";
  if (game.status === "cancelled") return "Cancelled";
  if (game.status === "excluded") return "Unavailable";
  return releaseDatePassed(game) ? "Release date passed" : "Upcoming";
}

const DATA_URL = window.location.pathname.includes("/pages/")
  ? "../data/games.json"
  : "data/games.json";

let games = [];
let visibleCount = 24;
const platformName = p => p === "PC (Microsoft Windows)" ? "PC" : p;
function dateConfidence(game) {
  if (!game.release_date) return "";
  if (game.release_date_precision !== "day") return "Approximate";
  if (game.release_date_status === "confirmed") return "Confirmed";
  if (game.release_date_status === "estimated") return "Estimated";
  return "Unverified";
}

function gameDate(game) {
  const confidence = dateConfidence(game);
  if (!confidence) return "Release date to be announced";
  const date = confidence === "Approximate"
    ? game.release_date_label || "Release window"
    : formatDate(game.release_date);
  return `${date} (${confidence.toLowerCase()})`;
}

function platformRelease(game, platform) {
  if (!platform || platform === "all") return game;
  const record = game.platform_releases?.find(item => platformName(item.platform) === platform);
  if (record) return { ...game, release_date: record.date, release_date_precision: record.precision,
    release_date_status: record.confidence, release_date_label: record.label, release_date_platform: platform };
  const scope = game.release_date_platform;
  if (game.platform_releases?.length || (typeof scope === "string" && scope && !scope.split(/,| and /).map(item => item.trim()).includes(platform))) {
    return { ...game, release_date: "", release_date_status: "unverified", release_date_platform: "" };
  }
  return game;
}

function countdown(g) {
 if (g.release_date_precision !== "day" || g.release_date_status !== "confirmed" || !g.release_date) return "";
 const days = Math.ceil((new Date(g.release_date + "T00:00:00") - new Date()) / 86400000);
 return days > 0 ? `${days} days remaining` : "";
}

function loadWatchlist() {
  try {
    const stored = JSON.parse(
      localStorage.getItem("gameLaunchWatchlist") || "[]"
    );
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

let watchlist = loadWatchlist();

const page = document.body.dataset.page || "home";

const gameGrid = document.getElementById("gameGrid");
const gameSearch = document.getElementById("gameSearch");
const globalSearch = document.getElementById("globalSearch");
const platformFilter = document.getElementById("platformFilter");
const sortFilter =
  document.getElementById("sortFilter") ||
  document.getElementById("sortSelect");

const pageParams = new URLSearchParams(location.search);
const catalogueControls = document.getElementById("catalogueControls");
let catalogueView;
let storeFilter;
let confidenceFilter;

const emptyState = document.getElementById("emptyState");

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function formatDate(dateString) {
  if (!dateString) return "Release date unconfirmed";

  const date = new Date(dateString + "T12:00:00");

  if (Number.isNaN(date.getTime())) {
    return "Release date unconfirmed";
  }

  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function getSearchTerm() {
  return (
    globalSearch?.value ||
    gameSearch?.value ||
    ""
  ).trim().toLowerCase();
}

function getFilteredGames() {
  const searchTerm = getSearchTerm();
  const selectedPlatform = platformFilter?.value || "all";
  const sorting = sortFilter?.value || "popular";
  const selectedStore = storeFilter?.value || "";

  let filtered = games.filter(game => {
    const searchableText = [
      game.title,
      ...(game.genre || []),
      ...(game.platforms || []),
      game.developer,
      game.publisher
    ].join(" ").toLowerCase();

    const matchesSearch = searchableText.includes(searchTerm);

    const matchesPlatform =
      selectedPlatform === "all" ||
      (game.platforms || []).includes(selectedPlatform);

    const isNotReleased = isUpcoming(game);

    const matchesPage =
      page === "watchlist"
        ? watchlist.includes(game.id)
        : isNotReleased;

    const matchesStore = !selectedStore || officialStores(game).some(([store]) => store === selectedStore);
    const matchesConfidence = !confidenceFilter?.value || dateConfidence(platformRelease(game, selectedPlatform)) === "Confirmed";
    return matchesSearch && matchesPlatform && matchesPage && matchesStore && matchesConfidence && (!genreFilter || genreFilter.value === "all" || (game.genre || []).includes(genreFilter.value));
  });

  if (sorting === "popular") {
    filtered.sort((a, b) => {
      const scoreA = Number.isFinite(a.popularity_score)
        ? a.popularity_score
        : -1;

      const scoreB = Number.isFinite(b.popularity_score)
        ? b.popularity_score
        : -1;

      return scoreB - scoreA;
    });
  } else if (sorting === "date") {
    filtered.sort((a, b) => {
      const aDate = platformRelease(a, selectedPlatform).release_date || "9999";
      const bDate = platformRelease(b, selectedPlatform).release_date || "9999";
      return aDate.localeCompare(bDate);
    });
  } else if (sorting === "title" || sorting === "name") {
    filtered.sort((a, b) =>
      a.title.localeCompare(b.title)
    );
  }

  return filtered;
}

function gameCoverFallback(title) {
  return `<span class="game-art-placeholder"><span>${escapeHTML(title)}</span></span>`;
}

const filterSummary = catalogueControls ? document.createElement("div") : null;
if (filterSummary) {
  filterSummary.className = "catalogue-summary";
  catalogueControls.after(filterSummary);
  filterSummary.addEventListener("click", event => {
    const action = event.target.closest("[data-clear-filter]")?.dataset.clearFilter;
    if (!action) return;
    const fields = { search: globalSearch, platform: platformFilter, genre: genreFilter, store: storeFilter, confidence: confidenceFilter, sort: sortFilter };
    const selected = action === "all" ? Object.values(fields) : [fields[action]];
    for (const field of selected) {
      if (!field) continue;
      if (field === globalSearch) {
        globalSearch.value = "";
        if (gameSearch) gameSearch.value = "";
      } else {
        field.selectedIndex = 0;
      }
    }
    resetRender();
    (action === "all" ? platformFilter : fields[action])?.focus({ preventScroll: true });
  });
}

function renderFilterSummary(count) {
  if (!filterSummary) return;
  const active = [];
  const query = globalSearch?.value.trim();
  if (query) active.push(["search", query]);
  for (const [name, field] of [["platform", platformFilter], ["genre", genreFilter], ["store", storeFilter], ["confidence", confidenceFilter], ["sort", sortFilter]]) {
    if (field?.selectedIndex > 0) active.push([name, field.selectedOptions[0].textContent]);
  }
  filterSummary.innerHTML = `<span class="catalogue-count" role="status">${count.toLocaleString()} ${count === 1 ? "game" : "games"}</span>
    ${active.map(([name, label]) => `<button type="button" class="filter-chip" data-clear-filter="${name}" aria-label="Clear ${name}: ${escapeHTML(label)}">${escapeHTML(label)} <span aria-hidden="true">×</span></button>`).join("")}
    ${active.length ? '<button type="button" class="detail-link clear-filters" data-clear-filter="all">Clear all</button>' : ""}`;
}

function renderGames() {
  if (!gameGrid) return;

  const listView = catalogueView?.value === "list";
  gameGrid.classList.toggle("catalogue-list", listView);
  const filteredGames = getFilteredGames();
  renderFilterSummary(filteredGames.length);

  if (filteredGames.length === 0) {
    gameGrid.innerHTML = "";

    if (emptyState) {
      emptyState.hidden = false;
      emptyState.textContent =
        page === "watchlist"
          ? "Your watchlist is empty. Explore upcoming games and save the ones you're interested in."
          : "No matching games found. Try changing your search or filters.";
    } else {
      gameGrid.innerHTML = `
        <div class="empty-state">
          No matching games found. Try changing your search or filters.
        </div>
      `;
    }

    return;
  }

  if (emptyState) {
    emptyState.hidden = true;
  }

  gameGrid.innerHTML = filteredGames.slice(0, visibleCount).map(game => {
    const saved = watchlist.includes(game.id);
    const title = escapeHTML(game.title);
    const genres = (game.genre || []).map(escapeHTML).join(" · ");
    const platforms = (game.platforms || []).map(escapeHTML).join(" · ");
    const releaseType = escapeHTML(game.release_type || "Game");

    const art = listView ? "" : cover(game);

    const score = Number.isFinite(game.popularity_score)
      ? `Popularity: ${escapeHTML(game.popularity_score)}`
      : "Not yet ranked";

    const statusLabel = releaseStatusLabel(game);

    return `
      <article class="game-card">
        ${listView ? "" : `<button class="game-art art-button" data-detail="${escapeHTML(game.id)}" aria-label="View ${title}">${art}</button>`}

        <div class="game-info">
          <h3><button class="detail-link" data-detail="${escapeHTML(game.id)}">${title}</button></h3>
          <div class="game-date">${escapeHTML(gameDate(platformRelease(game, platformFilter?.value)))}</div>
          <div class="game-platforms">
            ${platforms || "Platforms TBA"}
            ${saved && countdown(game) ? `<p>${countdown(game)}</p>` : ""}
          </div>
          <div class="game-meta">
            <span class="game-tag${isUpcoming(game) ? " upcoming" : ""}">${statusLabel}</span>
            <span class="game-tag">${releaseType}</span>
            <span class="game-tag">${genres || "Genre TBA"}</span>
          </div>

          <div class="game-actions">
            <button
              class="watch-button ${saved ? "saved" : ""}"
              data-watch="${escapeHTML(game.id)}"
              aria-label="${saved ? "Remove from" : "Add to"} watchlist: ${title}"
            >
              ${page === "watchlist" && saved ? "Remove" : saved ? "✓ Saved" : "+ Watchlist"}
            </button>

            <span class="game-score">${score}</span>
          </div>
        </div>
      </article>
    `;
  }).join("");
  if (filteredGames.length > visibleCount) gameGrid.insertAdjacentHTML("beforeend", `<button class="load-more" data-more>Show more (${visibleCount} of ${filteredGames.length})</button>`);
}

function getExpectedReleaseGroups(upcomingGames, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysUntilMonday = 7 - (today.getDay() + 6) % 7;
  const nextWeek = new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysUntilMonday);
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const monthAfterNext = new Date(today.getFullYear(), today.getMonth() + 2, 1);
  const weekly = [];
  const monthly = [];
  const followingMonth = [];

  for (const game of upcomingGames) {
    if (game.release_date_precision !== "day" || !game.release_date) continue;
    const date = new Date(game.release_date + "T00:00:00");
    if (!(date >= today)) continue;
    if (date < nextWeek) weekly.push(game);
    if (date < nextMonth) monthly.push(game);
    else if (date < monthAfterNext) followingMonth.push(game);
  }

  return { weekly, monthly, followingMonth, today, nextMonth, monthAfterNext };
}

function updateStatistics() {
  const total = document.getElementById("totalGames");
  const upcoming = document.getElementById("upcomingGames");
  const nextMonth = document.getElementById("nextMonthGames");
  const monthly = document.getElementById("monthlyGames");
  const saved = document.getElementById("watchlistCount");

  const upcomingGames = games.filter(game =>
    isUpcoming(game)
  );

  const expected = getExpectedReleaseGroups(upcomingGames);

  if (total) total.textContent = games.length;
  if (upcoming) upcoming.textContent = upcomingGames.length;
  if (nextMonth) nextMonth.textContent = expected.followingMonth.length;
  if (monthly) monthly.textContent = expected.monthly.length;
  if (saved) saved.textContent = watchlist.length;
}

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const coverSizes = {
  catalogue: "(max-width: 700px) 46vw, (max-width: 1000px) 23vw, (max-width: 1250px) 19vw, (min-width: 1500px) 13vw, 15vw",
  radar: "(max-width: 940px) 176px, 15vw",
  details: "(max-width: 560px) 90px, 120px",
  agenda: "42px"
};

function cover(game, context = "catalogue", priority = "lazy") {
  const original = game.cover_image;
  if (typeof original !== "string" || !/^https?:\/\//i.test(original)) {
    return gameCoverFallback(game.title);
  }

  const igdbCover = /^https:\/\/images\.igdb\.com\/igdb\/image\/upload\/t_cover_(?:small|big)(?:_2x)?\//i;
  let url = original;
  let responsive = "";
  if (igdbCover.test(original)) {
    const coverAt = size => original.replace(igdbCover, `https://images.igdb.com/igdb/image/upload/t_${size}/`);
    const variants = {
      agenda: [["cover_small", 90]],
      catalogue: [["cover_small_2x", 180], ["cover_big", 264], ["cover_big_2x", 528]],
      radar: [["cover_big", 264], ["cover_big_2x", 528]],
      details: [["cover_small_2x", 180], ["cover_big", 264]]
    }[context];
    url = coverAt(variants[0][0]);
    if (variants.length > 1) {
      responsive = ` srcset="${variants.map(([size, width]) => `${escapeHTML(coverAt(size))} ${width}w`).join(", ")}" sizes="${coverSizes[context]}"`;
    }
  }
  const loading = priority === "lazy" ? 'loading="lazy"' : 'loading="eager"';
  const fetchPriority = priority === "high" ? ' fetchpriority="high"' : "";
  return `<img src="${escapeHTML(url)}"${responsive} alt="${escapeHTML(game.title)}"
    width="264" height="374" ${loading}${fetchPriority} decoding="async">`;
}

function calendarDayLink(date, releases) {
  const params = new URLSearchParams({ date });
  if (releases.some(game => dateConfidence(game) === "Unverified")) params.set("unverified", "1");
  return `pages/calendar.html?${params.toString()}#agendaDate`;
}

function groupReleaseConfidence(releases) {
  const groups = { confirmed: [], estimated: [], unverified: [] };
  for (const game of releases) groups[dateConfidence(game).toLowerCase()].push(game);
  return groups;
}

function renderReleaseRadar(upcoming) {
  const root = document.getElementById("releaseRadar");
  if (!root) return;
  const today = dateKey(new Date());
  const dated = upcoming.filter(game => game.release_date_precision === "day" &&
    game.release_date && game.release_date >= today);
  dated.sort((a, b) => a.release_date.localeCompare(b.release_date));
  const days = [...releasesByDay(dated)].slice(0, 6);
  if (!days.length) {
    root.innerHTML = '<p class="empty-state">No upcoming releases have a specific date yet.</p>';
    return;
  }
  const weekdayMonth = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short" });
  const dayNumber = new Intl.DateTimeFormat(undefined, { day: "numeric" });
  root.innerHTML = days.map(([date, releases], index) => {
    const gameWithArt = releases.find(game => typeof game.cover_image === "string" && /^https?:\/\//i.test(game.cover_image));
    const game = gameWithArt || releases[0];
    const day = new Date(date + "T12:00:00");
    const breakdown = Object.entries(groupReleaseConfidence(releases))
      .filter(([, items]) => items.length)
      .map(([confidence, items]) => `<span data-confidence="${confidence}">${items.length} ${confidence}</span>`).join("");
    return `<article class="radar-tile">
      <button type="button" class="radar-card" data-detail="${escapeHTML(game.id)}" aria-label="View details for ${escapeHTML(game.title)}">
        <span class="radar-art" aria-hidden="true">${cover(game, "radar", index === 0 ? "high" : index === 1 ? "eager" : "lazy")}</span>
        <span class="radar-card-content">
          <time datetime="${escapeHTML(date)}">
            <strong>${escapeHTML(dayNumber.format(day))}</strong>
            <span>${escapeHTML(weekdayMonth.format(day))}</span>
          </time>
          <span>
            <strong class="radar-title">${escapeHTML(game.title)}</strong>
            <span class="radar-confidence">${breakdown}</span>
          </span>
        </span>
      </button>
    </article>`;
  }).join("");
}

function groupUpcomingStores() {
  const grouped = new Map();
  for (const game of games.filter(isUpcoming)) {
    for (const [store] of officialStores(game)) {
      if (!grouped.has(store)) grouped.set(store, []);
      grouped.get(store).push(game);
    }
  }
  return [...grouped].sort(([a], [b]) => a.localeCompare(b));
}

function renderDiscovery() {
  const root = document.getElementById("discoveryRows");
  if (!root) return;

  const ranked = games.filter(isUpcoming)
    .sort((a, b) => (b.popularity_score ?? -1) - (a.popularity_score ?? -1));
  renderReleaseRadar(ranked);
  const expected = getExpectedReleaseGroups(ranked);
  const byReleaseDate = (a, b) => a.release_date.localeCompare(b.release_date);
  const rangeFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
  const dateRange = (start, end) => rangeFormat.formatRange(start, new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1));
  const timeline = [...releasesByDay(expected.weekly.sort(byReleaseDate))].slice(0, 4);
  const timelineMarkup = timeline.length ? `<section class="discovery-section launch-timeline" aria-labelledby="timelineHeading">
    <div class="section-heading"><h2 id="timelineHeading">Next release dates</h2></div>
    <div class="timeline-days">${timeline.map(([date, releases]) => `<div class="timeline-day">
      <h3><a href="${calendarDayLink(date, releases)}">${escapeHTML(formatDate(date))}</a></h3>
      <ul>${releases.slice(0, 2).map(game => `<li>
        <button type="button" class="detail-link" data-detail="${escapeHTML(game.id)}">${escapeHTML(game.title)}</button>
        <span>${dateConfidence(game)}</span>
      </li>`).join("")}</ul>
      ${releases.length > 2 ? `<p><a href="${calendarDayLink(date, releases)}" aria-label="See all ${releases.length} releases on ${escapeHTML(formatDate(date))}">+${releases.length - 2} more</a></p>` : ""}
    </div>`).join("")}</div>
  </section>` : "";
  const groups = [
    ["Most anticipated", ranked, "popular"],
    ["Expected this month", expected.monthly.sort(byReleaseDate), null,
      "No upcoming games have a specific release date for the rest of this month.", "expected-this-month",
      dateRange(expected.today, expected.nextMonth), dateKey(expected.today)],
    ["Expected next month", expected.followingMonth.sort(byReleaseDate), null,
      "No upcoming games have a specific release date next month.", "expected-next-month",
      dateRange(expected.nextMonth, expected.monthAfterNext), dateKey(expected.nextMonth)],
    ["Upcoming indie", ranked.filter(game =>
      (game.genre || []).includes("Indie") || game.release_type === "Indie"), "upcoming"]
  ];

  root.innerHTML = timelineMarkup + groups.map(([title, items, pageName, emptyMessage, id, dateRange, monthStart]) => {
    if (!items.length && !emptyMessage) return "";
    const content = items.length
      ? `<div class="discovery-track" tabindex="0" aria-label="${title}">${items.slice(0, 12).map(game => `
          <button class="discovery-card" data-detail="${escapeHTML(game.id)}">
            <div class="game-art">${cover(game)}</div>
            <strong>${escapeHTML(game.title)}</strong>
            <small>${escapeHTML(gameDate(game))}</small>
          </button>`).join("")}</div>`
      : `<p class="game-date">${emptyMessage}</p>`;
    return `<section class="discovery-section"${id ? ` id="${id}" tabindex="-1"` : ""}>
      <div class="section-heading">
        <div>
          <h2>${title}</h2>
          ${dateRange ? `<p class="forecast-range">${escapeHTML(dateRange)}</p>` : ""}
        </div>
        ${monthStart ? `<a class="text-link" href="pages/calendar.html?date=${monthStart}&amp;view=month#agendaDate">View all &rarr;</a>`
          : pageName ? `<a class="text-link" href="pages/${pageName}.html">Explore &rarr;</a>` : ""}
      </div>
      ${content}
    </section>`;
  }).join("");
}
document.addEventListener("click", event => {
  if (event.target.closest("#gameGrid")) return;
  const detail = event.target.closest("[data-detail]");
  if (detail) showDetails(detail.dataset.detail);

});
let catalogueUpdated;
const activityKey = "gameLaunchWatchlistActivity";

const watchlistLink = document.querySelector('.launch-nav a[href$="watchlist.html"]');

function readWatchlistActivity() {
  try {
    const stored = JSON.parse(localStorage.getItem(activityKey) || "null");
    if (stored?.snapshots && Array.isArray(stored.entries)) return stored;
  } catch {}
  return { snapshots: {}, entries: [] };
}

function updateWatchlistBadge(entries = readWatchlistActivity().entries) {
  if (!watchlistLink) return;
  const unread = entries.filter(entry => !entry.seen && watchlist.includes(entry.id)).length;
  watchlistLink.classList.toggle("has-unread", unread > 0);
  if (unread) watchlistLink.setAttribute("aria-label", `Watchlist, ${unread} unread ${unread === 1 ? "update" : "updates"}`);
  else watchlistLink.removeAttribute("aria-label");
}

updateWatchlistBadge();

function updateWatchlistActivity() {
  const previous = readWatchlistActivity();
  const snapshots = {};
  const entries = [];
  const savedGames = new Set(watchlist);
  for (const game of games) {
    if (!savedGames.has(game.id)) continue;
    const old = previous.snapshots[game.id];
    const current = { status: game.status, date: game.release_date || "", dateText: gameDate(game) };
    snapshots[game.id] = current;
    if (!old) continue;
    if (current.status === "released" && old.status !== "released") {
      entries.push({ id: game.id, title: game.title, label: "Released", detail: current.dateText });
    } else if (current.date && !old.date) {
      entries.push({ id: game.id, title: game.title, label: "Date added", detail: current.dateText });
    } else if (current.date && current.date !== old.date) {
      entries.push({ id: game.id, title: game.title, label: "Date moved", detail: current.dateText, old: old.dateText });
    }
  }
  const activity = [...entries, ...previous.entries].slice(0, 20);
  if (page === "watchlist") {
    for (const entry of activity) {
      if (savedGames.has(entry.id)) entry.seen = true;
    }
  }
  localStorage.setItem(activityKey, JSON.stringify({ snapshots, entries: activity }));
  updateWatchlistBadge(activity);

  const section = document.getElementById("watchlistActivity");
  if (!section) return;
  const visibleActivity = activity.filter(entry => savedGames.has(entry.id));
  section.hidden = !watchlist.length;
  section.querySelector("p").hidden = visibleActivity.length > 0;
  section.querySelector("ul").innerHTML = visibleActivity.map(entry => `<li>
    <strong>${escapeHTML(entry.title)}</strong>
    <span class="activity-label">${escapeHTML(entry.label)}</span>
    <span>${entry.old ? `<s>${escapeHTML(entry.old)}</s> → ` : ""}${escapeHTML(entry.detail)}</span>
  </li>`).join("");
}

function animateWatchlistUpdate(change) {
  if (page !== "watchlist" || reducedMotion.matches || !gameGrid) {
    change();
    return;
  }
  const cardPositions = () => [...gameGrid.querySelectorAll(".game-card")].map(card => [
    card.querySelector("[data-watch]").dataset.watch, card
  ]);
  const before = new Map(cardPositions().map(([id, card]) => [id, card.getBoundingClientRect()]));
  change();
  for (const [id, card] of cardPositions()) {
    const from = before.get(id);
    const to = card.getBoundingClientRect();
    const x = from ? from.left - to.left : 0;
    const y = from ? from.top - to.top : 12;
    if (!x && !y) continue;
    card.animate([{ translate: `${x}px ${y}px`, opacity: from ? 1 : .45 }, { translate: "0 0", opacity: 1 }], {
      duration: 220, easing: "cubic-bezier(.2,.65,.25,1)"
    });
  }
}

function saveWatchlist() {
  localStorage.setItem(
    "gameLaunchWatchlist",
    JSON.stringify(watchlist)
  );

  updateStatistics();
  updateWatchlistActivity();
}

function toggleWatchlist(gameId) {
  if (watchlist.includes(gameId)) {
    watchlist = watchlist.filter(id => id !== gameId);
  } else {
    watchlist.push(gameId);
  }

  saveWatchlist();
  renderGames();
}

const watchlistMessage = document.getElementById("watchlistMessage");
const undoWatchlist = document.getElementById("undoWatchlist");
let undoRemoval;
let undoTimeout;

function clearWatchlistFeedback() {
  clearTimeout(undoTimeout);
  undoRemoval = undefined;
  if (watchlistMessage) watchlistMessage.textContent = "";
  if (undoWatchlist) undoWatchlist.hidden = true;
}

undoWatchlist?.addEventListener("click", () => {
  if (!undoRemoval) return;
  const { id, index, title } = undoRemoval;
  if (!watchlist.includes(id)) watchlist.splice(index, 0, id);
  animateWatchlistUpdate(() => {
    saveWatchlist();
    renderGames();
  });
  clearWatchlistFeedback();
  watchlistMessage.textContent = `${title} restored to your watchlist.`;
  const restored = [...gameGrid.querySelectorAll("[data-watch]")].find(button => button.dataset.watch === id);
  restored?.focus({ preventScroll: true });
});

gameGrid?.addEventListener("click", event => {
  if (event.target.closest("[data-more]")) { visibleCount += 24; renderGames(); return; }
  const detail = event.target.closest("[data-detail]");
  if (detail) { showDetails(detail.dataset.detail); return; }
  const button = event.target.closest("[data-watch]");
  if (!button) return;
  event.stopPropagation();

  const id = button.dataset.watch;
  const index = watchlist.indexOf(id);
  const removal = page === "watchlist" && index !== -1 && undoWatchlist && watchlistMessage;
  const keyboard = event.detail === 0;
  animateWatchlistUpdate(() => toggleWatchlist(id));
  if (!removal) return;

  clearWatchlistFeedback();
  const title = games.find(game => game.id === id)?.title || "Game";
  undoRemoval = { id, index, title };
  watchlistMessage.textContent = `${title} removed from your watchlist.`;
  undoWatchlist.hidden = false;
  if (keyboard) undoWatchlist.focus({ preventScroll: true });
  undoTimeout = setTimeout(() => {
    if (document.activeElement !== undoWatchlist) clearWatchlistFeedback();
  }, 8000);
});

function updateCatalogueURL() {
  if (!catalogueControls) return;
  const url = new URL(location.href);
  const values = {
    q: (globalSearch?.value || "").trim(),
    platform: platformFilter?.value === "all" ? "" : platformFilter?.value,
    genre: genreFilter?.value === "all" ? "" : genreFilter?.value,
    store: storeFilter?.value,
    confidence: confidenceFilter?.value,
    sort: sortFilter?.value === sortFilter?.options[0]?.value ? "" : sortFilter?.value,
    view: catalogueView?.value === "list" ? "list" : ""
  };
  for (const [name, value] of Object.entries(values)) {
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
  }
  history.replaceState(history.state, "", url);
}

function resetRender() {
  visibleCount = 24;
  renderGames();
  updateCatalogueURL();
}

function applyCatalogueURL() {
  for (const [field, key] of [[platformFilter, "platform"], [genreFilter, "genre"], [storeFilter, "store"], [confidenceFilter, "confidence"], [sortFilter, "sort"], [catalogueView, "view"]]) {
    const value = pageParams.get(key);
    if (field && [...field.options].some(option => option.value === value)) field.value = value;
  }
  if (gameSearch) gameSearch.value = pageParams.get("q") || "";
}

let genreFilter;
gameSearch?.addEventListener("input", () => { if(globalSearch) globalSearch.value = gameSearch.value; resetRender(); });

function setupQuickSearch() {
  if (!globalSearch) return;
  const list = document.createElement("div");
  list.id = "quickSearchResults";
  list.className = "quick-search-results";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Matching games");
  list.hidden = true;
  globalSearch.after(list);
  globalSearch.setAttribute("role", "combobox");
  globalSearch.setAttribute("aria-autocomplete", "list");
  globalSearch.setAttribute("aria-controls", list.id);
  globalSearch.setAttribute("aria-expanded", "false");
  let matches = [];
  let selected = -1;

  function close() {
    list.hidden = true;
    matches = [];
    selected = -1;
    globalSearch.setAttribute("aria-expanded", "false");
    globalSearch.removeAttribute("aria-activedescendant");
  }

  function select(index) {
    selected = index;
    [...list.children].forEach((option, i) => option.setAttribute("aria-selected", String(i === index)));
    globalSearch.setAttribute("aria-activedescendant", list.children[index].id);
  }

  function showMatches() {
    close();
    const query = globalSearch.value.trim().toLowerCase();
    if (query.length < 2) return;
    const prefix = [];
    const other = [];
    for (const game of games) {
      if (!isUpcoming(game)) continue;
      const title = game.title.toLowerCase();
      if (title.startsWith(query)) prefix.push(game);
      else if (title.includes(query)) other.push(game);
    }
    matches = [...prefix, ...other].slice(0, 5);
    if (!matches.length) return;
    list.innerHTML = matches.map((game, i) => `<div id="quickSearchOption${i}" role="option" aria-selected="false" data-match="${i}">
      <strong>${escapeHTML(game.title)}</strong><span>${escapeHTML(gameDate(game))}</span></div>`).join("");
    list.hidden = false;
    globalSearch.setAttribute("aria-expanded", "true");
  }

  function openMatch(index) {
    const game = matches[index];
    if (!game) return;
    close();
    showDetails(game.id);
  }

  globalSearch.addEventListener("input", showMatches);
  globalSearch.addEventListener("blur", close);
  list.addEventListener("pointerdown", event => event.preventDefault());
  list.addEventListener("click", event => {
    const option = event.target.closest("[data-match]");
    if (option) openMatch(Number(option.dataset.match));
  });
  globalSearch.addEventListener("keydown", event => {
    if (event.key === "Escape" && !list.hidden) {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (list.hidden) showMatches();
      if (!matches.length) return;
      event.preventDefault();
      const offset = event.key === "ArrowDown" ? 1 : -1;
      select(selected === -1 && offset < 0 ? matches.length - 1 : (selected + offset + matches.length) % matches.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (selected >= 0) {
        openMatch(selected);
      } else {
        close();
        if (!gameGrid) {
          const path = location.pathname.includes("/pages/") ? "upcoming.html" : "pages/upcoming.html";
          const params = new URLSearchParams({ q: globalSearch.value.trim() });
          location.href = `${path}?${params}`;
        }
      }
    }
  });
}

globalSearch?.addEventListener("input", () => {
  if (gameSearch) {
    gameSearch.value = globalSearch.value;
  }

  resetRender();
});

platformFilter?.addEventListener("change", resetRender);
sortFilter?.addEventListener("change", resetRender);

// Theme switching
const themeToggle = document.getElementById("themeToggle");

function applyTheme(theme) {
  document.body.classList.toggle(
    "light-theme",
    theme === "light"
  );

  if (themeToggle) {
    themeToggle.textContent =
      theme === "light" ? "☾" : "☀";
  }

  localStorage.setItem("gameLaunchTheme", theme);
}

applyTheme(
  localStorage.getItem("gameLaunchTheme") || "dark"
);

themeToggle?.addEventListener("click", () => {
  applyTheme(
    document.body.classList.contains("light-theme")
      ? "dark"
      : "light"
  );
});

// Mobile sidebar
const sidebar =
  document.getElementById("sidebar") ||
  document.querySelector(".sidebar");

const menuButton =
  document.getElementById("menuButton") ||
  document.getElementById("mobileMenuBtn");

menuButton?.addEventListener("click", () => {
  sidebar?.classList.toggle("open");
});

document.addEventListener("click", event => {
  if (
    window.innerWidth <= 760 &&
    sidebar?.classList.contains("open") &&
    !sidebar.contains(event.target) &&
    !menuButton?.contains(event.target)
  ) {
    sidebar.classList.remove("open");
  }
});

// Footer year
const currentYear = document.getElementById("currentYear");

if (currentYear) {
  currentYear.textContent = new Date().getFullYear();
}

// Release Calendar
const calendarGrid = document.getElementById("calendarGrid");
const calendarList = document.getElementById("calendarList");
const agendaPlatform = document.getElementById("agendaPlatform");
const agendaFilters = document.getElementById("agendaFilters");
const calendarMonth = document.getElementById("calendarMonth");
const agendaDate = document.getElementById("agendaDate");
const calendarUnverified = document.getElementById("calendarUnverified");
let calendarDate = new Date();
if (calendarUnverified) {
  const requested = pageParams.get("date") || "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(requested)) {
    const day = new Date(requested + "T12:00:00");
    if (!Number.isNaN(day.getTime()) && dateKey(day) === requested) calendarDate = day;
  }
  calendarUnverified.checked = pageParams.get("unverified") !== "0";
}
let selectedCalendarDay = dateKey(calendarDate);
let calendarView = pageParams.get("view") === "month" ? "month" : "day";
let calendarReleasesByDay = new Map();
const agendaPageSize = 8;
let agendaLimits = {};
let preferredAgendaPlatform = pageParams.get("platform") || "";

function dateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function releasesByDay(releases) {
  const byDay = new Map();
  for (const game of releases) {
    if (!byDay.has(game.release_date)) byDay.set(game.release_date, []);
    byDay.get(game.release_date).push(game);
  }
  return byDay;
}

function renderCalendar() {
  if (!calendarGrid) return;

  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  const first = new Date(year, month, 1);
  const length = new Date(year, month + 1, 0).getDate();
  const offset = (first.getDay() + 6) % 7;
  const today = dateKey(new Date());
  const monthLabel = first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  calendarMonth.textContent = monthLabel;

  calendarReleasesByDay = releasesByDay(games.filter(game => {
    const confidence = dateConfidence(game);
    return hasReleaseListing(game) && game.release_date_precision === "day" &&
      game.release_date?.slice(0, 7) === dateKey(first).slice(0, 7) &&
      (confidence === "Confirmed" || confidence === "Estimated" ||
        (calendarUnverified.checked && confidence === "Unverified"));
  }));

  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const empty = '<span class="calendar-gap" aria-hidden="true"></span>';
  let markup = weekdays.map(day => `<span class="calendar-weekday">${day}</span>`).join("");
  markup += empty.repeat(offset);
  for (let day = 1; day <= length; day++) {
    const key = dateKey(new Date(year, month, day));
    const count = calendarReleasesByDay.get(key)?.length || 0;
    const density = count >= 10 ? "many" : count ? "some" : "none";
    markup += `<button type="button" class="agenda-day" data-day="${key}" data-density="${density}"
      ${key === today ? 'aria-current="date"' : ""}
      aria-label="${escapeHTML(monthLabel)} day ${day}, ${count} ${count === 1 ? "release" : "releases"}">
      <strong>${day}</strong>${count ? `<span>${count}</span>` : ""}
    </button>`;
  }
  markup += empty.repeat((7 - (offset + length) % 7) % 7);
  calendarGrid.innerHTML = markup;
  selectCalendarDay(selectedCalendarDay);
}

function selectCalendarDay(key) {
  selectedCalendarDay = key;
  const url = new URL(location.href);
  url.searchParams.set("date", key);
  if (calendarView === "month") url.searchParams.set("view", "month");
  else url.searchParams.delete("view");
  if (calendarUnverified.checked) url.searchParams.set("unverified", "1");
  else url.searchParams.set("unverified", "0");
  history.replaceState(history.state, "", url);
  for (const button of calendarGrid.querySelectorAll("[data-day]")) {
    button.setAttribute("aria-pressed", String(button.dataset.day === key));
  }
  const date = new Date(key + "T12:00:00");
  agendaDate.textContent = calendarView === "month"
    ? date.toLocaleDateString(undefined, { month: "long", year: "numeric" }) + " releases"
    : date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  const allReleases = agendaReleases(key);
  const platforms = new Set(allReleases.flatMap(game => game.platforms));
  const period = calendarView === "month" ? key.slice(0, 7) : key;
  for (const game of games.filter(hasReleaseListing)) {
    for (const release of game.platform_releases || []) {
      if (release.precision === "day" && release.date?.startsWith(period) &&
          (calendarUnverified.checked || release.confidence !== "unverified")) {
        platforms.add(platformName(release.platform));
      }
    }
  }
  const platformOptions = [...platforms].sort();
  agendaPlatform.replaceChildren(new Option("All platforms", ""), ...platformOptions.map(platform => new Option(platform, platform)));
  agendaPlatform.value = platforms.has(preferredAgendaPlatform) ? preferredAgendaPlatform : "";
  agendaFilters.hidden = !platforms.size;
  agendaLimits = {};
  renderDayAgenda(key);
  if (!reducedMotion.matches) {
    calendarList.getAnimations().forEach(animation => animation.cancel());
    calendarList.animate([{ opacity: .4, translate: "0 -6px" }, { opacity: 1, translate: "0 0" }], {
      duration: 220, easing: "ease-out"
    });
  }
}

function agendaReleases(key) {
  if (calendarView === "day") return calendarReleasesByDay.get(key) || [];
  return [...calendarReleasesByDay.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([, releases]) => releases);
}

function renderDayAgenda(key) {
  const allReleases = agendaReleases(key);
  const platform = agendaPlatform.value;
  const releases = platform ? games.filter(game => hasReleaseListing(game) && game.platforms.includes(platform))
    .map(game => platformRelease(game, platform)).filter(game => game.release_date_precision === "day" &&
      (calendarView === "day" ? game.release_date === key : game.release_date?.startsWith(key.slice(0, 7))) &&
      (calendarUnverified.checked || dateConfidence(game) !== "Unverified"))
    .sort((a, b) => a.release_date.localeCompare(b.release_date)) : allReleases;
  if (!releases.length) {
    const period = calendarView === "month" ? "month" : "day";
    const message = calendarUnverified.checked
      ? `No releases with a specific date are listed for this ${period}.`
      : `No confirmed or estimated releases for this ${period}. Include unverified dates to see the forecast.`;
    calendarList.innerHTML = `<p class="empty-state">${message}</p>`;
    return;
  }

  const groups = groupReleaseConfidence(releases);
  const items = Object.entries(groups).filter(([, games]) => games.length).map(([kind, games]) => {
    const limit = agendaLimits[kind] ?? agendaPageSize;
    const label = dateConfidence(games[0]);
    const cards = games.slice(0, limit).map(game => `<article class="calendar-release-item">
      <div class="calendar-cover">${cover(game, "agenda")}</div>
      <div class="calendar-release-info">
        <h3><button type="button" class="detail-link" data-detail="${escapeHTML(game.id)}">${escapeHTML(game.title)}</button></h3>
        <p>${calendarView === "month" ? `<time datetime="${escapeHTML(game.release_date)}">${escapeHTML(formatDate(game.release_date))}</time> · ` : ""}${escapeHTML(platform || game.platforms.join(" · ") || "Platforms TBA")}</p>
      </div>
      <span class="calendar-status ${kind}">${label}${game.release_date_platform && kind === "confirmed" ? ` · ${escapeHTML(game.release_date_platform)}` : ""}</span>
    </article>`).join("");
    return `<section class="agenda-group" data-agenda-group="${kind}">
      <h3>${label} <span>(${games.length})</span></h3>
      ${cards}
      ${limit < games.length ? `<button type="button" class="load-more" data-agenda-more="${kind}">Show more (${limit} of ${games.length})</button>` : ""}
    </section>`;
  });
  const count = platform ? allReleases.length >= releases.length && allReleases.length > 0 ? `${releases.length} of ${allReleases.length} releases` : `${releases.length} ${releases.length === 1 ? "release" : "releases"} on ${platform}`
    : `${releases.length} ${releases.length === 1 ? "release" : "releases"}`;
  calendarList.innerHTML = `<p class="agenda-total" role="status">${count}</p>${items.join("")}`;
}

agendaPlatform?.addEventListener("change", () => {
  preferredAgendaPlatform = agendaPlatform.value;
  const url = new URL(location.href);
  if (preferredAgendaPlatform) url.searchParams.set("platform", preferredAgendaPlatform);
  else url.searchParams.delete("platform");
  history.replaceState(history.state, "", url);
  agendaLimits = {};
  renderDayAgenda(selectedCalendarDay);
});

calendarList?.addEventListener("click", event => {
  const kind = event.target.closest("[data-agenda-more]")?.dataset.agendaMore;
  if (!kind) return;
  const previousLimit = agendaLimits[kind] ?? agendaPageSize;
  agendaLimits[kind] = previousLimit + agendaPageSize;
  renderDayAgenda(selectedCalendarDay);
  calendarList.querySelectorAll(`[data-agenda-group="${kind}"] [data-detail]`)[previousLimit]?.focus();
});

calendarGrid?.addEventListener("click", event => {
  const day = event.target.closest("[data-day]");
  if (!day) return;
  calendarView = "day";
  selectCalendarDay(day.dataset.day);
  if (matchMedia("(max-width: 700px)").matches) {
    if (event.detail === 0) agendaDate.focus({ preventScroll: true });
    agendaDate.scrollIntoView({ behavior: reducedMotion.matches ? "instant" : "smooth", block: "start" });
  }
});
calendarUnverified?.addEventListener("change", renderCalendar);

function changeCalendarMonth(offset) {
  calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + offset, 1);
  selectedCalendarDay = dateKey(calendarDate);
  renderCalendar();
}

document.getElementById("prevMonth")?.addEventListener("click", () => changeCalendarMonth(-1));
document.getElementById("nextMonth")?.addEventListener("click", () => changeCalendarMonth(1));
document.getElementById("todayMonth")?.addEventListener("click", () => {
  calendarDate = new Date();
  selectedCalendarDay = dateKey(calendarDate);
  renderCalendar();
});

// Load the catalogue
async function initializeGameLaunch() {
  try {
    const response = await fetch(DATA_URL, { cache: "no-cache" });

    if (!response.ok) {
      throw new Error(
        `Catalogue request failed: ${response.status}`
      );
    }

    const data = await response.json();

    if (!Array.isArray(data.games)) {
      throw new Error("Invalid game catalogue format");
    }

    games = data.games.map(g => ({...g, platforms: [...new Set((g.platforms || []).map(platformName))]}));
    if (platformFilter) {
      platformFilter.innerHTML = '<option value="all">All platforms</option>' + [...new Set(games.flatMap(g => g.platforms))].sort().map(p => `<option>${escapeHTML(p)}</option>`).join('');
      genreFilter = document.createElement('select'); genreFilter.setAttribute('aria-label','Filter by genre');
      genreFilter.innerHTML = '<option value="all">All genres</option>' + [...new Set(games.flatMap(g => g.genre || []))].sort().map(p => `<option>${escapeHTML(p)}</option>`).join('');
      platformFilter.after(genreFilter); genreFilter.addEventListener('change',resetRender);
    }
    const stores = groupUpcomingStores();
    if (catalogueControls) {
      storeFilter = document.createElement("select");
      storeFilter.setAttribute("aria-label", "Filter by store");
      storeFilter.append(new Option("All stores", ""), ...stores.map(([store]) => new Option(store, store)));
      catalogueControls.append(storeFilter);
      confidenceFilter = document.createElement("select");
      confidenceFilter.setAttribute("aria-label", "Release date confidence");
      confidenceFilter.append(new Option("All date confidence levels", ""), new Option("Confirmed only", "confirmed"));
      catalogueControls.append(confidenceFilter);
      confidenceFilter.addEventListener("change", resetRender);
      storeFilter.addEventListener("change", resetRender);
      catalogueView = document.createElement("select");
      catalogueView.setAttribute("aria-label", "Catalogue view");
      catalogueView.innerHTML = '<option value="grid">Artwork grid</option><option value="list">Compact list</option>';
      catalogueControls.append(catalogueView);
      catalogueView.addEventListener("change", resetRender);
      applyCatalogueURL();
    }
    if (gameGrid && data.metadata?.last_updated) { const stamp = document.createElement('p'); stamp.className = 'update-stamp'; stamp.textContent = 'Catalogue updated: ' + new Date(data.metadata.last_updated).toLocaleString(); gameGrid.before(stamp); }
    catalogueUpdated = data.metadata?.last_updated;
    const sourcesStamp = document.getElementById("sourcesCatalogueUpdated");
    const sourceRefresh = new Date(catalogueUpdated);
    if (sourcesStamp && !Number.isNaN(sourceRefresh.getTime())) {
      sourcesStamp.dateTime = sourceRefresh.toISOString();
      sourcesStamp.textContent = sourceRefresh.toLocaleDateString(undefined, { dateStyle: "long" });
    }
    updateWatchlistActivity();
    const requested = new URLSearchParams(location.search).get('game'); if(requested) showDetails(requested);

    renderGames();
    renderDiscovery();
    updateStatistics();
    renderCalendar();

  } catch (error) {
    console.error("Game Launch catalogue error:", error);

    const radar = document.getElementById("releaseRadar");
    if (radar) radar.innerHTML = '<p class="empty-state">Unable to load the release forecast.</p>';

    if (gameGrid) {
      if (emptyState) emptyState.hidden = true;
      if (filterSummary) filterSummary.textContent = "";
      gameGrid.innerHTML = `
        <div class="empty-state">
          Unable to load the game catalogue.
          <button type="button" class="load-more" data-retry-catalogue>Retry</button>
        </div>
      `;
    }

    if (calendarGrid) {
      calendarGrid.innerHTML = '<p class="empty-state">Unable to load release calendar data. <button type="button" class="load-more" data-retry-catalogue>Retry</button></p>';
      agendaFilters.hidden = true;
      calendarList.innerHTML = '<p class="empty-state">The agenda is unavailable while the catalogue is offline.</p>';
    }
  }
}

document.addEventListener("click", async event => {
  const retry = event.target.closest("[data-retry-catalogue]");
  if (!retry) return;
  retry.disabled = true;
  retry.textContent = "Retrying…";
  await initializeGameLaunch();
  const next = document.querySelector("[data-retry-catalogue]") ||
    document.querySelector("#gameGrid button, #calendarGrid button");
  next?.focus({ preventScroll: true });
});

const storeNames = new Map([
  ["store.steampowered.com", ["Steam", /^\/app\/\d+/]],
  ["www.gog.com", ["GOG", /\/game\//]],
  ["store.epicgames.com", ["Epic Games Store", /\/p\//]],
  ["www.nintendo.com", ["Nintendo", /\/store\/products\//]],
  ["store.playstation.com", ["PlayStation", /\/(?:product|concept)\//]],
  ["www.xbox.com", ["Xbox", /\/games\/store\//]],
  ["apps.apple.com", ["App Store", /\/app\/.+\/id\d+$/]],
  ["play.google.com", ["Google Play", /^\/store\/apps\/details$/]]
]);

function officialStores(game) {
  const links = new Map();
  for (const entry of Array.isArray(game.store_links) ? game.store_links : []) {
    const link = typeof entry === "string" ? entry : entry?.url;
    if (typeof link !== "string") continue;
    let url;
    try { url = new URL(link); } catch { continue; }
    const store = storeNames.get(url.hostname);
    if (url.protocol !== "https:" || url.username || url.password || !store || !store[1].test(url.pathname)) continue;
    const appId = url.hostname === "play.google.com" ? url.searchParams.get("id") : null;
    if (url.hostname === "play.google.com" && !/^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/i.test(appId || "")) continue;
    const target = url.origin + url.pathname + (appId ? "?" + new URLSearchParams({ id: appId }) : "");
    if (!links.has(store[0])) {
      const status = typeof entry === "object" ? entry?.availability : "";
      const labels = { wishlist: "Wishlist", preorder: "Pre-order", early_access: "Early Access", available: "Available now" };
      const expires = typeof entry === "object" ? entry?.availability_until : "";
      const label = expires && expires < dateKey(new Date()) ? "" : labels[status] || "";
      links.set(store[0], [target, label]);
    }
  }
  return [...links].map(([store, [url, label]]) => [store, url, label]);
}

function steamDBDetails(info) {
  if (!Number.isSafeInteger(info?.app_id) || info.app_id <= 0) return "";
  const unlock = new Date(info.unlock_at);
  const time = Number.isNaN(unlock.getTime()) ? "" : unlock.toLocaleString(undefined, {
    dateStyle: "medium", timeStyle: "short"
  });
  const systems = Array.isArray(info.systems) ? info.systems.join(", ") : "";
  const checked = info.checked_at ? formatDate(info.checked_at) : "";
  return `<section class="detail-panel" aria-labelledby="steamDetailsHeading">
    <h3 id="steamDetailsHeading">Steam launch details</h3>
    <dl class="detail-facts">
      ${time ? `<div><dt>Listed Steam unlock (local time)</dt><dd><time datetime="${escapeHTML(info.unlock_at)}">${escapeHTML(time)}</time></dd></div>` : ""}
      ${systems ? `<div><dt>Steam operating systems</dt><dd>${escapeHTML(systems)}</dd></div>` : ""}
      ${info.deck ? `<div><dt>Steam Deck</dt><dd>${escapeHTML(info.deck)}</dd></div>` : ""}
    </dl>
    ${info.date_differs ? "<p>SteamDB lists a different launch date from the Calendar entry.</p>" : ""}
    <p><a class="text-link" href="https://steamdb.info/app/${info.app_id}/" target="_blank" rel="noopener noreferrer">View on SteamDB</a>${checked ? ` · Checked ${escapeHTML(checked)}` : ""}</p>
  </section>`;
}

function showDetails(id) {
  const game = games.find(item => item.id === id);
  if (!game) return;

  const focused = document.activeElement;
  document.getElementById("gameDetails")?.remove();
  const dialog = document.createElement("dialog");
  dialog.id = "gameDetails";
  dialog.className = "game-details";
  dialog.setAttribute("aria-labelledby", "gameDetailsTitle");

  const updated = new Date(catalogueUpdated);
  const checkedDate = game.release_date_verified_at || "";
  const verified = checkedDate ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(checkedDate) ? checkedDate + "T12:00:00" : checkedDate) : null;
  const stores = officialStores(game);
  const confidence = dateConfidence(game);
  const date = confidence ? gameDate(game).replace(/ \([^)]+\)$/, "") : gameDate(game);
  const releaseInformation = [
    ["Catalogue source", game.source],
    ["Catalogue refreshed", !Number.isNaN(updated.getTime()) ? updated.toLocaleDateString() : ""],
    ["Date verified", verified && !Number.isNaN(verified.getTime())
      ? verified.toLocaleDateString()
      : game.release_date ? "Timestamp unavailable" : ""],
    ["Release platform", typeof game.release_date_platform === "string" ? game.release_date_platform : ""]
  ].filter(([, value]) => value);

  const evidenceURL = typeof game.release_date_source_url === "string" &&
    /^https:\/\//i.test(game.release_date_source_url) ? game.release_date_source_url : "";
  dialog.innerHTML = `
    <button type="button" class="detail-close" aria-label="Close details" autofocus>×</button>
    <div class="detail-scroll">
      <header class="detail-overview">
        <div class="detail-cover">${cover(game, "details", "eager")}</div>
        <div class="detail-heading">
          <h2 id="gameDetailsTitle">${escapeHTML(game.title)}</h2>
          <div class="detail-release">
            <span>${escapeHTML(date)}</span>
            ${confidence ? `<span class="detail-confidence" data-confidence="${confidence.toLowerCase()}">${confidence}</span>` : ""}
          </div>
          <ul class="detail-platforms" aria-label="Platforms">
            ${(game.platforms.length ? game.platforms : ["Platforms to be announced"]).map(platform => `<li>${escapeHTML(platform)}</li>`).join("")}
          </ul>
          <div class="detail-game-actions">
            <button type="button" class="primary-button detail-watchlist"></button>
          </div>
        </div>
      </header>
      <div class="detail-body">
        <section class="detail-panel detail-availability" aria-labelledby="detailAvailabilityHeading">
          <h3 id="detailAvailabilityHeading">Where to get it</h3>
          ${stores.length ? `<div class="detail-game-actions">${stores.map(([name, url, label]) => `<a class="detail-store" href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">${name} <span aria-hidden="true">↗</span>${label ? `<small>${label}</small>` : ""}</a>`).join("")}</div>` :
            '<p>No verified store links are listed for this game yet.</p>'}
        </section>
        ${steamDBDetails(game.steamdb)}
        ${game.platform_releases?.length ? `<section class="detail-panel" aria-labelledby="platformReleaseHeading">
          <h3 id="platformReleaseHeading">Release dates by platform</h3>
          <dl class="detail-facts">${game.platform_releases.map(item => `<div>
            <dt>${escapeHTML(platformName(item.platform))}</dt>
            <dd>${escapeHTML(gameDate(platformRelease(game, platformName(item.platform))))}</dd>
            ${item.source ? `<small>${escapeHTML(item.source)}</small>` : ""}
          </div>`).join("")}</dl>
        </section>` : ""}
        <section class="detail-panel" aria-labelledby="detailAboutHeading">
          <h3 id="detailAboutHeading">About the game</h3>
          <p class="detail-description">${escapeHTML(game.description || "No description available.")}</p>
          <dl class="detail-facts detail-credits">
            <div><dt>Developer</dt><dd>${escapeHTML(game.developer || "To be announced")}</dd></div>
            <div><dt>Publisher</dt><dd>${escapeHTML(game.publisher || "To be announced")}</dd></div>
          </dl>
        </section>
        ${releaseInformation.length ? `<details class="detail-panel detail-provenance">
          <summary>Release information</summary>
          <dl class="detail-facts">
            ${releaseInformation.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHTML(value)}</dd></div>`).join("")}
            ${evidenceURL ? `<div><dt>Release-date source</dt><dd><a class="text-link" href="${escapeHTML(evidenceURL)}" target="_blank" rel="noopener noreferrer">${escapeHTML(game.release_date_source || "Official source")}</a></dd></div>` : ""}
          </dl>
        </details>` : ""}
      </div>
    </div>`;

  document.body.append(dialog);
  const saveButton = dialog.querySelector(".detail-watchlist");
  function updateSaveButton() {
    const saved = watchlist.includes(game.id);
    saveButton.textContent = saved ? "Saved to Watchlist" : "Add to Watchlist";
    saveButton.setAttribute("aria-label", saved ? "Remove from Watchlist" : "Add to Watchlist");
  }
  updateSaveButton();
  saveButton.addEventListener("click", () => {
    toggleWatchlist(game.id);
    updateSaveButton();
  });
  dialog.querySelector(".detail-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (focused?.isConnected) focused.focus({ preventScroll: true });
    else {
      const replacement = [...(gameGrid?.querySelectorAll("[data-detail]") || [])]
        .find(button => button.dataset.detail === id && button.className === focused?.className);
      (replacement || watchlistLink)?.focus({ preventScroll: true });
    }
  }, { once: true });
  dialog.showModal();
}
document.addEventListener("error", event => {
  const image = event.target;
  if (image.tagName === "IMG" && image.closest(".game-art,.radar-art,.detail-cover,.calendar-cover")) {
    image.outerHTML = gameCoverFallback(image.alt || "Cover unavailable");
  }
}, true);
window.addEventListener('scroll',()=>{const max=document.documentElement.scrollHeight-innerHeight;document.querySelector('.scroll-progress')?.style.setProperty('width',`${max>0?scrollY/max*100:0}%`);},{passive:true});
setupQuickSearch();
if(globalSearch)globalSearch.value=pageParams.get('q')||'';
if(gameGrid||document.getElementById('discoveryRows')||document.getElementById('releaseCalendar')||document.body.dataset.page==='calendar')initializeGameLaunch();

