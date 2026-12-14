/* S2 Signal — progressive enhancements.
   Vanilla ES module. No dependencies, no third-party calls. */

const doc = document;
const html = doc.documentElement;

const qs = (selector, root = doc) => root.querySelector(selector);
const qsa = (selector, root = doc) => Array.from(root.querySelectorAll(selector));

const safe = (name, fn) => {
  try {
    fn();
  } catch (error) {
    if (window.console && console.warn) console.warn(`S2 Signal: ${name} enhancement skipped`, error);
  }
};

const esc = (value) =>
  String(value == null ? "" : value).replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });

const normalize = (value) =>
  String(value == null ? "" : value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const normalizeCode = (value) => String(value == null ? "" : value).toLowerCase().replace(/[^a-z0-9]/g, "");

const STATE_LABELS = {
  yes: "Yes",
  partly: "Partly",
  no: "No",
  wait: "Wait",
  unverified: "Unverified",
};
const GAME_LABELS = {
  perfect: "Perfect",
  playable: "Playable",
  ingame: "In-game",
  intro: "Intro",
  loads: "Loads",
  nothing: "Nothing",
  unknown: "Unknown",
};
const FORMAT_LABELS = {
  complete: "Complete on cart",
  "key-card": "Key card",
  "download-required": "Download required",
  unknown: "Unknown",
};

const stateTag = (state, kind = "answer") => {
  const label = kind === "game" ? GAME_LABELS[state] || "Unknown" : STATE_LABELS[state] || "Unknown";
  return `<span class="state-tag is-${esc(state)}">${esc(label)}</span>`;
};
const formatTag = (format) =>
  `<span class="format-tag is-${esc(format)}">${esc(FORMAT_LABELS[format] || "Unknown")}</span>`;

/* -------------------------------------------------------------------------
   Header
   ------------------------------------------------------------------------- */

safe("header", () => {
  const header = qs(".site-header");
  if (!header) return;
  const update = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
  update();
  window.addEventListener("scroll", update, { passive: true });
});

/* -------------------------------------------------------------------------
   Theme
   ------------------------------------------------------------------------- */

safe("theme", () => {
  const root = qs("[data-theme-switch]");
  const buttons = qsa("[data-theme-choice]");
  if (!buttons.length) return;

  const media = window.matchMedia("(prefers-color-scheme: light)");

  const apply = (preference) => {
    const pref = ["dark", "light", "system"].includes(preference) ? preference : "light";
    const resolved = pref === "system" ? (media.matches ? "light" : "dark") : pref;
    html.dataset.theme = resolved;
    html.dataset.themePref = pref;
    html.style.colorScheme = resolved;
    buttons.forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === pref));
    });
  };

  let stored = "light";
  try {
    stored = window.localStorage.getItem("s2s-theme") || "light";
  } catch (error) {
    stored = "light";
  }
  apply(stored);

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const pref = button.dataset.themeChoice;
      apply(pref);
      try {
        window.localStorage.setItem("s2s-theme", pref);
      } catch (error) {
        /* private mode: keep the choice for this page only */
      }
      if (root) root.open = false;
      button.focus({ preventScroll: true });
    });
  });

  const sync = () => {
    if (html.dataset.themePref === "system") apply("system");
  };
  if (typeof media.addEventListener === "function") media.addEventListener("change", sync);
  else if (typeof media.addListener === "function") media.addListener(sync);

  doc.addEventListener("click", (event) => {
    if (!root || !root.open) return;
    if (!root.contains(event.target)) root.open = false;
  });
  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && root && root.open) {
      root.open = false;
      const summary = qs("summary", root);
      if (summary) summary.focus();
    }
  });
});

/* -------------------------------------------------------------------------
   Firmware chooser (home + check)
   ------------------------------------------------------------------------- */

