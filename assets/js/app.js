function isUpcoming(game) {
  return !["released", "cancelled", "excluded"].includes(game.status);
}

const DATA_URL = window.location.pathname.includes("/pages/")
  ? "../data/games.json"
  : "data/games.json";

let games = [];
let visibleCount = 24;
const platformName = p => p === "PC (Microsoft Windows)" ? "PC" : p;
function gameDate(g) {
  if (!g.release_date) return "Release date unconfirmed";
  if (g.release_date_precision !== "day") return g.release_date_label ? `${g.release_date_label} (approximate)` : "Release window unverified";
  return formatDate(g.release_date) + (g.release_date_status === "confirmed" ? "" : " (unverified)");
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

    return matchesSearch && matchesPlatform && matchesPage && (!genreFilter || genreFilter.value === "all" || (game.genre || []).includes(genreFilter.value));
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

  gameGrid.innerHTML = filteredGames.slice(0, visibleCount).map(game => {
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
        <button class="game-art art-button" data-detail="${escapeHTML(game.id)}" aria-label="View ${title}">${art}</button>

        <div class="game-info">
          <div class="game-meta">
            <span class="game-tag upcoming">${statusLabel}</span>
            <span class="game-tag">${releaseType}</span>
            <span class="game-tag">${genres || "Genre TBA"}</span>
          </div>

          <h3><button class="detail-link" data-detail="${escapeHTML(game.id)}">${title}</button></h3>

          <div class="game-date">
            ${escapeHTML(gameDate(game))}
          </div>

          <div class="game-platforms">
            ${platforms || "Platforms TBA"}
            ${saved && countdown(game) ? `<p>${countdown(game)}</p>` : ""}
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
  if (filteredGames.length > visibleCount) gameGrid.insertAdjacentHTML("beforeend", `<button class="load-more" data-more>Show more (${visibleCount} of ${filteredGames.length})</button>`);
}

function updateStatistics() {
  const total = document.getElementById("totalGames");
  const upcoming = document.getElementById("upcomingGames");
  const monthly = document.getElementById("monthlyGames");
  const saved = document.getElementById("watchlistCount");

  const now = new Date();

  const upcomingGames = games.filter(game =>
    isUpcoming(game)
  );

  const monthlyGames = games.filter(game => {
    if (!game.release_date || game.release_date_precision !== "day" || game.release_date_status !== "confirmed" || !isUpcoming(game)) return false;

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

let featuredIndex=0, featuredTimer;
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
function cover(g){return typeof g.cover_image==='string' && /^https?:\/\//i.test(g.cover_image) ? `<img src="${escapeHTML(g.cover_image)}" alt="${escapeHTML(g.title)}" loading="lazy">` : '<span class="game-art-placeholder">GL</span>';}
function renderFeaturedGame(){
 const el=document.getElementById('featuredGame'); if(!el)return;
 const list=games.filter(isUpcoming).sort((a,b)=>(b.popularity_score??-1)-(a.popularity_score??-1)).slice(0,6); if(!list.length){el.textContent='No featured games available';return;}
 const g=list[featuredIndex%list.length]; const landscape=[g.landscape_image,g.artwork_image,...(Array.isArray(g.screenshots)?g.screenshots:[])].find(x=>typeof x==='string'&&/^https?:\/\//i.test(x)); el.innerHTML=`<div class="hero-art${landscape?' landscape':''}">${landscape?`<img src="${escapeHTML(landscape)}" alt="${escapeHTML(g.title)}">`:cover(g)}</div><div class="hero-copy"><span class="featured-tag">CATALOGUE SPOTLIGHT · ${featuredIndex%list.length+1}/${list.length}</span><h2>${escapeHTML(g.title)}</h2><p>${escapeHTML(gameDate(g))} · ${escapeHTML(g.platforms.join(' · '))}</p><p>${countdown(g)}</p><button class="primary-button" data-detail="${escapeHTML(g.id)}">View details</button> <button class="watch-button" data-watch="${escapeHTML(g.id)}">${watchlist.includes(g.id)?'✓ Saved':'+ Watchlist'}</button><div class="hero-controls"><button data-hero="-1" aria-label="Previous featured game">←</button><button data-hero="1" aria-label="Next featured game">→</button><button data-pause aria-label="Toggle featured autoplay">${featuredTimer?'Ⅱ':'▶'}</button></div></div>`;
}
function startHero(){if(featuredTimer||reducedMotion.matches||!document.getElementById('featuredGame'))return;featuredTimer=setInterval(()=>{if(!document.hidden&&!document.getElementById('featuredGame').matches(':hover,:focus-within')){featuredIndex++;renderFeaturedGame();}},10000);}
function renderDiscovery(){const root=document.getElementById('discoveryRows');if(!root)return;const all=games.filter(isUpcoming);const ranked=[...all].sort((a,b)=>(b.popularity_score??-1)-(a.popularity_score??-1));const now=new Date();const days=g=>g.release_date_precision==='day'&&g.release_date_status==='confirmed'?(new Date(g.release_date+'T23:59:59')-now)/86400000:Infinity;const groups=[['Most anticipated',ranked,'popular'],['Launching this week',ranked.filter(g=>days(g)>=0&&days(g)<=7),'calendar'],['Confirmed releases this month',ranked.filter(g=>days(g)>=0&&g.release_date?.slice(0,7)===`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`),'calendar'],['Expected this month (unverified)',ranked.filter(g=>g.release_date?.slice(0,7)===`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`&&g.release_date_precision==='day'&&g.release_date_status!=='confirmed'),'calendar'],['Upcoming AAA',ranked.filter(g=>g.release_type==='AAA'),'upcoming'],['Upcoming indie',ranked.filter(g=>(g.genre||[]).includes('Indie')||g.release_type==='Indie'),'upcoming'],['Release date TBA',ranked.filter(g=>!g.release_date),'upcoming']];root.innerHTML=groups.filter(x=>x[1].length).map(([title,items,url])=>`<section class="discovery-section"><div class="section-heading"><h2>${title}</h2><a class="text-link" href="pages/${url}.html">Explore →</a></div><div class="discovery-track" tabindex="0" aria-label="${title}">${items.slice(0,12).map(g=>`<button class="discovery-card" data-detail="${escapeHTML(g.id)}"><div class="game-art">${cover(g)}</div><strong>${escapeHTML(g.title)}</strong><small>${escapeHTML(gameDate(g))}</small></button>`).join('')}</div></section>`).join('');}
document.addEventListener('click',e=>{if(e.target.closest('#gameGrid'))return;const d=e.target.closest('[data-detail]');if(d)showDetails(d.dataset.detail);const w=e.target.closest('[data-watch]');if(w){toggleWatchlist(w.dataset.watch);renderFeaturedGame();}const h=e.target.closest('[data-hero]');if(h){featuredIndex=Math.max(0,featuredIndex+Number(h.dataset.hero)+6);renderFeaturedGame();}if(e.target.closest('[data-pause]')){if(featuredTimer){clearInterval(featuredTimer);featuredTimer=null;}else startHero();renderFeaturedGame();}});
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
  if (event.target.closest("[data-more]")) { visibleCount += 24; renderGames(); return; }
  const detail = event.target.closest("[data-detail]");
  if (detail) { showDetails(detail.dataset.detail); return; }
  const button = event.target.closest("[data-watch]");
  if (!button) return;

  toggleWatchlist(button.dataset.watch);
});

const resetRender = () => { visibleCount = 24; renderGames(); };
let genreFilter;
gameSearch?.addEventListener("input", () => { if(globalSearch) globalSearch.value = gameSearch.value; resetRender(); });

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
let calendarDate = new Date();
calendarDate.setDate(1);

const calendarGrid = document.getElementById("calendarGrid");
const calendarList = document.getElementById("calendarList");
const calendarMonth = document.getElementById("calendarMonth");

function getCalendarReleases() {
  return games.filter(game => {
    const dateStatus = game.release_date_status;

    return (
      isUpcoming(game) &&
      game.release_date && game.release_date_precision === "day" &&
      (dateStatus === "confirmed" || dateStatus === "estimated")
    );
  });
}

function renderCalendar() {
  if (!calendarGrid) return;

  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();

  const monthName = calendarDate.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric"
  });

  if (calendarMonth) {
    calendarMonth.textContent = monthName;
  }

  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // Convert Sunday-first JavaScript numbering to Monday-first.
  const startingOffset = (firstDay.getDay() + 6) % 7;

  const releases = getCalendarReleases();

  const releasesByDate = {};

  releases.forEach(game => {
    const date = game.release_date;

    if (!releasesByDate[date]) {
      releasesByDate[date] = [];
    }

    releasesByDate[date].push(game);
  });

  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  let html = weekdays.map(day => `
    <div class="calendar-weekday">${day}</div>
  `).join("");

  for (let i = 0; i < startingOffset; i++) {
    html += `<div class="calendar-day calendar-empty"></div>`;
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateString = [
      year,
      String(month + 1).padStart(2, "0"),
      String(day).padStart(2, "0")
    ].join("-");

    const dayReleases = releasesByDate[dateString] || [];

    const today = new Date();
    const isToday =
      today.getFullYear() === year &&
      today.getMonth() === month &&
      today.getDate() === day;

    const releaseMarkup = dayReleases.slice(0, 2).map(game => {
      const type = game.release_date_status;

      return `
        <div class="calendar-game ${type}"
             title="${escapeHTML(game.title)}">
          ${escapeHTML(game.title)}
        </div>
      `;
    }).join("");

    const extraCount = dayReleases.length > 2
      ? `<span class="calendar-more">+${dayReleases.length - 2} more</span>`
      : "";

    html += `
      <div class="calendar-day ${isToday ? "today" : ""}">
        <span class="calendar-day-number">${day}</span>
        <div class="calendar-day-releases">
          ${releaseMarkup}
          ${extraCount}
        </div>
      </div>
    `;
  }

  const totalCells = startingOffset + daysInMonth;
  const remainingCells = (7 - (totalCells % 7)) % 7;

  for (let i = 0; i < remainingCells; i++) {
    html += `<div class="calendar-day calendar-empty"></div>`;
  }

  calendarGrid.innerHTML = html;

  renderCalendarList(releases, year, month);
}

function renderCalendarList(releases, year, month) {
  if (!calendarList) return;

  const monthlyReleases = releases
    .filter(game => {
      const parts = game.release_date.split("-").map(Number);

      return parts[0] === year && parts[1] === month + 1;
    })
    .sort((a, b) =>
      a.release_date.localeCompare(b.release_date)
    );

  if (monthlyReleases.length === 0) {
    calendarList.innerHTML = `
      <p class="empty-state">
        No confirmed or estimated releases available for this month.
      </p>
    `;
    return;
  }

  calendarList.innerHTML = monthlyReleases.map(game => `
    <article class="calendar-release-item">
      <div class="calendar-release-date">
        <strong>${Number(game.release_date.split("-")[2])}</strong>
        <span>${escapeHTML(
          new Date(game.release_date + "T12:00:00")
            .toLocaleDateString(undefined, { month: "short" })
        )}</span>
      </div>

      <div class="calendar-cover">${cover(game)}</div><div class="calendar-release-info">
        <h3>${escapeHTML(game.title)}</h3>
        <p>${(game.platforms || []).map(escapeHTML).join(" · ") || "Platforms TBA"}</p>
      </div>

      <span class="calendar-status ${game.release_date_status}">
        ${game.release_date_status === "confirmed"
          ? "Confirmed"
          : "Estimated"}
      </span>
    </article>
  `).join("");
}

document.getElementById("prevMonth")?.addEventListener("click", () => {
  calendarDate.setMonth(calendarDate.getMonth() - 1);
  renderCalendar();
});

document.getElementById("nextMonth")?.addEventListener("click", () => {
  calendarDate.setMonth(calendarDate.getMonth() + 1);
  renderCalendar();
});

document.getElementById("todayMonth")?.addEventListener("click", () => {
  calendarDate = new Date();
  calendarDate.setDate(1);
  renderCalendar();
});

// Load the catalogue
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

    games = data.games.map(g => ({...g, platforms: [...new Set((g.platforms || []).map(platformName))]}));
    if (platformFilter) {
      platformFilter.innerHTML = '<option value="all">All platforms</option>' + [...new Set(games.flatMap(g => g.platforms))].sort().map(p => `<option>${escapeHTML(p)}</option>`).join('');
      genreFilter = document.createElement('select'); genreFilter.setAttribute('aria-label','Filter by genre');
      genreFilter.innerHTML = '<option value="all">All genres</option>' + [...new Set(games.flatMap(g => g.genre || []))].sort().map(p => `<option>${escapeHTML(p)}</option>`).join('');
      platformFilter.after(genreFilter); genreFilter.addEventListener('change',resetRender);
    }
    if (gameGrid && data.metadata?.last_updated) { const stamp = document.createElement('p'); stamp.className = 'update-stamp'; stamp.textContent = 'Catalogue updated: ' + new Date(data.metadata.last_updated).toLocaleString(); gameGrid.before(stamp); }
    renderRecent();
    const requested = new URLSearchParams(location.search).get('game'); if(requested) showDetails(requested);

    renderGames();
    startHero(); renderFeaturedGame(); renderDiscovery();
    updateStatistics();
    renderCalendar();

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

    if (calendarGrid) {
      calendarGrid.innerHTML = `
        <p class="empty-state">Unable to load release calendar data.</p>
      `;
    }
  }
}

function renderRecent() {
  if(page !== 'home') return;
  let recent = []; try { recent = JSON.parse(localStorage.getItem('glRecent') || '[]'); } catch {}
  document.getElementById('recentGames')?.remove();
  const found = recent.map(id => games.find(g => g.id === id)).filter(Boolean);
  if (!found.length || !gameGrid) return;
  const section = document.createElement('section'); section.id = 'recentGames'; section.className = 'recent-games';
  section.innerHTML = '<h2>Recently viewed</h2>' + found.map(g => `<button class="detail-link" data-recent="${escapeHTML(g.id)}">${escapeHTML(g.title)}</button>`).join('');
  gameGrid.parentElement.after(section); section.addEventListener('click', e => {const b=e.target.closest('[data-recent]'); if(b) showDetails(b.dataset.recent);});
}
function showDetails(id) {
  const g = games.find(g => g.id === id); if(!g) return;
  let recent = []; try {recent=JSON.parse(localStorage.getItem('glRecent')||'[]');} catch {}
  localStorage.setItem('glRecent',JSON.stringify([id,...recent.filter(x=>x!==id)].slice(0,8))); renderRecent();
  document.getElementById('gameDetails')?.remove();
  const d = document.createElement('dialog'); d.id='gameDetails'; d.className='game-details';
  d.innerHTML = `<button class="detail-close" aria-label="Close details">×</button><div class="detail-cover">${cover(g)}</div><h2>${escapeHTML(g.title)}</h2><p>${escapeHTML(gameDate(g))}</p><p>${escapeHTML(g.platforms.join(' · '))}</p><p>${escapeHTML(g.developer || 'Developer TBA')} · ${escapeHTML(g.publisher || 'Publisher TBA')}</p><p>${escapeHTML(g.description || 'No description available.')}</p><button class="detail-share">Copy game link</button>`;
  document.body.append(d); d.querySelector('.detail-close').onclick=()=>d.close(); d.querySelector('.detail-share').onclick=async e=>{const url=new URL(location.href);url.searchParams.set('game',id);try{await navigator.clipboard.writeText(url.href);e.target.textContent='Copied';}catch{e.target.textContent='Copy failed';}}; d.showModal();
}
document.addEventListener('pointermove',e=>{const c=e.target.closest('.game-card,.discovery-card');if(c){const r=c.getBoundingClientRect();c.style.setProperty('--mx',`${e.clientX-r.left}px`);c.style.setProperty('--my',`${e.clientY-r.top}px`);}});
document.addEventListener('error',e=>{if(e.target.tagName==='IMG'&&e.target.closest('.game-art,.hero-art,.detail-cover,.calendar-cover')){e.target.replaceWith(Object.assign(document.createElement('span'),{className:'game-art-placeholder',textContent:'GL'}));}},true);
window.addEventListener('scroll',()=>{const max=document.documentElement.scrollHeight-innerHeight;document.querySelector('.scroll-progress')?.style.setProperty('width',`${max>0?scrollY/max*100:0}%`);},{passive:true});
if(!gameGrid)globalSearch?.addEventListener('keydown',e=>{if(e.key==='Enter')location.href=(location.pathname.includes('/pages/')?'':'pages/')+'upcoming.html?q='+encodeURIComponent(globalSearch.value);});
if(globalSearch)globalSearch.value=new URLSearchParams(location.search).get('q')||'';
if(gameGrid||document.getElementById('releaseCalendar')||document.body.dataset.page==='calendar')initializeGameLaunch();

