import {
  PRESET_CITIES,
  TEST_TYPES,
  addDaysIso,
  aggregateSessions,
  clearSessionCaches,
  defaultDateWindow,
  fetchCountryCitiesCatalog,
  fetchSpeakingSlots,
  filterSpeakingSlotsForSession,
  parseTargets,
  targetKey,
} from "./idpClient.js";

const STORAGE_KEY = "ieltscal:v1:prefs";
const DEFAULT_TARGETS = [
  "TUR:Istanbul-European Side",
  "TUR:Istanbul-Asian Side",
  "TUR:Van",
  "ARM:Yerevan",
];
const TURKEY_ACTIVE_TARGETS = [
  "TUR:Istanbul-European Side",
  "TUR:Istanbul-Asian Side",
  "TUR:Ankara",
  "TUR:Izmir",
  "TUR:Antalya",
  "TUR:Bursa",
  "TUR:Mersin",
  "TUR:Adana",
  "TUR:Van",
];

const CITY_COLORS = {
  "Istanbul-European Side": "#4f46e5",
  "Istanbul-Asian Side": "#6366f1",
  Van: "#0d9488",
  Yerevan: "#be185d",
  Ankara: "#0369a1",
  Izmir: "#b45309",
  Antalya: "#7c3aed",
  Adana: "#15803d",
  Bursa: "#c2410c",
  Mersin: "#0284c7",
  Baku: "#9333ea",
};

const FALLBACK_PALETTE = ["#0f766e", "#4338ca", "#a16207", "#be123c", "#1d4ed8", "#6d28d9"];

const VENUE_SHORT_OVERRIDES = {
  "Istanbul Asian Side": "Asian Side",
  "Vadi Istanbul Sariyer": "Vadi Istanbul",
  "Bakirkoy Englishbox": "Bakirkoy",
  "Taksim Amerikan Kultur": "Taksim",
  "Mecidiyekoy - Englishbox": "Mecidiyekoy",
  "Avcilar - Ingiliz Kultur": "Avcilar",
  "Students International Armenia Yerevan": "Yerevan",
  "Izmir Konak - No 10 Egitim Kurumlari": "Izmir Konak",
  "Bursa - UKLA Academy": "Bursa",
};

const state = {
  countries: [],
  selectedTargets: [...DEFAULT_TARGETS],
  testType: "Academic",
  minSeats: 1,
  timeFilter: "all",
  requireSpeaking: false,
  excludedCenterIds: new Set(),
  inspectorFilter: "",
  viewMode: "calendar",
  currentMonth: "",
  selectedDate: "",
  loading: false,
  rawResponse: null,
  speakingCache: new Map(),
  speakingSeq: 0,
  requestSeq: 0,
};