safe("firmware", () => {
  qsa("[data-fw-group]").forEach((group) => {
    const buttons = qsa("[data-fw]", group);
    const panels = qsa("[data-fw-panel]", group);
    const mode = group.dataset.fwMode || "hash";
    const region = qs("[data-fw-result]", group);
    if (!buttons.length || !panels.length) return;

    const values = buttons.map((button) => button.dataset.fw);
    let current = values[0];

    const paint = (value) => {
      current = values.includes(value) ? value : values[0];
      buttons.forEach((button) => {
        const selected = button.dataset.fw === current;
        button.setAttribute("aria-pressed", String(selected));
        button.tabIndex = selected ? 0 : -1;
      });
      panels.forEach((panel) => {
        panel.hidden = panel.dataset.fwPanel !== current;
      });
      group.dataset.selected = current;
      if (region) region.setAttribute("data-current", current);
    };

    const updateUrl = (value) => {
      try {
        if (mode === "query") {
          const url = new URL(window.location.href);
          if (value && value !== values[0]) url.searchParams.set("fw", value);
          else url.searchParams.delete("fw");
          const next = `${url.pathname}${url.search}${url.hash}`;
          window.history.replaceState(null, "", next);
        } else if (mode === "hash") {
          const next = `#fw=${encodeURIComponent(value)}`;
          if (window.location.hash !== next) window.history.replaceState(null, "", next);
        }
      } catch (error) {
        /* history may be unavailable in embedded contexts */
      }
    };

    const select = (value, options = {}) => {
      paint(value);
      if (options.url !== false) updateUrl(current);
      if (options.announce && region) region.setAttribute("aria-live", "polite");
    };

    buttons.forEach((button, index) => {
      button.addEventListener("click", () => select(button.dataset.fw));
      button.addEventListener("keydown", (event) => {
        const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
        if (!keys.includes(event.key)) return;
        event.preventDefault();
        let next = index;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % buttons.length;
        if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + buttons.length) % buttons.length;
        if (event.key === "Home") next = 0;
        if (event.key === "End") next = buttons.length - 1;
        const target = buttons[next];
        select(target.dataset.fw, { announce: true });
        target.focus({ preventScroll: true });
      });
    });

    const initial = (() => {
      try {
        if (mode === "query") return new URLSearchParams(window.location.search).get("fw");
        const match = /(?:^|[#&])fw=([^&]+)/.exec(window.location.hash);
        return match ? decodeURIComponent(match[1]) : null;
      } catch (error) {
        return null;
      }
    })();

    paint(values.includes(initial) ? initial : values[0]);

    if (mode === "hash") {
      window.addEventListener("hashchange", () => {
        const match = /(?:^|[#&])fw=([^&]+)/.exec(window.location.hash);
        if (!match) return;
        const value = decodeURIComponent(match[1]);
        if (values.includes(value)) paint(value);
      });
    }

    const startOver = qs("[data-start-over]", group);
    if (startOver) {
      startOver.addEventListener("click", () => {
        select(values[0], { announce: true });
        const first = buttons[0];
        if (first) first.focus({ preventScroll: true });
      });
    }
  });
});

/* -------------------------------------------------------------------------
   Home game search
   ------------------------------------------------------------------------- */

safe("game-search", () => {
  const input = qs("[data-game-search]");
  const results = qs("[data-game-results]");
  if (!input || !results) return;

  const status = qs("[data-search-status]");
  let games = null;
  let matches = [];
  let active = -1;

  const setStatus = (text) => {
    if (status) status.textContent = text;
  };

  const close = () => {
    results.innerHTML = "";
    results.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  };

  const render = () => {
    const query = normalize(input.value);
    if (!query) {
      close();
      setStatus(games ? `${games.length} games indexed.` : "");
      return;
    }
    if (!games) {
      results.innerHTML = `<p class="search-empty">Search unavailable. Open a popular game below.</p>`;
      results.hidden = false;
      input.setAttribute("aria-expanded", "true");
      setStatus("Live filtering unavailable. Popular links still work.");
      active = -1;
      return;
    }
    matches = games
      .filter((game) => {
        const haystack = normalize([game.name, ...(game.aliases || [])].join(" "));
        return haystack.includes(query);
      })
      .slice(0, 5);

    if (!matches.length) {
      results.innerHTML = `<p class="search-empty">No game matches “${esc(input.value.trim())}”. Try a shorter name.</p>`;
      results.hidden = false;
      input.setAttribute("aria-expanded", "true");
      setStatus("0 matches");
      active = -1;
      return;
    }

    results.innerHTML = matches
      .map((game, index) => {
        const year = game.releasedOn ? game.releasedOn.slice(0, 4) : "Year unknown";
        return `<a class="search-result" role="option" id="search-option-${index}" href="/games/${esc(game.slug)}/" data-result-index="${index}">
          <span class="search-result-title">${esc(game.name)}<span>${esc(year)} · ${esc(game.publisher)}</span></span>
          ${stateTag(game.switchLane.state, "answer")}
          ${stateTag(game.pcLane.state, "game")}
          ${formatTag(game.physical.format)}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>
        </a>`;
      })
      .join("");
    results.hidden = false;
    input.setAttribute("aria-expanded", "true");
    setStatus(`${matches.length} ${matches.length === 1 ? "match" : "matches"}`);
    active = -1;
  };

  const move = (direction) => {
    const options = qsa("[role='option']", results);
    if (!options.length) return;
    active = (active + direction + options.length) % options.length;
    const target = options[active];
    target.classList.add("is-active");
    options.forEach((option) => {
      if (option !== target) option.classList.remove("is-active");
    });
    input.setAttribute("aria-activedescendant", target.id);
  };

  const openActive = () => {
    const options = qsa("[role='option']", results);
    if (active >= 0 && options[active]) window.location.href = options[active].getAttribute("href");
  };

  input.addEventListener("input", render);
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (results.hidden) render();
      move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Enter") {
      if (active >= 0) {
        event.preventDefault();
        openActive();
      }
    } else if (event.key === "Escape") {
      close();
      setStatus(games ? `${games.length} games indexed.` : "");
    }
  });

  results.addEventListener("keydown", (event) => {
    const options = qsa("[role='option']", results);
    const index = options.indexOf(doc.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = options[(index + 1) % options.length];
      if (next) next.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = options[(index - 1 + options.length) % options.length];
      if (next) next.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
      input.focus();
    }
  });

  input.addEventListener("blur", () => {
    window.setTimeout(() => {
      if (!results.contains(doc.activeElement)) close();
    }, 160);
  });

  fetch("/data/games.json", { headers: { Accept: "application/json" } })
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then((payload) => {
      games = Array.isArray(payload.games) ? payload.games : [];
      setStatus(`${games.length} games indexed.`);
      if (input.value.trim()) render();
    })
    .catch(() => {
      games = null;
      setStatus("Live filtering unavailable. Popular links still work.");
      if (input.value.trim()) {
        results.innerHTML = `<p class="search-empty">Search unavailable. Open a popular game below.</p>`;
        results.hidden = false;
        input.setAttribute("aria-expanded", "true");
      }
    });
});

