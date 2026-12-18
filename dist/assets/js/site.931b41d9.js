/* SwitchHack: theme toggle, firmware picker, games filter, activity dates, and reduced motion. */

const root = document.documentElement;

/* Theme. The first paint is set inline in <head>; this only handles the button. */
const toggle = document.querySelector("[data-theme-toggle]");
if (toggle) {
  const sync = () => toggle.setAttribute("aria-pressed", String(root.dataset.theme === "dark"));
  sync();
  toggle.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    root.dataset.themePref = next;
    root.style.colorScheme = next;
    try {
      localStorage.setItem("s2s-theme", next);
    } catch {
      /* Private mode: the choice lasts for this page only. */
    }
    sync();
  });
}

/* Firmware picker. "/#fw=23.0.1" opens the page on that answer. */
const keys = [...document.querySelectorAll("[data-fw]")];
const results = [...document.querySelectorAll("[data-res]")];
const choose = (value) => {
  if (!keys.some((key) => key.dataset.fw === value)) return false;
  keys.forEach((key) => key.setAttribute("aria-pressed", String(key.dataset.fw === value)));
  results.forEach((result) => (result.hidden = result.dataset.res !== value));
  return true;
};
keys.forEach((key) => key.addEventListener("click", () => choose(key.dataset.fw)));

const fromHash = () => {
  const match = /^#fw=(.+)$/.exec(location.hash);
  if (match && choose(decodeURIComponent(match[1]))) document.getElementById("check").scrollIntoView();
  // Preserve bookmarks to the former Sources section on Method.
  if (location.pathname === "/method/" && location.hash === "#sources") {
    location.replace("/sources/");
    return;
  }
  const fold = location.hash && document.getElementById(location.hash.slice(1));
  if (fold instanceof HTMLDetailsElement) fold.open = true;
};
addEventListener("hashchange", fromHash);
fromHash();

/* Games list: search by name and narrow by platform. */
const search = document.querySelector("[data-search]");
if (search) {
  const games = [...document.querySelectorAll("[data-game]")];
  const filters = [...document.querySelectorAll("[data-filter]")];
  const plain = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const matches = {
    all: () => true,
    switch: (game) => game.dataset.switch === "yes",
    pc: (game) => ["playable", "perfect"].includes(game.dataset.pc),
  };
  let active = "all";
  const update = () => {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const game of games) {
      const name = plain(game.dataset.game);
      game.hidden = !(matches[active](game) && words.every((word) => name.includes(word)));
      if (!game.hidden) shown += 1;
    }
    filters.forEach((filter) => filter.setAttribute("aria-pressed", String(filter.dataset.filter === active)));
    document.querySelector("[data-none]").hidden = shown > 0;
    document.querySelector("[data-count]").textContent = `${shown} ${shown === 1 ? "game" : "games"}`;
  };
  search.addEventListener("input", update);
  filters.forEach((filter) => filter.addEventListener("click", () => {
    active = filter.dataset.filter;
    update();
  }));
  document.querySelector("[data-clear]").addEventListener("click", () => {
    search.value = "";
    active = "all";
    update();
    search.focus();
  });
}

/* Activity dates say "Today" and "Yesterday". The data is dated in UTC, so the labels are too. */
const dayKey = (back) => new Date(Date.now() - back * 864e5).toISOString().slice(0, 10);
const nearDays = { [dayKey(0)]: "Today", [dayKey(1)]: "Yesterday" };
document.querySelectorAll("time[data-day]").forEach((time) => {
  if (nearDays[time.dateTime]) time.textContent = nearDays[time.dateTime];
});

/* Animated art holds its first frame when the visitor prefers reduced motion. */
const still = matchMedia("(prefers-reduced-motion: reduce)");
const applyMotion = () =>
  document.querySelectorAll("video").forEach((video) => {
    if (still.matches) {
      video.pause();
      video.currentTime = 0;
    } else {
      video.play().catch(() => {});
    }
  });
still.addEventListener("change", applyMotion);
applyMotion();

/* Show the age of the page the visitor actually loaded. The status API
   separately tracks the last successful data check and editorial review. */
const freshness = document.querySelector("[data-built-at]");
if (freshness) {
  const stamp = freshness.dataset.builtAt;
  const built = new Date(stamp);
  const valid = Number.isFinite(built.getTime()) && built.toISOString().replace(".000Z", "Z") === stamp;
  const check = document.querySelector("[data-project-check]");
  const updateAge = () => {
    if (check) check.hidden = Date.now() - Date.parse(check.dataset.projectCheck) <= 2 * 3600000;
    const minutes = Math.floor((Date.now() - built.getTime()) / 60000);
    const known = valid && minutes >= 0;
    const fresh = known && minutes < 1440;
    const age = minutes < 60 ? minutes + "m" : fresh ? Math.floor(minutes / 60) + "h" : Math.floor(minutes / 1440) + "d";
    const relative = minutes === 0 ? "just now" : `${age} ago`;
    const label = known ? `Updated ${relative}` : "Update time unavailable";
    freshness.classList.toggle("known", known);
    freshness.classList.toggle("fresh", fresh);
    freshness.setAttribute("aria-label", label);
    freshness.querySelector(".full").textContent = label;
    freshness.querySelector(".short").textContent = known ? relative : "No time";
    if (known) freshness.dateTime = stamp;
    else freshness.removeAttribute("datetime");
  };
  updateAge();
  setInterval(updateAge, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) updateAge(); });
}

/* The project navigation still works as ordinary anchors without JS. */
const ways = [...document.querySelectorAll(".game-detail .way a")];
if (ways.length) {
  const sections = ways.map(link => document.getElementById(link.hash.slice(1)));
  const markWay = () => {
    const selected = sections.find(el => el.matches(":target") && el.getBoundingClientRect().top >= 45 && el.getBoundingClientRect().top < innerHeight)
      || sections.filter(el => el.getBoundingClientRect().top <= 134).at(-1) || sections[0];
    for (const link of ways) {
      if (link.hash.slice(1) === selected.id) link.setAttribute("aria-current","location");
      else link.removeAttribute("aria-current");
    }
  };
  addEventListener("scroll",markWay,{passive:true});
  addEventListener("hashchange",markWay);
  markWay();
}