const dom = {
  cityChips: document.getElementById("city-chips"),
  testTypeSelect: document.getElementById("test-type-select"),
  minSeatsSelect: document.getElementById("min-seats-select"),
  timeFilterSelect: document.getElementById("time-filter-select"),
  requireSpeakingCheckbox: document.getElementById("require-speaking-checkbox"),
  centerFilterBtn: document.getElementById("center-filter-btn"),
  centerFilterPopover: document.getElementById("center-filter-popover"),
  centerSearchInput: document.getElementById("center-search-input"),
  centerCheckboxList: document.getElementById("center-checkbox-list"),
  centersAllBtn: document.getElementById("centers-all-btn"),
  centersNoneBtn: document.getElementById("centers-none-btn"),
  refreshBtn: document.getElementById("refresh-btn"),
  speakingStatusPill: document.getElementById("speaking-status-pill"),
  lastUpdated: document.getElementById("last-updated"),
  statusBanner: document.getElementById("status-banner"),
  loadingOverlay: document.getElementById("loading-overlay"),
  prevMonthBtn: document.getElementById("prev-month-btn"),
  nextMonthBtn: document.getElementById("next-month-btn"),
  todayBtn: document.getElementById("today-btn"),
  currentMonthLabel: document.getElementById("current-month-label"),
  monthPills: document.getElementById("month-pills"),
  kpiDates: document.getElementById("kpi-dates"),
  kpiCenters: document.getElementById("kpi-centers"),
  kpiSessions: document.getElementById("kpi-sessions"),
  kpiSeats: document.getElementById("kpi-seats"),
  calendarView: document.getElementById("calendar-view"),
  calendarGrid: document.getElementById("calendar-grid"),
  matrixView: document.getElementById("matrix-view"),
  agendaView: document.getElementById("agenda-view"),
  inspectorDateTitle: document.getElementById("inspector-date-title"),
  inspectorDateSummary: document.getElementById("inspector-date-summary"),
  inspectorFilterInput: document.getElementById("inspector-filter-input"),
  inspectorBody: document.getElementById("inspector-body"),
  selectPresetBtn: document.getElementById("select-preset-btn"),
  selectTrMainBtn: document.getElementById("select-tr-main-btn"),
  openCatalogBtn: document.getElementById("open-catalog-btn"),
  catalogDialog: document.getElementById("catalog-dialog"),
  closeCatalogBtn: document.getElementById("close-catalog-btn"),
  applyCatalogBtn: document.getElementById("apply-catalog-btn"),
  countrySelect: document.getElementById("country-select"),
  citySearchInput: document.getElementById("city-search-input"),
  countryCitiesList: document.getElementById("country-cities-list"),
  viewTabs: Array.from(document.querySelectorAll(".seg-btn")),
};

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "className") {
      node.className = v;
    } else if (k === "dataset") {
      Object.assign(node.dataset, v);
    } else if (k.startsWith("on") && typeof v === "function") {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (v !== undefined && v !== null) {
      node.setAttribute(k, String(v));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function getCityColor(cityLabel) {
  if (CITY_COLORS[cityLabel]) return CITY_COLORS[cityLabel];
  let hash = 0;
  for (let i = 0; i < cityLabel.length; i++) {
    hash = (hash * 31 + cityLabel.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length];
}

function formatCellCenterLabel(center, siblingCenters) {
  const base = center.centreShortName || center.cityLabel;
  let candidate = VENUE_SHORT_OVERRIDES[base];
  if (!candidate) {
    candidate = base.includes(" - ") ? base.split(" - ")[0].trim() : base;
  }
  const duplicate = siblingCenters.some(
    (other) =>
      other.centreId !== center.centreId &&
      (VENUE_SHORT_OVERRIDES[other.centreShortName] || other.centreShortName.split(" - ")[0].trim()) === candidate
  );
  return duplicate ? base : candidate;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addMonths(monthStr, delta) {
  const [y, m] = monthStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthRangePadded(monthStr, padDays = 3) {
  const [y, m] = monthStr.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1 - padDays));
  const end = new Date(Date.UTC(y, m, padDays));
  return {
    fromDate: start.toISOString().slice(0, 10),
    toDate: end.toISOString().slice(0, 10),
  };
}

function formatMonthTitle(monthStr) {
  const [y, m] = monthStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatShortMonth(monthStr) {
  const [y, m] = monthStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  const mon = dt.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  return `${mon} '${String(y).slice(2)}`;
}

function formatFullDate(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatShortDate(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function seatToneClass(seats) {
  if (seats <= 0) return "seat-none";
  if (seats <= 2) return "seat-low";
  return "seat-high";
}

function formatMoney(amount, currency) {
  if (amount === null || amount === undefined || amount === "") return "";
  try {
    return `${Number(amount).toLocaleString("en-US")} ${currency}`.trim();
  } catch {
    return `${amount} ${currency}`.trim();
  }
}

function loadPreferences() {
  const urlParams = new URLSearchParams(window.location.search);
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    saved = {};
  }

  const urlTargets = urlParams.get("targets");
  if (urlTargets) {
    state.selectedTargets = parseTargets(urlTargets).map((t) => t.key);
  } else if (Array.isArray(saved.selectedTargets) && saved.selectedTargets.length) {
    state.selectedTargets = parseTargets(saved.selectedTargets.join(",")).map((t) => t.key);
  }

  if (urlParams.has("testType")) {
    state.testType = urlParams.get("testType") || "";
  } else if (typeof saved.testType === "string") {
    state.testType = saved.testType;
  }

  const urlMonth = urlParams.get("month");
  if (urlMonth && /^\d{4}-\d{2}$/.test(urlMonth)) {
    state.currentMonth = urlMonth;
  } else {
    state.currentMonth = todayIso().slice(0, 7);
  }

  const urlView = urlParams.get("view");
  if (urlView && ["calendar", "matrix", "agenda"].includes(urlView)) {
    state.viewMode = urlView;
  }
}

function persistPreferences() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        selectedTargets: state.selectedTargets,
        testType: state.testType,
      })
    );
  } catch {
    // Ignore storage quota restrictions.
  }
  const params = new URLSearchParams();
  if (state.selectedTargets.length) {
    params.set("targets", state.selectedTargets.join(","));
  }
  params.set("testType", state.testType);
  if (state.currentMonth) {
    params.set("month", state.currentMonth);
  }
  if (state.viewMode !== "calendar") {
    params.set("view", state.viewMode);
  }
  window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
}

function getAllTargetDefinitions() {
  const map = new Map();
  for (const p of PRESET_CITIES) {
    map.set(targetKey(p.countryCode, p.city), p);
  }
  for (const key of state.selectedTargets) {
    if (!map.has(key)) {
      const [cc, city] = key.split(":", 2);
      map.set(key, {
        countryCode: cc,
        city,
        label: city,
        countryName: cc,
        featured: true,
      });
    }
  }
  return map;
}

function renderCityChips() {
  const defs = getAllTargetDefinitions();
  const visibleKeys = [];
  const seen = new Set();

  for (const p of PRESET_CITIES) {
    const key = targetKey(p.countryCode, p.city);
    if (p.featured || state.selectedTargets.includes(key)) {
      visibleKeys.push(key);
      seen.add(key);
    }
  }
  for (const key of state.selectedTargets) {
    if (!seen.has(key)) {
      visibleKeys.push(key);
      seen.add(key);
    }
  }

  dom.cityChips.replaceChildren(
    ...visibleKeys.map((key) => {
      const item = defs.get(key);
      const active = state.selectedTargets.includes(key);
      const dotColor = getCityColor(item.city);
      return el(
        "button",
        {
          type: "button",
          className: `city-chip ${active ? "active" : ""}`,
          "aria-pressed": String(active),
          onClick: () => toggleTarget(key),
        },
        [
          el("span", { className: "city-dot", style: `background: ${dotColor}` }),
          el("span", {}, item.label),
          el("span", { className: "chip-cc" }, item.countryCode),
        ]
      );
    })
  );
}

function toggleTarget(key) {
  const idx = state.selectedTargets.indexOf(key);
  if (idx >= 0) {
    if (state.selectedTargets.length === 1) {
      showBanner("Keep at least one city active to display test dates.", "info");
      return;
    }
    state.selectedTargets.splice(idx, 1);
  } else {
    state.selectedTargets.push(key);
  }
  state.excludedCenterIds.clear();
  renderCityChips();
  persistPreferences();
  fetchSessions();
}