/* -------------------------------------------------------------------------
   Games index filters
   ------------------------------------------------------------------------- */

safe("games-index", () => {
  const form = qs("[data-games-index]");
  if (!form) return;

  const table = qs("[data-game-table]", form);
  const rows = qsa("[data-game-row]", form);
  const input = qs("[data-games-search]", form);
  const count = qs("[data-games-count]", form);
  const empty = qs("[data-games-empty]", form);
  const emptyQuery = qs("[data-empty-query]", form);
  const toggle = qs("[data-filters-toggle]", form);
  const rail = qs(".filter-rail", form);
  const badge = qs("[data-filter-count]", form);
  const sortSelect = qs("[data-games-sort]", form);
  const viewButtons = qsa("button[data-view]", form);
  const groups = {
    sw: qsa("[data-filter='switch']", form),
    pc: qsa("[data-filter='pc']", form),
    ph: qsa("[data-filter='physical']", form),
    year: qsa("[data-filter='year']", form),
  };

  const defaults = { q: "", sw: "all", pc: "all", ph: "all", year: "all", sort: "popular", view: "cards" };
  const params = new URLSearchParams(window.location.search);
  const state = { ...defaults };

  ["q", "sw", "pc", "ph", "year", "sort", "view"].forEach((key) => {
    const value = params.get(key);
    if (value) state[key] = value;
  });

  if (!state.view) state.view = "cards";

  input.value = state.q;

  const paintKeys = () => {
    Object.entries(groups).forEach(([key, buttons]) => {
      buttons.forEach((button) => {
        button.setAttribute("aria-pressed", String(button.dataset.value === state[key]));
      });
    });
    if (sortSelect) sortSelect.value = state.sort;
    viewButtons.forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.view === state.view));
    });
  };

  const syncUrl = () => {
    const next = new URLSearchParams();
    if (state.q) next.set("q", state.q);
    ["sw", "pc", "ph", "year"].forEach((key) => {
      if (state[key] !== "all") next.set(key, state[key]);
    });
    if (state.sort !== "checked") next.set("sort", state.sort);
    if (state.view) next.set("view", state.view);
    const query = next.toString();
    const url = `${window.location.pathname}${query ? `?${query}` : ""}`;
    try {
      window.history.replaceState(null, "", url);
    } catch (error) {
      /* ignore */
    }
  };

  const sortRows = () => {
    const sorted = rows.slice().sort((a, b) => {
      if (state.sort === "name") return a.dataset.name.localeCompare(b.dataset.name);
      const salesDiff = Number(b.dataset.sales || 0) - Number(a.dataset.sales || 0);
      return salesDiff || a.dataset.name.localeCompare(b.dataset.name);
    });
    sorted.forEach((row) => table.appendChild(row));
  };

  const apply = () => {
    const query = normalize(state.q);
    let visible = 0;

    rows.forEach((row) => {
      const haystack = normalize(`${row.dataset.name} ${row.dataset.aliases || ""}`);
      const show =
        (!query || haystack.includes(query)) &&
        (state.sw === "all" || row.dataset.switch === state.sw) &&
        (state.pc === "all" || row.dataset.pc === state.pc) &&
        (state.ph === "all" || row.dataset.physical === state.ph) &&
        (state.year === "all" || row.dataset.year === state.year);
      row.hidden = !show;
      if (show) visible += 1;
    });

    sortRows();

    if (count) count.innerHTML = `Showing <strong>${visible}</strong> of ${rows.length} games`;
    if (empty) empty.hidden = visible !== 0;
    if (emptyQuery) {
      emptyQuery.textContent = state.q
        ? `Nothing matches “${state.q}” with those filters.`
        : "No games match those filters.";
    }

    const activeCount =
      (state.sw !== "all" ? 1 : 0) +
      (state.pc !== "all" ? 1 : 0) +
      (state.ph !== "all" ? 1 : 0) +
      (state.year !== "all" ? 1 : 0);
    if (badge) {
      badge.textContent = String(activeCount);
      badge.hidden = activeCount === 0;
    }

    table.setAttribute("data-view", state.view);
    paintKeys();
    syncUrl();
  };

  input.addEventListener("input", () => {
    state.q = input.value;
    apply();
  });

  Object.entries(groups).forEach(([key, buttons]) => {
    buttons.forEach((button) => {
      button.addEventListener("click", () => {
        state[key] = button.dataset.value;
        apply();
      });
    });
  });

  if (sortSelect) {
    sortSelect.addEventListener("change", () => {
      state.sort = sortSelect.value;
      apply();
    });
  }

  viewButtons.forEach((button) => {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      apply();
    });
  });

  if (toggle && rail) {
    toggle.addEventListener("click", () => {
      const open = rail.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
  }

  qsa("[data-clear-games]", form).forEach((button) => {
    button.addEventListener("click", () => {
      Object.assign(state, { q: "", sw: "all", pc: "all", ph: "all", year: "all", sort: "popular" });
      input.value = "";
      apply();
      input.focus();
    });
  });

  apply();
});

