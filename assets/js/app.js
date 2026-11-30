
const games = [
  {
    id: "gta-6",
    title: "Grand Theft Auto VI",
    date: "2026-11-19",
    platforms: ["PlayStation 5", "Xbox Series X|S"],
    genre: "Action",
    type: "AAA",
    popularity: 100,
    developer: "Rockstar Games",
    image: "",
    status: "Upcoming"
  },
  {
    id: "marvel-wolverine",
    title: "Marvel's Wolverine",
    date: "2026-09-15",
    platforms: ["PlayStation 5"],
    genre: "Action",
    type: "AAA",
    popularity: 92,
    developer: "Insomniac Games",
    image: "",
    status: "Upcoming"
  },
  {
    id: "fable",
    title: "Fable",
    date: "2026-10-01",
    platforms: ["PC", "Xbox Series X|S"],
    genre: "RPG",
    type: "AAA",
    popularity: 88,
    developer: "Playground Games",
    image: "",
    status: "Upcoming"
  },
  {
    id: "control-resonant",
    title: "Control Resonant",
    date: "2026-12-31",
    platforms: ["PC", "PlayStation 5", "Xbox Series X|S"],
    genre: "Action",
    type: "AAA",
    popularity: 82,
    developer: "Remedy Entertainment",
    image: "",
    status: "Upcoming"
  },
  {
    id: "pragmata",
    title: "PRAGMATA",
    date: "2026-12-31",
    platforms: ["PC", "PlayStation 5", "Xbox Series X|S"],
    genre: "Adventure",
    type: "AAA",
    popularity: 79,
    developer: "Capcom",
    image: "",
    status: "Upcoming"
  },
  {
    id: "light-no-fire",
    title: "Light No Fire",
    date: "2026-12-31",
    platforms: ["PC"],
    genre: "Adventure",
    type: "Indie",
    popularity: 75,
    developer: "Hello Games",
    image: "",
    status: "Upcoming"
  }
];

// These are illustrative preview records, not verified release data.
// Replace them with validated provider data before public launch.

const gameGrid = document.getElementById("gameGrid");
const gameSearch = document.getElementById("gameSearch");
const globalSearch = document.getElementById("globalSearch");
const platformFilter = document.getElementById("platformFilter");
const sortFilter = document.getElementById("sortFilter");

let watchlist = JSON.parse(
  localStorage.getItem("gameLaunchWatchlist") || "[]"
);

function saveWatchlist() {
  localStorage.setItem(
    "gameLaunchWatchlist",
    JSON.stringify(watchlist)
  );

  updateStatistics();
}

function formatDate(dateString) {
  if (!dateString || dateString.endsWith("-12-31")) {
    return "Date to be confirmed";
  }

  const date = new Date(dateString + "T12:00:00");

  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function getFilteredGames() {
  const searchTerm = (
    gameSearch?.value ||
    globalSearch?.value ||
    ""
  ).trim().toLowerCase();

  const selectedPlatform = platformFilter?.value || "all";
  const sorting = sortFilter?.value || "popular";

  let filtered = games.filter(game => {
    const matchesSearch =
      game.title.toLowerCase().includes(searchTerm) ||
      game.genre.toLowerCase().includes(searchTerm) ||
      game.developer.toLowerCase().includes(searchTerm);

    const matchesPlatform =
      selectedPlatform === "all" ||
      game.platforms.includes(selectedPlatform);

    return matchesSearch && matchesPlatform;
  });

  if (sorting === "popular") {
    filtered.sort((a, b) => b.popularity - a.popularity);
  } else if (sorting === "date") {
    filtered.sort((a, b) => a.date.localeCompare(b.date));
  } else if (sorting === "name") {
    filtered.sort((a, b) => a.title.localeCompare(b.title));
  }

  return filtered;
}

function renderGames() {
  if (!gameGrid) return;

  const filteredGames = getFilteredGames();

  if (filteredGames.length === 0) {
    gameGrid.innerHTML = `
      <div class="empty-state">
        No games found. Try changing your search or filters.
      </div>
    `;
    return;
  }

  gameGrid.innerHTML = filteredGames.map(game => {
    const saved = watchlist.includes(game.id);

    return `
      <article class="game-card">
        <div class="game-art">
          ${
            game.image
              ? `<img src="${game.image}" alt="${game.title}" loading="lazy">`
              : `<span class="game-art-placeholder">${game.title.substring(0, 2).toUpperCase()}</span>`
          }
        </div>

        <div class="game-info">
          <div class="game-meta">
            <span class="game-tag upcoming">Upcoming</span>
            <span class="game-tag">${game.genre}</span>
            <span class="game-tag">${game.type}</span>
          </div>

          <h3>${game.title}</h3>

          <div class="game-date">
            ${formatDate(game.date)}
          </div>

          <div class="game-platforms">
            ${game.platforms.join(" · ")}
          </div>

          <div class="game-actions">
            <button
              class="watch-button ${saved ? "saved" : ""}"
              data-watch="${game.id}"
            >
              ${saved ? "✓ Saved" : "+ Watchlist"}
            </button>

            <span class="game-score">
              Preview score: ${game.popularity}
            </span>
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

  const monthlyCount = games.filter(game => {
    const date = new Date(game.date + "T12:00:00");

    return (
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth()
    );
  }).length;

  if (total) total.textContent = games.length;
  if (upcoming) upcoming.textContent = games.length;
  if (monthly) monthly.textContent = monthlyCount;
  if (saved) saved.textContent = watchlist.length;
}

function renderFeaturedGame() {
  const featured = document.getElementById("featuredGame");

  if (!featured) return;

  const game = [...games].sort(
    (a, b) => b.popularity - a.popularity
  )[0];

  if (!game) return;

  featured.innerHTML = `
    <div>
      <span class="featured-tag">PREVIEW SPOTLIGHT</span>
      <h2>${game.title}</h2>
      <p>
        ${game.genre} · ${game.platforms.join(", ")}
        <br>
        Expected release: ${formatDate(game.date)}
        <br>
        Developer: ${game.developer}
      </p>
    </div>
  `;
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
  if (gameSearch) gameSearch.value = globalSearch.value;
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
    themeToggle.textContent = theme === "light" ? "☾" : "☀";
  }

  localStorage.setItem("gameLaunchTheme", theme);
}

applyTheme(
  localStorage.getItem("gameLaunchTheme") || "dark"
);

themeToggle?.addEventListener("click", () => {
  const nextTheme = document.body.classList.contains("light-theme")
    ? "dark"
    : "light";

  applyTheme(nextTheme);
});

// Mobile sidebar
const sidebar = document.getElementById("sidebar");
const menuButton = document.getElementById("menuButton");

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

// Initial dashboard render
renderGames();
renderFeaturedGame();
updateStatistics();