function getSpeakingKeyForMonth(monthStr) {
  const centers = (state.rawResponse && state.rawResponse.centers) || [];
  const locIds = centers.map((c) => c.centreId).sort().join(",");
  return `${monthStr}|${state.testType}|${locIds}`;
}

function getFilteredData() {
  const raw = state.rawResponse;
  if (!raw || !raw.byDate) {
    return { byDate: {}, centers: [], months: [] };
  }

  const spkEntry = state.speakingCache.get(getSpeakingKeyForMonth(state.currentMonth));
  const slotsByKey = spkEntry ? spkEntry.slotsByKey : null;

  const byDate = {};
  const centerStats = new Map();
  const monthCounts = new Map();

  for (const [day, dayData] of Object.entries(raw.byDate)) {
    const filteredCenters = [];
    let daySeatsRem = 0;
    let daySeatsMax = 0;
    let daySessions = 0;

    for (const center of dayData.centers || []) {
      if (state.excludedCenterIds.has(center.centreId)) continue;
      const sessions = [];
      for (const sess of center.sessions || []) {
        if (sess.seatRemaining < state.minSeats) continue;
        if (state.timeFilter === "morning" && sess.time >= "12:00") continue;
        if (state.timeFilter === "afternoon" && sess.time < "12:00") continue;

        const speaking = day.startsWith(state.currentMonth)
          ? filterSpeakingSlotsForSession(sess, slotsByKey)
          : null;
        if (state.requireSpeaking && speaking && speaking.slotCount === 0) {
          continue;
        }
        sessions.push({ ...sess, speaking });
      }
      if (!sessions.length) continue;

      const cSeatsRem = sessions.reduce((acc, s) => acc + s.seatRemaining, 0);
      const cSeatsMax = sessions.reduce((acc, s) => acc + s.seatMax, 0);
      const speakingKnown = sessions.every((s) => s.speaking !== null);
      const totalSpeakingSlots = speakingKnown
        ? sessions.reduce((acc, s) => acc + (s.speaking ? s.speaking.slotCount : 0), 0)
        : null;

      filteredCenters.push({
        ...center,
        sessions,
        sessionCount: sessions.length,
        totalSeatsRemaining: cSeatsRem,
        totalSeatsMax: cSeatsMax,
        speakingKnown,
        totalSpeakingSlots,
      });
      daySeatsRem += cSeatsRem;
      daySeatsMax += cSeatsMax;
      daySessions += sessions.length;

      const existing = centerStats.get(center.centreId) || {
        ...center,
        totalSeatsRemaining: 0,
        totalSeatsMax: 0,
        sessionCount: 0,
      };
      existing.totalSeatsRemaining += cSeatsRem;
      existing.totalSeatsMax += cSeatsMax;
      existing.sessionCount += sessions.length;
      centerStats.set(center.centreId, existing);
    }

    if (filteredCenters.length) {
      byDate[day] = {
        date: day,
        centerCount: filteredCenters.length,
        sessionCount: daySessions,
        totalSeatsRemaining: daySeatsRem,
        totalSeatsMax: daySeatsMax,
        centers: filteredCenters,
      };
      const monthKey = day.slice(0, 7);
      const mStat = monthCounts.get(monthKey) || { month: monthKey, openDates: 0, sessions: 0 };
      mStat.openDates += 1;
      mStat.sessions += daySessions;
      monthCounts.set(monthKey, mStat);
    }
  }

  return {
    byDate,
    centers: Array.from(centerStats.values()).sort((a, b) =>
      `${a.cityLabel}:${a.centreName}`.localeCompare(`${b.cityLabel}:${b.centreName}`)
    ),
    months: Array.from(monthCounts.values()).sort((a, b) => a.month.localeCompare(b.month)),
  };
}

function renderCenterFilterList() {
  const allCenters = (state.rawResponse && state.rawResponse.centers) || [];
  const query = dom.centerSearchInput.value.trim().toLowerCase();
  const visible = allCenters.filter(
    (c) =>
      !query ||
      c.centreName.toLowerCase().includes(query) ||
      c.cityLabel.toLowerCase().includes(query)
  );

  const selectedCount = allCenters.filter((c) => !state.excludedCenterIds.has(c.centreId)).length;
  dom.centerFilterBtn.textContent =
    selectedCount === allCenters.length
      ? `All centers (${allCenters.length})`
      : `${selectedCount} of ${allCenters.length} centers`;

  if (!visible.length) {
    dom.centerCheckboxList.replaceChildren(el("p", { className: "empty-state" }, "No centers match."));
    return;
  }

  dom.centerCheckboxList.replaceChildren(
    ...visible.map((c) => {
      const checked = !state.excludedCenterIds.has(c.centreId);
      const cb = el("input", { type: "checkbox" });
      cb.checked = checked;
      cb.addEventListener("change", () => {
        if (cb.checked) {
          state.excludedCenterIds.delete(c.centreId);
        } else {
          state.excludedCenterIds.add(c.centreId);
        }
        renderCenterFilterList();
        renderAllViews();
      });
      return el("label", { className: "popover-item" }, [
        cb,
        el("div", {}, [
          el("span", {}, c.centreName),
          el("span", { className: "popover-item-meta" }, `${c.cityLabel}, ${c.countryName} · ${c.sessionCount} sessions`),
        ]),
      ]);
    })
  );
}