/* -------------------------------------------------------------------------
   Projects filter
   ------------------------------------------------------------------------- */

safe("projects", () => {
  const board = qs("[data-project-board]");
  if (!board) return;
  const tiles = qsa("[data-project-kind]", board);
  const keys = qsa("[data-project-filter]");
  const count = qs("[data-project-count]");
  const empty = qs("[data-projects-empty]");
  const params = new URLSearchParams(window.location.search);
  let current = params.get("kind") || "all";

  const apply = () => {
    let visible = 0;
    tiles.forEach((tile) => {
      const show = current === "all" || tile.dataset.projectKind === current;
      tile.hidden = !show;
      if (show) visible += 1;
    });
    keys.forEach((key) => key.setAttribute("aria-pressed", String(key.dataset.projectFilter === current)));
    if (count) count.innerHTML = `Showing <strong>${visible}</strong> of ${tiles.length} projects`;
    if (empty) empty.hidden = visible !== 0;
    const query = current === "all" ? "" : `?kind=${encodeURIComponent(current)}`;
    try {
      window.history.replaceState(null, "", `${window.location.pathname}${query}`);
    } catch (error) {
      /* ignore */
    }
  };

  keys.forEach((key) => {
    key.addEventListener("click", () => {
      current = key.dataset.projectFilter;
      apply();
    });
  });

  qsa("[data-clear-projects]").forEach((button) => {
    button.addEventListener("click", () => {
      current = "all";
      apply();
    });
  });

  apply();
});

/* -------------------------------------------------------------------------
   Physical index filter
   ------------------------------------------------------------------------- */

