
const DATA_URL = window.location.pathname.includes("/pages/")
  ? "../data/games.json"
  : "data/games.json";

let games = [];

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

  let filtered = games.filter(game => {
    const searchableText = [
      game.title,
      ...(game.genre || []),
      game.developer,
      game.publisher
    ].join(" ").toLowerCase();

    const matchesSearch = searchableText.includes(searchTerm);

    const matchesPlatform =
      selectedPlatform === "all" ||
      (game.platforms || []).includes(selectedPlatform);

    const isNotReleased = game.status !== "released";

    const matchesPage =
      page === "watchlist"
        ? watchlist.includes(game.id)
        : isNotReleased;

    return matchesSearch && matchesPlatform && matchesPage;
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
      if (!a.release_date) return 1;
      if (!b.release_date) return -1;
      return a.release_date.localeCompare(b.release_date);
    });
  } else if (sorting === "title" || sorting === "name") {
    filtered.sort((a, b) =>
      a.title.localeCompare(b.title)
    );
  }

  return filtered;
}

function renderGames() {
  if (!gameGrid) return;

  const filteredGames = getFilteredGames();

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

  gameGrid.innerHTML = filteredGames.map(game => {
    const saved = watchlist.includes(game.id);
    const title = escapeHTML(game.title);
    const genres = (game.genre || []).map(escapeHTML).join(" · ");
    const platforms = (game.platforms || []).map(escapeHTML).join(" · ");
    const releaseType = escapeHTML(game.release_type || "Game");

    const imageURL = typeof game.cover_image === "string"
      ? game.cover_image
      : "";

    const safeImageURL = /^https?:\/\//i.test(imageURL)
      ? escapeHTML(imageURL)
      : "";

    const art = safeImageURL
      ? `<img src="${safeImageURL}" alt="${title}" loading="lazy">`
      : `<span class="game-art-placeholder">${title.substring(0, 2).toUpperCase()}</span>`;

    const score = Number.isFinite(game.popularity_score)
      ? `Popularity: ${escapeHTML(game.popularity_score)}`
      : "Not yet ranked";

    const statusLabel = game.status === "released"
      ? "Released"
      : "Upcoming";

    return `
      <article class="game-card">
        <div class="game-art">${art}</div>

        <div class="game-info">
          <div class="game-meta">
            <span class="game-tag upcoming">${statusLabel}</span>
            <span class="game-tag">${releaseType}</span>
            <span class="game-tag">${genres || "Genre TBA"}</span>
          </div>

          <h3>${title}</h3>

          <div class="game-date">
            ${formatDate(game.release_date)}
          </div>

          <div class="game-platforms">
            ${platforms || "Platforms TBA"}
          </div>

          <div class="game-actions">
            <button
              class="watch-button ${saved ? "saved" : ""}"
              data-watch="${escapeHTML(game.id)}"
              aria-label="${saved ? "Remove from" : "Add to"} watchlist: ${title}"
            >
              ${saved ? "✓ Saved" : "+ Watchlist"}
            </button>

            <span class="game-score">${score}</span>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function updateStatistics() {
  const total = document.getElementById("totalGames");
  const upcoming = document.getElementById("upcomingGames");
  const monthly = document.getElementById("monthlyGames");
  const saved = document.getElementById("watchlistCount");

  const now = new Date();

  const upcomingGames = games.filter(game =>
    game.status !== "released"
  );

  const monthlyGames = games.filter(game => {
    if (!game.release_date) return false;

    const date = new Date(game.release_date + "T12:00:00");

    return (
      !Number.isNaN(date.getTime()) &&
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth()
    );
  });

  if (total) total.textContent = games.length;
  if (upcoming) upcoming.textContent = upcomingGames.length;
  if (monthly) monthly.textContent = monthlyGames.length;
  if (saved) saved.textContent = watchlist.length;
}

function renderFeaturedGame() {
  const featured = document.getElementById("featuredGame");
  if (!featured) return;

  const game = [...games]
    .filter(item => item.status !== "released")
    .sort((a, b) => {
      const scoreA = Number.isFinite(a.popularity_score)
        ? a.popularity_score
        : -1;

      const scoreB = Number.isFinite(b.popularity_score)
        ? b.popularity_score
        : -1;

      return scoreB - scoreA;
    })[0];

  if (!game) {
    featured.innerHTML = `
      <div><h2>No featured game available</h2></div>
    `;
    return;
  }

  featured.innerHTML = `
    <div>
      <span class="featured-tag">CATALOGUE SPOTLIGHT</span>
      <h2>${escapeHTML(game.title)}</h2>
      <p>
        ${(game.genre || []).map(escapeHTML).join(" · ")}
        <br>
        Release: ${formatDate(game.release_date)}
        <br>
        Developer: ${escapeHTML(game.developer || "To be announced")}
      </p>
    </div>
  `;
}

function saveWatchlist() {
  localStorage.setItem(
    "gameLaunchWatchlist",
    JSON.stringify(watchlist)
  );

  updateStatistics();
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

gameGrid?.addEventListener("click", event => {
  const button = event.target.closest("[data-watch]");
  if (!button) return;

  toggleWatchlist(button.dataset.watch);
});

gameSearch?.addEventListener("input", renderGames);

globalSearch?.addEventListener("input", () => {
  if (gameSearch) {
    gameSearch.value = globalSearch.value;
  }

  renderGames();
});

platformFilter?.addEventListener("change", renderGames);
sortFilter?.addEventListener("change", renderGames);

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

// Load catalogue
async function initializeGameLaunch() {
  try {
    const response = await fetch(DATA_URL);

    if (!response.ok) {
      throw new Error(
        `Catalogue request failed: ${response.status}`
      );
    }

    const data = await response.json();

    if (!Array.isArray(data.games)) {
      throw new Error("Invalid game catalogue format");
    }

    games = data.games;

    renderGames();
    renderFeaturedGame();
    updateStatistics();

  } catch (error) {
    console.error("Game Launch catalogue error:", error);

    if (gameGrid) {
      gameGrid.innerHTML = `
        <div class="empty-state">
          Unable to load the game catalogue.
          Please check the data file and try again.
        </div>
      `;
    }
  }
}

initializeGameLaunch();