function renderMonthControls(filtered) {
  dom.currentMonthLabel.textContent = formatMonthTitle(state.currentMonth);
  dom.monthPills.replaceChildren(
    ...filtered.months.map((m) =>
      el(
        "button",
        {
          type: "button",
          className: `month-pill ${m.month === state.currentMonth ? "active" : ""}`,
          title: `${formatMonthTitle(m.month)}: ${m.openDates} open dates (${m.sessions} sessions)`,
          onClick: () => {
            const monthChanged = state.currentMonth !== m.month;
            state.currentMonth = m.month;
            ensureValidSelectedDate(filtered);
            persistPreferences();
            renderAllViews();
            if (monthChanged) fetchSpeakingForMonth(state.currentMonth);
          },
        },
        `${formatShortMonth(m.month)} · ${m.openDates}`
      )
    )
  );

  let openDates = 0;
  let totalSessions = 0;
  let totalSeats = 0;
  const activeCenters = new Set();

  for (const [day, dayData] of Object.entries(filtered.byDate)) {
    if (!day.startsWith(state.currentMonth)) continue;
    openDates += 1;
    totalSessions += dayData.sessionCount;
    totalSeats += dayData.totalSeatsRemaining;
    for (const c of dayData.centers) activeCenters.add(c.centreId);
  }

  dom.kpiDates.textContent = String(openDates);
  dom.kpiCenters.textContent = String(activeCenters.size);
  dom.kpiSessions.textContent = String(totalSessions);
  dom.kpiSeats.textContent = totalSeats.toLocaleString("en-US");
}

function buildCalendarDays(monthStr) {
  const [y, m] = monthStr.split("-").map(Number);
  const firstOfMonth = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mondayBasedStart = (firstOfMonth.getUTCDay() + 6) % 7;

  const cells = [];
  const totalCells = Math.ceil((mondayBasedStart + daysInMonth) / 7) * 7;
  for (let i = 0; i < totalCells; i++) {
    const dt = new Date(Date.UTC(y, m - 1, 1 - mondayBasedStart + i));
    const iso = dt.toISOString().slice(0, 10);
    cells.push({
      iso,
      dayNumber: dt.getUTCDate(),
      inCurrentMonth: iso.startsWith(monthStr),
    });
  }
  return cells;
}

function renderCalendarGrid(filtered) {
  const today = todayIso();
  const cells = buildCalendarDays(state.currentMonth);
  const maxVisiblePills = 4;

  dom.calendarGrid.replaceChildren(
    ...cells.map((cell) => {
      const dayData = filtered.byDate[cell.iso];
      const classes = ["day-cell"];
      if (!cell.inCurrentMonth) classes.push("outside");
      if (cell.iso === today) classes.push("today");
      if (cell.iso === state.selectedDate) classes.push("selected");
      if (dayData) classes.push("has-sessions");

      const topChildren = [el("span", { className: "day-num" }, String(cell.dayNumber))];
      if (dayData) {
        topChildren.push(
          el(
            "span",
            { className: `day-total-pill ${seatToneClass(dayData.totalSeatsRemaining)}` },
            `${dayData.centerCount}c · ${dayData.totalSeatsRemaining}s`
          )
        );
      }

      const bodyChildren = [];
      let mobileSummary = null;

      if (dayData) {
        const visibleCenters = dayData.centers.slice(0, maxVisiblePills);
        for (const center of visibleCenters) {
          const shortLabel = formatCellCenterLabel(center, visibleCenters);
          const noSpeaking = center.speakingKnown && center.totalSpeakingSlots === 0;
          const spkHint = center.speakingKnown
            ? center.totalSpeakingSlots > 0
              ? ` · ${center.totalSpeakingSlots} Speaking slot(s)`
              : " · 0 Speaking slots (cannot book)"
            : "";
          const badgeTone = noSpeaking ? "seat-no-spk" : seatToneClass(center.totalSeatsRemaining);
          const badgeText = noSpeaking ? `${center.totalSeatsRemaining} · 0 spk` : String(center.totalSeatsRemaining);

          bodyChildren.push(
            el(
              "div",
              {
                className: `center-row-pill ${noSpeaking ? "is-no-spk" : ""}`,
                title: `${center.centreName} (${center.cityLabel}): ${center.totalSeatsRemaining} of ${center.totalSeatsMax} LRW seats across ${center.sessionCount} session(s)${spkHint}`,
              },
              [
                el("div", { className: "center-row-left" }, [
                  el("span", { className: "city-dot", style: `background: ${getCityColor(center.cityLabel)}` }),
                  el("span", { className: "center-row-name" }, shortLabel),
                ]),
                el("span", { className: `center-row-seats ${badgeTone}` }, badgeText),
              ]
            )
          );
        }
        if (dayData.centers.length > maxVisiblePills) {
          bodyChildren.push(
            el("div", { className: "more-centers-note" }, `+${dayData.centers.length - maxVisiblePills} more`)
          );
        }
        mobileSummary = el("div", { className: "mobile-day-summary" }, [
          el("span", {}, `${dayData.centerCount} centers`),
          el("span", {}, `${dayData.totalSeatsRemaining} seats`),
        ]);
      }

      return el(
        "button",
        {
          type: "button",
          className: classes.join(" "),
          role: "gridcell",
          dataset: { date: cell.iso },
          "aria-selected": String(cell.iso === state.selectedDate),
          "aria-label": dayData
            ? `${cell.iso}: ${dayData.centerCount} centers, ${dayData.totalSeatsRemaining} seats`
            : cell.iso,
          onClick: () => {
            const nextMonth = cell.iso.slice(0, 7);
            const monthChanged = !cell.inCurrentMonth && state.currentMonth !== nextMonth;
            if (!cell.inCurrentMonth) {
              state.currentMonth = nextMonth;
            }
            state.selectedDate = cell.iso;
            state.inspectorFilter = "";
            dom.inspectorFilterInput.value = "";
            renderAllViews();
            if (monthChanged) fetchSpeakingForMonth(state.currentMonth);
          },
        },
        [
          el("div", { className: "day-top" }, topChildren),
          el("div", { className: "day-centers" }, bodyChildren),
          mobileSummary,
        ]
      );
    })
  );
}