safe("physical", () => {
  const table = qs("[data-physical-table]");
  if (!table) return;
  const rows = qsa("[data-physical-row]", table);
  const keys = qsa("[data-physical-filter]");
  const count = qs("[data-physical-count]");
  const empty = qs("[data-physical-empty]");
  const params = new URLSearchParams(window.location.search);
  const state = {
    format: params.get("format") || "all",
    offline: params.get("offline") || "all",
  };

  const apply = () => {
    let visible = 0;
    rows.forEach((row) => {
      const show =
        (state.format === "all" || row.dataset.physicalFormat === state.format) &&
        (state.offline === "all" || row.dataset.physicalOffline === state.offline);
      row.hidden = !show;
      if (show) visible += 1;
    });
    keys.forEach((key) => {
      key.setAttribute("aria-pressed", String(key.dataset.value === state[key.dataset.physicalFilter]));
    });
    if (count) count.innerHTML = `Showing <strong>${visible}</strong> of ${rows.length} titles`;
    if (empty) empty.hidden = visible !== 0;
    const query = new URLSearchParams();
    if (state.format !== "all") query.set("format", state.format);
    if (state.offline !== "all") query.set("offline", state.offline);
    const suffix = query.toString();
    try {
      window.history.replaceState(null, "", `${window.location.pathname}${suffix ? `?${suffix}` : ""}`);
    } catch (error) {
      /* ignore */
    }
  };

  keys.forEach((key) => {
    key.addEventListener("click", () => {
      state[key.dataset.physicalFilter] = key.dataset.value;
      apply();
    });
  });

  qsa("[data-clear-physical]").forEach((button) => {
    button.addEventListener("click", () => {
      state.format = "all";
      state.offline = "all";
      apply();
    });
  });

  apply();
});

/* -------------------------------------------------------------------------
   Ban ledger
   ------------------------------------------------------------------------- */

safe("bans", () => {
  const ledger = qs("[data-bans]");
  if (!ledger) return;
  const rows = qsa("[data-ban-row]", ledger);
  const keys = qsa("[data-ban-filter]");
  const form = qs("[data-ban-lookup]");
  const input = qs("[data-ban-code]");
  const count = qs("[data-bans-count]");
  const empty = qs("[data-bans-empty]");
  const emptyText = qs("[data-bans-empty-text]");
  const params = new URLSearchParams(window.location.search);
  let filter = params.get("f") || "all";
  let code = params.get("code") || "";
  if (input) input.value = code;

  const apply = () => {
    const needle = normalizeCode(code);
    let visible = 0;
    rows.forEach((row) => {
      const matchesFilter =
        filter === "all" ||
        (filter === "ban" && row.dataset.kind === "ban") ||
        (filter === "brick" && row.dataset.kind === "brick") ||
        filter === row.dataset.state;
      const matchesCode = !needle || normalizeCode(row.dataset.code).startsWith(needle);
      const show = matchesFilter && matchesCode;
      row.hidden = !show;
      if (show) visible += 1;
    });
    keys.forEach((key) => key.setAttribute("aria-pressed", String(key.dataset.banFilter === filter)));
    if (count) count.innerHTML = `Showing <strong>${visible}</strong> of ${rows.length} events`;
    if (empty) empty.hidden = visible !== 0;
    if (emptyText) {
      emptyText.textContent = code
        ? `No events match “${code}”. Try a shorter code or show all.`
        : "No events match those filters.";
    }
    const next = new URLSearchParams();
    if (filter !== "all") next.set("f", filter);
    if (code) next.set("code", code);
    const query = next.toString();
    try {
      window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    } catch (error) {
      /* ignore */
    }
  };

  keys.forEach((key) => {
    key.addEventListener("click", () => {
      filter = key.dataset.banFilter;
      apply();
    });
  });

  if (form) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      code = input ? input.value.trim() : "";
      apply();
    });
  }

  qsa("[data-clear-bans]").forEach((button) => {
    button.addEventListener("click", () => {
      filter = "all";
      code = "";
      if (input) input.value = "";
      apply();
    });
  });

  apply();
});

/* -------------------------------------------------------------------------
   Changelog filter
   ------------------------------------------------------------------------- */

safe("changelog", () => {
  const log = qs("[data-changelog]");
  if (!log) return;
  const items = qsa("[data-change-type]", log);
  const keys = qsa("[data-log-filter]");
  const count = qs("[data-log-count]");
  const empty = qs("[data-log-empty]");
  const params = new URLSearchParams(window.location.search);
  let current = params.get("type") || "all";

  const apply = () => {
    let visible = 0;
    items.forEach((item) => {
      const show = current === "all" || item.dataset.changeType === current;
      item.hidden = !show;
      if (show) visible += 1;
    });
    keys.forEach((key) => key.setAttribute("aria-pressed", String(key.dataset.logFilter === current)));
    if (count) count.innerHTML = `Showing <strong>${visible}</strong> of ${items.length} entries`;
    if (empty) empty.hidden = visible !== 0;
    try {
      window.history.replaceState(null, "", `${window.location.pathname}${current === "all" ? "" : `?type=${encodeURIComponent(current)}`}`);
    } catch (error) {
      /* ignore */
    }
  };

  keys.forEach((key) => {
    key.addEventListener("click", () => {
      current = key.dataset.logFilter;
      apply();
    });
  });

  qsa("[data-clear-log]").forEach((button) => {
    button.addEventListener("click", () => {
      current = "all";
      apply();
    });
  });

  apply();
});

/* -------------------------------------------------------------------------
   Meters
   ------------------------------------------------------------------------- */

safe("meters", () => {
  const meters = qsa(".meter");
  if (!meters.length) return;

  if (!("IntersectionObserver" in window)) {
    meters.forEach((meter) => meter.classList.add("is-live"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-live");
          observer.unobserve(entry.target);
        }
      });
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.15 }
  );

  meters.forEach((meter) => observer.observe(meter));
});

/* -------------------------------------------------------------------------
   Section rail scroll spy
   ------------------------------------------------------------------------- */

safe("scrollspy", () => {
  const rail = qs("[data-page-rail]");
  if (!rail || !("IntersectionObserver" in window)) return;
  const links = qsa("a[href^='#']", rail);
  const targets = links
    .map((link) => doc.getElementById(link.getAttribute("href").slice(1)))
    .filter(Boolean);
  if (!targets.length) return;

  const setCurrent = (id) => {
    links.forEach((link) => {
      const active = link.getAttribute("href") === `#${id}`;
      link.classList.toggle("is-current", active);
      if (active) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });
  };

  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
      if (visible[0]) setCurrent(visible[0].target.id);
    },
    { rootMargin: "-15% 0px -72% 0px", threshold: [0, 0.2, 0.6] }
  );
  targets.forEach((target) => observer.observe(target));
});

/* -------------------------------------------------------------------------
   Copy recipe
   ------------------------------------------------------------------------- */

safe("copy", () => {
  qsa("[data-copy-target]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = doc.getElementById(button.dataset.copyTarget);
      const label = qs("[data-copy-label]", button) || button;
      if (!target) return;
      const text = target.innerText.replace(/\n{2,}/g, "\n").trim();
      const done = () => {
        const original = label.textContent;
        label.textContent = "Copied";
        window.setTimeout(() => {
          label.textContent = original;
        }, 1800);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(done);
      } else {
        done();
      }
    });
  });
});

/* -------------------------------------------------------------------------
   Social proof: live Discord presence and GitHub stars
   ------------------------------------------------------------------------- */

safe("social-proof", () => {
  const watchPill = qs("[data-watching-pill]");
  const watchCount = qs("[data-watching-count]");
  if (watchPill && watchCount) {
    fetch("https://discord.com/api/v9/invites/switch2hacks?with_counts=true", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const online = Number(data && data.approximate_presence_count);
        if (Number.isFinite(online) && online > 0) {
          watchCount.textContent = `${online.toLocaleString("en-US")} watching now`;
          watchPill.hidden = false;
        }
      })
      .catch(() => {});
  }

  const starCount = qs("[data-github-stars]");
  if (starCount) {
    fetch("https://api.github.com/repos/SwitchHack-Community/switchhack", {
      headers: { Accept: "application/vnd.github+json" },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const stars = Number(data && data.stargazers_count);
        if (Number.isFinite(stars) && stars > 0) {
          starCount.textContent = stars.toLocaleString("en-US");
          starCount.hidden = false;
        }
      })
      .catch(() => {});
  }
});

/* -------------------------------------------------------------------------
   Small forms
   ------------------------------------------------------------------------- */

safe("forms", () => {
  qsa("[data-notify-form]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const note = qs("[data-form-status]", form);
      if (note) note.textContent = "Demo shell: nothing sent. This form is a placeholder for alerts.";
    });
  });

  qsa("[data-correction-form]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const note = qs("[data-form-status]", form);
      if (note) note.textContent = "Recorded in this tab only. This shell has no form endpoint.";
    });
  });

  qsa("[data-alert-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = doc.getElementById(button.getAttribute("aria-controls"));
      if (!target) return;
      const open = target.hidden;
      target.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
      if (open) {
        const field = qs("input", target);
        if (field) field.focus();
      }
    });
  });
});