function renderMatrixView(filtered) {
  const monthDays = Object.keys(filtered.byDate)
    .filter((d) => d.startsWith(state.currentMonth))
    .sort();

  if (!monthDays.length) {
    dom.matrixView.replaceChildren(
      el("p", { className: "empty-state" }, `No sessions found in ${formatMonthTitle(state.currentMonth)} with current filters.`)
    );
    return;
  }

  const monthCentersMap = new Map();
  for (const day of monthDays) {
    for (const c of filtered.byDate[day].centers) {
      if (!monthCentersMap.has(c.centreId)) {
        monthCentersMap.set(c.centreId, c);
      }
    }
  }
  const monthCenters = Array.from(monthCentersMap.values()).sort((a, b) =>
    `${a.cityLabel}:${a.centreName}`.localeCompare(`${b.cityLabel}:${b.centreName}`)
  );

  const prevScroll = dom.matrixView.scrollLeft;

  const headerRow = el("tr", {}, [
    el("th", { className: "matrix-center-col" }, "Center"),
    ...monthDays.map((day) =>
      el("th", { className: day === state.selectedDate ? "matrix-col-selected" : "" }, formatShortDate(day))
    ),
  ]);

  const bodyRows = monthCenters.map((center) => {
    const cells = monthDays.map((day) => {
      const colCls = day === state.selectedDate ? "matrix-col-selected" : "";
      const match = filtered.byDate[day].centers.find((c) => c.centreId === center.centreId);
      if (!match) return el("td", { className: colCls }, "—");
      const noSpk = match.speakingKnown && match.totalSpeakingSlots === 0;
      const cellTone = noSpk ? "seat-no-spk" : seatToneClass(match.totalSeatsRemaining);
      const cellLabel = noSpk ? `${match.totalSeatsRemaining} (0s)` : String(match.totalSeatsRemaining);
      const spkNote = match.speakingKnown ? ` · ${match.totalSpeakingSlots} speaking slots` : "";
      return el("td", { className: colCls }, [
        el(
          "button",
          {
            type: "button",
            className: `matrix-seat-btn ${cellTone}`,
            title: `${center.centreName} on ${day}: ${match.totalSeatsRemaining} LRW seats (${match.sessionCount} sessions)${spkNote}`,
            onClick: () => {
              state.selectedDate = day;
              state.inspectorFilter = "";
              dom.inspectorFilterInput.value = "";
              renderMatrixView(filtered);
              renderInspector(filtered);
            },
          },
          cellLabel
        ),
      ]);
    });
    return el("tr", {}, [
      el("td", { className: "matrix-center-col" }, [
        el("div", { className: "matrix-center-title" }, [
          el("span", { className: "city-dot", style: `background: ${getCityColor(center.cityLabel)}` }),
          el("span", {}, center.centreShortName),
        ]),
        el("div", { className: "popover-item-meta" }, `${center.cityLabel}, ${center.countryName}`),
      ]),
      ...cells,
    ]);
  });

  dom.matrixView.replaceChildren(
    el("table", { className: "matrix-table" }, [
      el("thead", {}, [headerRow]),
      el("tbody", {}, bodyRows),
    ])
  );
  dom.matrixView.scrollLeft = prevScroll;
}

function renderAgendaView(filtered) {
  const monthDays = Object.keys(filtered.byDate)
    .filter((d) => d.startsWith(state.currentMonth))
    .sort();

  if (!monthDays.length) {
    dom.agendaView.replaceChildren(
      el("p", { className: "empty-state" }, `No sessions found in ${formatMonthTitle(state.currentMonth)} with current filters.`)
    );
    return;
  }

  dom.agendaView.replaceChildren(
    ...monthDays.map((day) => {
      const dayData = filtered.byDate[day];
      return el(
        "div",
        {
          className: `agenda-day-card ${day === state.selectedDate ? "selected" : ""}`,
          onClick: () => {
            state.selectedDate = day;
            state.inspectorFilter = "";
            dom.inspectorFilterInput.value = "";
            renderAllViews();
          },
        },
        [
          el("div", { className: "agenda-day-header" }, [
            el("span", {}, formatFullDate(day)),
            el(
              "span",
              { className: `day-total-pill ${seatToneClass(dayData.totalSeatsRemaining)}` },
              `${dayData.centerCount} centers · ${dayData.totalSeatsRemaining} seats left`
            ),
          ]),
          el(
            "div",
            { className: "agenda-centers-grid" },
            dayData.centers.map((c) =>
              el("div", { className: "agenda-center-box" }, [
                el("div", { className: "session-main-line" }, [
                  el("div", { className: "center-row-left" }, [
                    el("span", { className: "city-dot", style: `background: ${getCityColor(c.cityLabel)}` }),
                    el("strong", { className: "center-row-name", title: c.centreName }, c.centreShortName),
                  ]),
                  el("span", { className: `center-row-seats ${seatToneClass(c.totalSeatsRemaining)}` }, `${c.totalSeatsRemaining} left`),
                ]),
                el(
                  "div",
                  { className: "popover-item-meta" },
                  `${c.cityLabel} · ${c.sessions.map((s) => `${s.time} (${s.seatRemaining}/${s.seatMax})`).join(" · ")}`
                ),
              ])
            )
          ),
        ]
      );
    })
  );
}

function renderInspector(filtered) {
  if (!state.selectedDate) {
    dom.inspectorDateTitle.textContent = "Choose a date";
    dom.inspectorDateSummary.textContent = "";
    dom.inspectorFilterInput.hidden = true;
    dom.inspectorBody.replaceChildren(
      el("p", { className: "empty-state" }, "Click any date on the calendar to see all open test centers, session times, and booking links.")
    );
    return;
  }

  dom.inspectorDateTitle.textContent = formatFullDate(state.selectedDate);
  const dayData = filtered.byDate[state.selectedDate];
  if (!dayData) {
    dom.inspectorDateSummary.textContent = "No matching sessions on this date";
    dom.inspectorFilterInput.hidden = true;
    dom.inspectorBody.replaceChildren(
      el("p", { className: "empty-state" }, "Try choosing a highlighted date, adding more cities, or lowering the minimum seats filter.")
    );
    return;
  }

  dom.inspectorDateSummary.textContent = `${dayData.centerCount} center(s) · ${dayData.sessionCount} session(s) · ${dayData.totalSeatsRemaining} of ${dayData.totalSeatsMax} seats left`;
  dom.inspectorFilterInput.hidden = dayData.centers.length < 4;

  const query = state.inspectorFilter.trim().toLowerCase();
  const visibleCenters = dayData.centers.filter(
    (c) =>
      !query ||
      c.centreName.toLowerCase().includes(query) ||
      c.cityLabel.toLowerCase().includes(query)
  );

  if (!visibleCenters.length) {
    dom.inspectorBody.replaceChildren(
      el("p", { className: "empty-state" }, "No centers match your filter on this date.")
    );
    return;
  }

  dom.inspectorBody.replaceChildren(
    ...visibleCenters.map((center) =>
      el("div", { className: "inspector-center-card" }, [
        el("div", { className: "inspector-center-head" }, [
          el("div", {}, [
            el("div", { className: "inspector-center-title-row" }, [
              el("span", { className: "city-dot", style: `background: ${getCityColor(center.cityLabel)}` }),
              el("span", {}, center.centreName),
            ]),
            el("div", { className: "inspector-center-sub" }, `${center.cityLabel}, ${center.countryName}`),
            center.address ? el("div", { className: "inspector-center-addr" }, center.address) : null,
          ]),
          el(
            "span",
            { className: `day-total-pill ${seatToneClass(center.totalSeatsRemaining)}` },
            `${center.totalSeatsRemaining} left`
          ),
        ]),
        el(
          "div",
          { className: "session-list" },
          center.sessions.map((sess) => {
            const pct = sess.seatMax > 0 ? Math.min(100, Math.round((sess.seatRemaining / sess.seatMax) * 100)) : 0;
            const tone = sess.seatRemaining <= 2 ? "low" : "high";
            const speakingText =
              sess.speakingPriorDays === 0 && sess.speakingPostDays === 0
                ? "Same-day Speaking"
                : `Speaking -${sess.speakingPriorDays}d/+${sess.speakingPostDays}d`;

            const spk = sess.speaking;
            let spkBadgeNode;
            let spkTimesNode = null;
            let noSpeakingAvailable = false;

            if (spk === null || spk === undefined) {
              spkBadgeNode = el("span", { className: "spk-badge is-pending" }, "Speaking: checking…");
            } else if (spk.slotCount > 0) {
              spkBadgeNode = el(
                "span",
                { className: "spk-badge is-ok" },
                `Speaking: ${spk.slotCount} slot${spk.slotCount === 1 ? "" : "s"} open`
              );
              const previewTimes = spk.slots
                .slice(0, 4)
                .map((s) => (s.date === sess.date ? s.time : `${formatShortDate(s.date)} ${s.time}`))
                .join(", ");
              const extra = spk.slots.length > 4 ? ` +${spk.slots.length - 4}` : "";
              spkTimesNode = el("span", { className: "spk-times" }, `${previewTimes}${extra}`);
            } else {
              noSpeakingAvailable = true;
              spkBadgeNode = el("span", { className: "spk-badge is-none" }, "Speaking: 0 slots available");
              spkTimesNode = el("span", { className: "spk-times" }, "LRW open, no speaking seat");
            }

            return el("div", { className: "session-row" }, [
              el("div", { className: "session-main-line" }, [
                el("div", { className: "session-time-wrap" }, [
                  el("span", { className: "session-time" }, sess.time || "TBA"),
                  el("span", { className: "session-tz" }, sess.timeZone || "Local"),
                ]),
                el("span", { className: "session-badge" }, sess.title || sess.testModule),
              ]),
              el("div", { className: "seat-meter-row" }, [
                el("div", { className: "seat-bar-track" }, [
                  el("div", { className: `seat-bar-fill ${tone}`, style: `width: ${pct}%` }),
                ]),
                el(
                  "span",
                  { className: `seat-count-label ${sess.seatRemaining <= 2 ? "is-low" : ""}` },
                  `LRW: ${sess.seatRemaining} / ${sess.seatMax} seats`
                ),
              ]),
              el("div", { className: "speaking-strip" }, [spkBadgeNode, spkTimesNode]),
              el("div", { className: "session-footer-line" }, [
                el("div", { className: "session-meta-tags" }, [
                  el("span", {}, sess.testFormatLabel),
                  sess.fee ? el("span", {}, `· ${formatMoney(sess.fee, sess.feeCurrency)}`) : null,
                  el("span", {}, `· ${speakingText}`),
                ]),
                sess.bookingUrl && sess.bookingUrl.startsWith("https://")
                  ? el(
                      "a",
                      {
                        className: `book-link ${noSpeakingAvailable ? "is-muted" : ""}`,
                        href: sess.bookingUrl,
                        target: "_blank",
                        rel: "noopener noreferrer",
                      },
                      noSpeakingAvailable ? "Check on IDP \u2197" : "Book on IDP \u2197"
                    )
                  : null,
              ]),
            ]);
          })
        ),
      ])
    )
  );
}

function ensureValidSelectedDate(filtered) {
  if (state.selectedDate && state.selectedDate.startsWith(state.currentMonth)) {
    return;
  }
  const monthDays = Object.keys(filtered.byDate)
    .filter((d) => d.startsWith(state.currentMonth))
    .sort();
  state.selectedDate = monthDays[0] || "";
}

function renderAllViews() {
  const filtered = getFilteredData();
  ensureValidSelectedDate(filtered);
  renderMonthControls(filtered);

  dom.calendarView.hidden = state.viewMode !== "calendar";
  dom.matrixView.hidden = state.viewMode !== "matrix";
  dom.agendaView.hidden = state.viewMode !== "agenda";

  for (const tab of dom.viewTabs) {
    const active = tab.dataset.view === state.viewMode;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  }

  if (state.viewMode === "calendar") {
    renderCalendarGrid(filtered);
  } else if (state.viewMode === "matrix") {
    renderMatrixView(filtered);
  } else {
    renderAgendaView(filtered);
  }

  renderInspector(filtered);
}

function showBanner(message, type = "error") {
  if (!message) {
    dom.statusBanner.hidden = true;
    dom.statusBanner.textContent = "";
    return;
  }
  dom.statusBanner.className = `banner ${type === "info" ? "info" : ""}`;
  dom.statusBanner.textContent = message;
  dom.statusBanner.hidden = false;
}

async function fetchSpeakingForMonth(monthStr, forceRefresh = false) {
  const centers = (state.rawResponse && state.rawResponse.centers) || [];
  if (!centers.length || !monthStr) {
    dom.speakingStatusPill.hidden = true;
    return;
  }

  const cacheKey = getSpeakingKeyForMonth(monthStr);
  if (!forceRefresh && state.speakingCache.has(cacheKey)) {
    const cached = state.speakingCache.get(cacheKey);
    dom.speakingStatusPill.textContent = `Speaking synced (${cached.meta?.totalSlots ?? 0})`;
    dom.speakingStatusPill.hidden = false;
    return;
  }

  const seq = ++state.speakingSeq;
  dom.speakingStatusPill.textContent = "Checking speaking…";
  dom.speakingStatusPill.hidden = false;

  const { fromDate, toDate } = monthRangePadded(monthStr, 3);
  try {
    const data = await fetchSpeakingSlots({
      locationIds: centers.map((c) => c.centreId),
      fromDate,
      toDate,
      testType: state.testType,
      refresh: forceRefresh,
    });
    if (seq !== state.speakingSeq) return;
    state.speakingCache.set(cacheKey, data);
    dom.speakingStatusPill.textContent = `Speaking synced (${data.meta?.totalSlots ?? 0})`;
    renderAllViews();
  } catch {
    if (seq !== state.speakingSeq) return;
    dom.speakingStatusPill.textContent = "LRW only (Speaking N/A)";
  }
}

async function fetchSessions(forceRefresh = false) {
  const seq = ++state.requestSeq;
  state.loading = true;
  if (forceRefresh) {
    state.speakingCache.clear();
    clearSessionCaches();
  }
  dom.loadingOverlay.hidden = false;
  showBanner("");

  try {
    const { fromDate, toDate } = defaultDateWindow(180);
    const targets = parseTargets(state.selectedTargets.join(","));
    const data = await aggregateSessions({
      targets,
      countriesCatalog: state.countries,
      testType: state.testType,
      fromDate,
      toDate,
      refresh: forceRefresh,
    });
    if (seq !== state.requestSeq) return;

    state.rawResponse = data;
    const fetchedAt = new Date((data.meta.fetchedAtEpoch || Date.now() / 1000) * 1000);
    dom.lastUpdated.textContent = `Updated ${fetchedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;

    if (data.meta.errors && data.meta.errors.length) {
      const msg = data.meta.errors.map((e) => `${e.target}: ${e.message}`).join(" | ");
      showBanner(`Some locations failed to load: ${msg}`, "error");
    }

    const filtered = getFilteredData();
    const hasCurrentMonth = filtered.months.some((m) => m.month === state.currentMonth);
    if (!hasCurrentMonth && filtered.months.length) {
      state.currentMonth = filtered.months[0].month;
    }

    renderCenterFilterList();
    renderAllViews();
    fetchSpeakingForMonth(state.currentMonth, forceRefresh);
  } catch (err) {
    if (seq !== state.requestSeq) return;
    showBanner(`Failed to fetch test dates: ${err.message}`, "error");
  } finally {
    if (seq === state.requestSeq) {
      state.loading = false;
      dom.loadingOverlay.hidden = true;
    }
  }
}

function renderCatalogCities() {
  const cc = dom.countrySelect.value || "TUR";
  const country = state.countries.find((c) => c.countryCode === cc);
  const query = dom.citySearchInput.value.trim().toLowerCase();
  const cities = ((country && country.cities) || []).filter(
    (item) => !query || item.city.toLowerCase().includes(query)
  );

  if (!cities.length) {
    dom.countryCitiesList.replaceChildren(el("p", { className: "empty-state" }, "No cities match."));
    return;
  }

  dom.countryCitiesList.replaceChildren(
    ...cities.map((c) => {
      const key = targetKey(cc, c.city);
      const cb = el("input", { type: "checkbox" });
      cb.checked = state.selectedTargets.includes(key);
      cb.addEventListener("change", () => toggleTarget(key));
      return el("label", { className: "country-city-opt" }, [cb, el("span", {}, c.city)]);
    })
  );
}

async function initCatalog() {
  dom.testTypeSelect.replaceChildren(
    ...TEST_TYPES.map((t) => {
      const opt = el("option", { value: t.value }, t.label);
      if (t.value === state.testType) opt.selected = true;
      return opt;
    })
  );
  renderCityChips();

  state.countries = await fetchCountryCitiesCatalog();
  dom.countrySelect.replaceChildren(
    ...state.countries.map((c) => {
      const opt = el("option", { value: c.countryCode }, `${c.countryName} (${c.countryCode})`);
      if (c.countryCode === "TUR") opt.selected = true;
      return opt;
    })
  );
}

function wireEvents() {
  dom.testTypeSelect.addEventListener("change", () => {
    state.testType = dom.testTypeSelect.value;
    persistPreferences();
    fetchSessions();
  });

  dom.minSeatsSelect.addEventListener("change", () => {
    state.minSeats = Number(dom.minSeatsSelect.value || 1);
    renderAllViews();
  });

  dom.timeFilterSelect.addEventListener("change", () => {
    state.timeFilter = dom.timeFilterSelect.value;
    renderAllViews();
  });

  dom.requireSpeakingCheckbox.addEventListener("change", () => {
    state.requireSpeaking = dom.requireSpeakingCheckbox.checked;
    renderAllViews();
  });

  dom.inspectorFilterInput.addEventListener("input", () => {
    state.inspectorFilter = dom.inspectorFilterInput.value;
    renderInspector(getFilteredData());
  });

  dom.refreshBtn.addEventListener("click", () => fetchSessions(true));

  dom.prevMonthBtn.addEventListener("click", () => {
    state.currentMonth = addMonths(state.currentMonth, -1);
    state.selectedDate = "";
    persistPreferences();
    renderAllViews();
    fetchSpeakingForMonth(state.currentMonth);
  });

  dom.nextMonthBtn.addEventListener("click", () => {
    state.currentMonth = addMonths(state.currentMonth, 1);
    state.selectedDate = "";
    persistPreferences();
    renderAllViews();
    fetchSpeakingForMonth(state.currentMonth);
  });

  dom.todayBtn.addEventListener("click", () => {
    const today = todayIso();
    const prevMonth = state.currentMonth;
    state.currentMonth = today.slice(0, 7);
    state.selectedDate = today;
    persistPreferences();
    renderAllViews();
    if (prevMonth !== state.currentMonth) {
      fetchSpeakingForMonth(state.currentMonth);
    }
  });

  dom.selectPresetBtn.addEventListener("click", () => {
    state.selectedTargets = [...DEFAULT_TARGETS];
    state.excludedCenterIds.clear();
    renderCityChips();
    persistPreferences();
    fetchSessions();
  });

  dom.selectTrMainBtn.addEventListener("click", () => {
    state.selectedTargets = [...TURKEY_ACTIVE_TARGETS];
    state.excludedCenterIds.clear();
    renderCityChips();
    persistPreferences();
    fetchSessions();
  });

  for (const tab of dom.viewTabs) {
    tab.addEventListener("click", () => {
      state.viewMode = tab.dataset.view;
      persistPreferences();
      renderAllViews();
    });
  }

  dom.centerFilterBtn.addEventListener("click", () => {
    const isHidden = dom.centerFilterPopover.hidden;
    dom.centerFilterPopover.hidden = !isHidden;
    dom.centerFilterBtn.setAttribute("aria-expanded", String(isHidden));
  });

  document.addEventListener("click", (evt) => {
    if (!dom.centerFilterPopover.hidden && !evt.target.closest(".center-filter-field")) {
      dom.centerFilterPopover.hidden = true;
      dom.centerFilterBtn.setAttribute("aria-expanded", "false");
    }
  });

  dom.centerSearchInput.addEventListener("input", renderCenterFilterList);

  dom.centersAllBtn.addEventListener("click", () => {
    state.excludedCenterIds.clear();
    renderCenterFilterList();
    renderAllViews();
  });

  dom.centersNoneBtn.addEventListener("click", () => {
    const allCenters = (state.rawResponse && state.rawResponse.centers) || [];
    state.excludedCenterIds = new Set(allCenters.map((c) => c.centreId));
    renderCenterFilterList();
    renderAllViews();
  });

  dom.openCatalogBtn.addEventListener("click", async () => {
    dom.citySearchInput.value = "";
    dom.catalogDialog.showModal();
    if (!state.countries.length) {
      state.countries = await fetchCountryCitiesCatalog();
    }
    renderCatalogCities();
  });

  dom.countrySelect.addEventListener("change", () => {
    dom.citySearchInput.value = "";
    renderCatalogCities();
  });

  dom.citySearchInput.addEventListener("input", renderCatalogCities);
  dom.applyCatalogBtn.addEventListener("click", () => dom.catalogDialog.close());

  dom.calendarGrid.addEventListener("keydown", (evt) => {
    const deltaMap = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const delta = deltaMap[evt.key];
    if (!delta) return;
    evt.preventDefault();
    const base = state.selectedDate || `${state.currentMonth}-01`;
    const nextIso = addDaysIso(base, delta);
    const nextMonth = nextIso.slice(0, 7);
    const monthChanged = state.currentMonth !== nextMonth;
    state.selectedDate = nextIso;
    state.currentMonth = nextMonth;
    renderAllViews();
    if (monthChanged) fetchSpeakingForMonth(state.currentMonth);
    const targetBtn = dom.calendarGrid.querySelector(`[data-date="${nextIso}"]`);
    if (targetBtn) targetBtn.focus();
  });
}

async function main() {
  loadPreferences();
  wireEvents();
  await Promise.all([initCatalog(), fetchSessions()]);
}

main();
