/**
 * Pure client-side IDP IELTS API client, normalizer, Speaking matcher, and bounded localStorage TTL cache.
 * Uses IDP's CORS-enabled v1/v2 session-search endpoints directly from the browser (no backend required).
 */

const API_BASE = "https://api.session-search.prod.ielts.com";
const COUNTRY_CITY_URL = `${API_BASE}/v1/sessions/countryCity`;
const SESSIONS_SEARCH_URL = `${API_BASE}/v2/sessions/search`;
const BOOKING_BASE_URL = "https://bxsearch.ielts.idp.com/book-ielts/speaking";

const CACHE_PREFIX = "ieltscal:v1:cache:";
const CACHE_INDEX_KEY = "ieltscal:v1:cache_index";
const CATALOG_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const SESSIONS_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_CACHE_ENTRIES = 18;

export const TEST_TYPES = [
  { value: "Academic", label: "Academic", categories: ["IELTS"], modules: ["ACADEMIC"] },
  { value: "General Training", label: "General Training", categories: ["IELTS"], modules: ["GENERAL_TRAINING"] },
  { value: "", label: "All (Academic + General Training)", categories: ["IELTS"], modules: ["ACADEMIC", "GENERAL_TRAINING"] },
  { value: "Academic for UKVI", label: "Academic for UKVI", categories: ["IELTS_UKVI"], modules: ["ACADEMIC"] },
  { value: "General Training for UKVI", label: "General Training for UKVI", categories: ["IELTS_UKVI"], modules: ["GENERAL_TRAINING"] },
  { value: "Life Skills A1", label: "Life Skills A1", categories: ["LIFE_SKILLS"], modules: ["A1"] },
  { value: "Life Skills B1", label: "Life Skills B1", categories: ["LIFE_SKILLS"], modules: ["B1"] },
];

export const TEST_FORMAT_LABELS = {
  PB: "Paper-based",
  CD: "Computer-delivered",
  CDP: "Computer-delivered (Writing on paper)",
  IOL: "IELTS Online",
};

const BOOKING_MODULE_CODES = {
  ACADEMIC: "AC",
  GENERAL_TRAINING: "GT",
  A1: "A1",
  B1: "B1",
};

export const PRESET_CITIES = [
  { countryCode: "TUR", city: "Istanbul-European Side", label: "Istanbul Europe", countryName: "Turkey", featured: true },
  { countryCode: "TUR", city: "Istanbul-Asian Side", label: "Istanbul Asia", countryName: "Turkey", featured: true },
  { countryCode: "TUR", city: "Van", label: "Van", countryName: "Turkey", featured: true },
  { countryCode: "TUR", city: "Ankara", label: "Ankara", countryName: "Turkey", featured: true },
  { countryCode: "TUR", city: "Izmir", label: "Izmir", countryName: "Turkey", featured: true },
  { countryCode: "TUR", city: "Antalya", label: "Antalya", countryName: "Turkey", featured: true },
  { countryCode: "TUR", city: "Adana", label: "Adana", countryName: "Turkey", featured: true },
  { countryCode: "TUR", city: "Bursa", label: "Bursa", countryName: "Turkey", featured: true },
  { countryCode: "TUR", city: "Mersin", label: "Mersin", countryName: "Turkey", featured: true },
  { countryCode: "ARM", city: "Yerevan", label: "Yerevan", countryName: "Armenia", featured: true },
  { countryCode: "AZE", city: "Baku", label: "Baku", countryName: "Azerbaijan", featured: true },
];

const FALLBACK_COUNTRIES = [
  {
    countryCode: "TUR",
    countryName: "Turkey",
    cities: [
      { city: "Adana" },
      { city: "Ankara" },
      { city: "Antalya" },
      { city: "Bursa" },
      { city: "Istanbul-Asian Side" },
      { city: "Istanbul-European Side" },
      { city: "Izmir" },
      { city: "Mersin" },
      { city: "Van" },
    ],
  },
  { countryCode: "ARM", countryName: "Armenia", cities: [{ city: "Yerevan" }] },
  { countryCode: "AZE", countryName: "Azerbaijan", cities: [{ city: "Baku" }] },
];

const memoryCache = new Map();

function readCacheIndex() {
  try {
    const raw = localStorage.getItem(CACHE_INDEX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCacheIndex(entries) {
  try {
    localStorage.setItem(CACHE_INDEX_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage restriction.
  }
}

function evictOldestCacheEntry() {
  const index = readCacheIndex();
  if (!index.length) return false;
  index.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const victim = index.shift();
  if (victim && victim.key) {
    try {
      localStorage.removeItem(CACHE_PREFIX + victim.key);
    } catch {
      // Ignore.
    }
  }
  writeCacheIndex(index);
  return true;
}

export function cacheGet(key) {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem) {
    if (now < mem.expiresAt) {
      return mem.value;
    }
    memoryCache.delete(key);
  }
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.expiresAt !== "number" || now >= parsed.expiresAt) {
      localStorage.removeItem(CACHE_PREFIX + key);
      return null;
    }
    memoryCache.set(key, parsed);
    return parsed.value;
  } catch {
    return null;
  }
}

export function cacheSet(key, value, ttlMs) {
  const now = Date.now();
  const record = { value, expiresAt: now + ttlMs, savedAt: now };
  memoryCache.set(key, record);

  const payload = JSON.stringify(record);
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      localStorage.setItem(CACHE_PREFIX + key, payload);
      const index = readCacheIndex().filter((e) => e.key !== key);
      index.push({ key, ts: now });
      while (index.length > MAX_CACHE_ENTRIES) {
        index.sort((a, b) => (a.ts || 0) - (b.ts || 0));
        const oldest = index.shift();
        if (oldest) localStorage.removeItem(CACHE_PREFIX + oldest.key);
      }
      writeCacheIndex(index);
      return;
    } catch {
      if (!evictOldestCacheEntry()) break;
    }
  }
}

export function clearSessionCaches() {
  memoryCache.clear();
  try {
    const index = readCacheIndex();
    for (const entry of index) {
      if (entry && entry.key) {
        localStorage.removeItem(CACHE_PREFIX + entry.key);
      }
    }
    localStorage.removeItem(CACHE_INDEX_KEY);
  } catch {
    // Ignore.
  }
}

export function targetKey(countryCode, city) {
  return `${String(countryCode || "").trim().toUpperCase()}:${String(city || "").trim()}`;
}

export function parseTarget(token) {
  const trimmed = String(token || "").trim();
  if (!trimmed) return null;
  if (trimmed.includes(":")) {
    const idx = trimmed.indexOf(":");
    const cc = trimmed.slice(0, idx).trim().toUpperCase();
    const city = trimmed.slice(idx + 1).trim();
    if (!cc || !city) return null;
    return { countryCode: cc, city, key: targetKey(cc, city) };
  }
  const preset = PRESET_CITIES.find((p) => p.city.toLowerCase() === trimmed.toLowerCase());
  if (preset) {
    return { countryCode: preset.countryCode, city: preset.city, key: targetKey(preset.countryCode, preset.city) };
  }
  return { countryCode: "TUR", city: trimmed, key: targetKey("TUR", trimmed) };
}

export function parseTargets(raw) {
  if (!raw) {
    return [
      { countryCode: "TUR", city: "Istanbul-European Side", key: "TUR:Istanbul-European Side" },
      { countryCode: "TUR", city: "Istanbul-Asian Side", key: "TUR:Istanbul-Asian Side" },
      { countryCode: "TUR", city: "Van", key: "TUR:Van" },
      { countryCode: "ARM", city: "Yerevan", key: "ARM:Yerevan" },
    ];
  }
  const seen = new Set();
  const out = [];
  for (const part of String(raw).split(",")) {
    const parsed = parseTarget(part);
    if (parsed && !seen.has(parsed.key)) {
      seen.add(parsed.key);
      out.push(parsed);
    }
  }
  return out;
}

export function addDaysIso(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

export function defaultDateWindow(days = 180) {
  const now = new Date();
  const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return { fromDate: start, toDate: addDaysIso(start, days) };
}

export function localMinutes(dtStr) {
  if (!dtStr || dtStr.length < 16) return null;
  const y = Number(dtStr.slice(0, 4));
  const m = Number(dtStr.slice(5, 7));
  const d = Number(dtStr.slice(8, 10));
  const hh = Number(dtStr.slice(11, 13));
  const mm = Number(dtStr.slice(14, 16));
  if ([y, m, d, hh, mm].some(Number.isNaN)) return null;
  return Math.floor(Date.UTC(y, m - 1, d, hh, mm) / 60000);
}

function getTestTypeFilter(testType) {
  const found = TEST_TYPES.find((t) => t.value === testType);
  return found || { categories: ["IELTS"], modules: ["ACADEMIC", "GENERAL_TRAINING"] };
}

function extractCenterShortName(centreName, cityLabel) {
  if (!centreName) return cityLabel;
  let cleaned = centreName.trim();
  const prefixes = [
    "IDP IELTS Istanbul European Side - ",
    "IDP IELTS Turkey Istanbul - ",
    "IDP IELTS Turkey - ",
    "IDP IELTS Turkey ",
    "IDP IELTS - ",
    "IDP IELTS ",
    "IDP Education ",
  ];
  for (const prefix of prefixes) {
    if (cleaned.startsWith(prefix)) {
      cleaned = cleaned.slice(prefix.length).trim();
      break;
    }
  }
  cleaned = cleaned.replace(" - Computer Delivered", "").trim();
  if (cleaned.toLowerCase().startsWith(`${cityLabel.toLowerCase()} - `)) {
    cleaned = cleaned.slice(cityLabel.length + 3).trim();
  }
  return cleaned || centreName;
}

function formatAddress(addr) {
  if (!addr || typeof addr !== "object") return "";
  return [addr.line1, addr.line2, addr.line3, addr.line4]
    .map((s) => String(s || "").trim())
    .filter(Boolean)
    .join(", ");
}

export function buildBookingUrl(item, countryCode) {
  const loc = item.testLocation || {};
  const localDtRaw = String(item.testStartLocalDatetime || "");
  const localDt = localDtRaw.length >= 19 ? localDtRaw.slice(0, 19) : localDtRaw;
  const localDate = localDt.slice(0, 10);
  if (
    !localDt ||
    !localDate ||
    !item.sessionId ||
    !loc.id ||
    !loc.name ||
    !item.externalBookableProductId ||
    !loc.externalReferenceId ||
    !item.testLocalTimeZone
  ) {
    return null;
  }

  const speaking = loc.speakingRange || {};
  const priorDays = Math.max(0, Number(speaking.priorLrwDays || 0));
  const postDays = Math.max(0, Number(speaking.postLrwDays || 0));
  const speakingStart = addDaysIso(localDate, -priorDays);
  const speakingEnd = addDaysIso(localDate, postDays);

  const rawMod = String(item.testModule || "ACADEMIC").trim().toUpperCase();
  const params = new URLSearchParams({
    lrwStartDateTime: localDt,
    testCategory: String(item.testCategory || "IELTS").trim(),
    testDeliveryFormat: String(item.testFormat || "CD").trim().toUpperCase(),
    testModule: BOOKING_MODULE_CODES[rawMod] || rawMod,
    testLocationId: String(loc.id),
    sessionId: String(item.sessionId),
    speakingStartDate: speakingStart,
    speakingEndDate: speakingEnd,
    testLocationName: String(loc.name),
    externalBookableProductId: String(item.externalBookableProductId),
    testLocalTimeZone: String(item.testLocalTimeZone),
    externalLocationId: String(loc.externalReferenceId),
    enablev2session: "yes",
  });
  if (countryCode) {
    params.set("countryCode", String(countryCode).trim().toUpperCase());
  }
  return `${BOOKING_BASE_URL}?${params.toString()}`;
}

function normalizeLrwSession(item, target, countryName) {
  const loc = item.testLocation || {};
  const localDt = String(item.testStartLocalDatetime || "");
  const dateStr = localDt.slice(0, 10);
  const timeStr = localDt.slice(11, 16);
  const seat = item.seatAvailability || {};
  const fee = item.testFee || {};
  const speaking = loc.speakingRange || {};
  const centreName = String(loc.name || "Unknown Center").trim();
  const fmt = String(item.testFormat || "CD").trim().toUpperCase();
  const mod = String(item.testModule || "ACADEMIC").trim().toUpperCase();
  const cat = String(item.testCategory || "IELTS").trim().toUpperCase();

  return {
    sessionId: String(item.sessionId || ""),
    title: `${mod === "GENERAL_TRAINING" ? "General Training" : mod === "ACADEMIC" ? "Academic" : mod} - ${cat === "IELTS_UKVI" ? "IELTS UKVI" : cat}`,
    testModule: mod,
    testCategory: cat,
    testFormat: fmt,
    testFormatLabel: TEST_FORMAT_LABELS[fmt] || fmt,
    date: dateStr,
    time: timeStr,
    dateTimeLocal: localDt.slice(0, 19),
    timeZone: String(item.testLocalTimeZone || ""),
    centreId: String(loc.id || centreName),
    centreName,
    centreShortName: extractCenterShortName(centreName, target.city),
    address: formatAddress(loc.address),
    seatRemaining: Number(seat.remaining || 0),
    seatMax: Number(seat.maxAvailable || 0),
    fee: fee.totalAmount ?? null,
    feeCurrency: String(fee.currencyCodeIso3 || ""),
    speakingPriorDays: Number(speaking.priorLrwDays || 0),
    speakingPostDays: Number(speaking.postLrwDays || 0),
    bookingUrl: buildBookingUrl(item, target.countryCode),
    targetKey: target.key,
    countryCode: target.countryCode,
    cityLabel: target.city,
    countryName,
  };
}

export function aggregateCalendarData(sessions) {
  const byDate = {};
  const centersIndex = {};

  for (const sess of sessions) {
    const day = sess.date;
    if (!day) continue;
    const cid = sess.centreId;

    if (!centersIndex[cid]) {
      centersIndex[cid] = {
        centreId: cid,
        centreName: sess.centreName,
        centreShortName: sess.centreShortName,
        address: sess.address,
        cityLabel: sess.cityLabel,
        countryCode: sess.countryCode,
        countryName: sess.countryName,
        targetKey: sess.targetKey,
        sessionCount: 0,
        totalSeatsRemaining: 0,
        totalSeatsMax: 0,
      };
    }
    centersIndex[cid].sessionCount += 1;
    centersIndex[cid].totalSeatsRemaining += sess.seatRemaining;
    centersIndex[cid].totalSeatsMax += sess.seatMax;

    if (!byDate[day]) {
      byDate[day] = {
        date: day,
        sessionCount: 0,
        centerCount: 0,
        totalSeatsRemaining: 0,
        totalSeatsMax: 0,
        centersMap: {},
      };
    }
    const dayBucket = byDate[day];
    dayBucket.sessionCount += 1;
    dayBucket.totalSeatsRemaining += sess.seatRemaining;
    dayBucket.totalSeatsMax += sess.seatMax;

    if (!dayBucket.centersMap[cid]) {
      dayBucket.centersMap[cid] = {
        centreId: cid,
        centreName: sess.centreName,
        centreShortName: sess.centreShortName,
        address: sess.address,
        cityLabel: sess.cityLabel,
        countryCode: sess.countryCode,
        countryName: sess.countryName,
        targetKey: sess.targetKey,
        totalSeatsRemaining: 0,
        totalSeatsMax: 0,
        sessionCount: 0,
        sessions: [],
      };
    }
    const cBucket = dayBucket.centersMap[cid];
    cBucket.totalSeatsRemaining += sess.seatRemaining;
    cBucket.totalSeatsMax += sess.seatMax;
    cBucket.sessionCount += 1;
    cBucket.sessions.push(sess);
  }

  const formattedDays = {};
  for (const day of Object.keys(byDate).sort()) {
    const bucket = byDate[day];
    const centers = Object.values(bucket.centersMap).sort(
      (a, b) =>
        b.totalSeatsRemaining - a.totalSeatsRemaining ||
        a.cityLabel.localeCompare(b.cityLabel) ||
        a.centreName.localeCompare(b.centreName)
    );
    for (const c of centers) {
      c.sessions.sort((a, b) => a.time.localeCompare(b.time) || a.testModule.localeCompare(b.testModule));
    }
    formattedDays[day] = {
      date: day,
      sessionCount: bucket.sessionCount,
      centerCount: centers.length,
      totalSeatsRemaining: bucket.totalSeatsRemaining,
      totalSeatsMax: bucket.totalSeatsMax,
      centers,
    };
  }

  const centers = Object.values(centersIndex).sort(
    (a, b) =>
      a.countryName.localeCompare(b.countryName) ||
      a.cityLabel.localeCompare(b.cityLabel) ||
      a.centreName.localeCompare(b.centreName)
  );

  return { byDate: formattedDays, centers };
}

export async function fetchCountryCitiesCatalog(refresh = false) {
  const key = "catalog:countryCity:v1";
  if (!refresh) {
    const cached = cacheGet(key);
    if (cached) return cached;
  }

  const params = new URLSearchParams();
  for (const skill of ["LISTENING", "READING", "WRITING"]) params.append("languageSkills", skill);
  for (const fmt of ["CD", "PB", "CDP"]) params.append("testDeliveryFormats", fmt);
  for (const mod of ["ACADEMIC", "GENERAL_TRAINING"]) params.append("testModules", mod);
  for (const cat of ["IELTS", "IELTS_UKVI"]) params.append("testCategories", cat);

  try {
    const resp = await fetch(`${COUNTRY_CITY_URL}?${params.toString()}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const list = (data.countryCities || [])
      .filter((c) => c.countryCode && c.countryName && Array.isArray(c.cities) && c.cities.length)
      .map((c) => ({
        countryCode: String(c.countryCode).toUpperCase(),
        countryName: String(c.countryName),
        cities: c.cities
          .map((x) => ({ city: String(x.city || "").trim() }))
          .filter((x) => x.city)
          .sort((a, b) => a.city.localeCompare(b.city)),
      }))
      .sort((a, b) => a.countryName.localeCompare(b.countryName));

    if (list.length) {
      cacheSet(key, list, CATALOG_TTL_MS);
      return list;
    }
  } catch {
    // Fall back to curated core countries when offline or transiently failing.
  }
  return FALLBACK_COUNTRIES;
}

async function fetchTargetSessions(target, countryName, testType, fromDate, toDate, refresh) {
  const cKey = `lrw:${target.key}:${testType}:${fromDate}:${toDate}`;
  if (!refresh) {
    const cached = cacheGet(cKey);
    if (cached) return cached;
  }

  const { categories, modules } = getTestTypeFilter(testType);
  const resp = await fetch(SESSIONS_SEARCH_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      dayOfPaperTest: 0,
      testCategories: categories,
      fromTestStartDateLocal: fromDate,
      toTestStartDateLocal: toDate,
      languageSkills: ["L", "R", "W"],
      order: "A",
      page: 1,
      pageSize: 0,
      sortBy: "TEST_START_DATE",
      testDeliveryFormats: ["CD", "PB", "CDP"],
      testModules: modules,
      timesOfDay: ["MORNING", "AFTERNOON"],
      countryCode: target.countryCode,
      city: target.city,
    }),
  });

  if (resp.status === 404) {
    cacheSet(cKey, [], SESSIONS_TTL_MS);
    return [];
  }
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const data = await resp.json();
  const deduped = new Map();
  for (const item of data.items || []) {
    const norm = normalizeLrwSession(item, target, countryName);
    if (norm.sessionId && !deduped.has(norm.sessionId)) {
      deduped.set(norm.sessionId, norm);
    }
  }
  const sessions = Array.from(deduped.values());
  cacheSet(cKey, sessions, SESSIONS_TTL_MS);
  return sessions;
}

export async function aggregateSessions({
  targets,
  countriesCatalog,
  testType = "Academic",
  fromDate,
  toDate,
  refresh = false,
}) {
  const catalogList = countriesCatalog && countriesCatalog.length ? countriesCatalog : FALLBACK_COUNTRIES;
  const countryNames = new Map(catalogList.map((c) => [c.countryCode, c.countryName]));
  const allSessions = new Map();
  const errors = [];

  const results = await Promise.allSettled(
    targets.map((t) =>
      fetchTargetSessions(
        t,
        countryNames.get(t.countryCode) || t.countryCode,
        testType,
        fromDate,
        toDate,
        refresh
      )
    )
  );

  results.forEach((res, idx) => {
    const t = targets[idx];
    if (res.status === "fulfilled") {
      for (const s of res.value) {
        allSessions.set(s.sessionId, s);
      }
    } else {
      errors.push({ target: t.key, message: res.reason?.message || "Request failed" });
    }
  });

  const list = Array.from(allSessions.values()).sort(
    (a, b) =>
      a.dateTimeLocal.localeCompare(b.dateTimeLocal) ||
      a.cityLabel.localeCompare(b.cityLabel) ||
      a.centreName.localeCompare(b.centreName)
  );
  const grouped = aggregateCalendarData(list);

  return {
    meta: {
      fromDate,
      toDate,
      testType,
      fetchedAtEpoch: Math.floor(Date.now() / 1000),
      totalSessions: list.length,
      totalDatesWithSessions: Object.keys(grouped.byDate).length,
      totalCenters: grouped.centers.length,
      errors,
    },
    byDate: grouped.byDate,
    centers: grouped.centers,
  };
}

export async function fetchSpeakingSlots({
  locationIds,
  fromDate,
  toDate,
  testType = "Academic",
  refresh = false,
}) {
  const cleanLocs = Array.from(new Set((locationIds || []).map((s) => String(s || "").trim()).filter(Boolean))).sort();
  if (!cleanLocs.length) {
    return { meta: { totalSlots: 0 }, slotsByKey: {} };
  }

  const cKey = `spk:${testType}:${fromDate}:${toDate}:${cleanLocs.join(",")}`;
  if (!refresh) {
    const cached = cacheGet(cKey);
    if (cached) return cached;
  }

  const { categories, modules } = getTestTypeFilter(testType);
  const chunkSize = 12;
  const chunks = [];
  for (let i = 0; i < cleanLocs.length; i += chunkSize) {
    chunks.push(cleanLocs.slice(i, i + chunkSize));
  }

  const responses = await Promise.all(
    chunks.map(async (chunk) => {
      const resp = await fetch(SESSIONS_SEARCH_URL, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          dayOfPaperTest: 0,
          testCategories: categories,
          fromTestStartDateLocal: fromDate,
          toTestStartDateLocal: toDate,
          languageSkills: ["S"],
          order: "A",
          page: 1,
          pageSize: 0,
          sortBy: "TEST_START_DATE",
          testDeliveryFormats: ["CD", "PB", "CDP"],
          testModules: modules,
          timesOfDay: ["MORNING", "AFTERNOON"],
          testLocationIds: chunk,
        }),
      });
      if (resp.status === 404) return [];
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      return data.items || [];
    })
  );

  const slotsByKey = {};
  const seen = new Set();
  let totalSlots = 0;

  for (const items of responses) {
    for (const item of items) {
      const sid = String(item.sessionId || "");
      if (sid && seen.has(sid)) continue;
      if (sid) seen.add(sid);

      const seat = item.seatAvailability || {};
      const remaining = Number(seat.remaining || 0);
      if (remaining <= 0) continue;

      const locId = String((item.testLocation || {}).id || "");
      const dtLocal = String(item.testStartLocalDatetime || "");
      if (!locId || dtLocal.length < 16) continue;

      const dayStr = dtLocal.slice(0, 10);
      const timeStr = dtLocal.slice(11, 16);
      const cat = String(item.testCategory || "IELTS").trim().toUpperCase();
      const mod = String(item.testModule || "ACADEMIC").trim().toUpperCase();
      const fmt = String(item.testFormat || "CD").trim().toUpperCase();
      const bucketKey = `${locId}|${cat}|${mod}|${fmt}|${dayStr}`;

      if (!slotsByKey[bucketKey]) slotsByKey[bucketKey] = [];
      slotsByKey[bucketKey].push({
        date: dayStr,
        time: timeStr,
        dateTimeLocal: dtLocal.slice(0, 19),
        remaining,
      });
      totalSlots += 1;
    }
  }

  for (const list of Object.values(slotsByKey)) {
    list.sort((a, b) => a.dateTimeLocal.localeCompare(b.dateTimeLocal));
  }

  const result = {
    meta: {
      fromDate,
      toDate,
      testType,
      totalSlots,
      fetchedAtEpoch: Math.floor(Date.now() / 1000),
    },
    slotsByKey,
  };
  cacheSet(cKey, result, SESSIONS_TTL_MS);
  return result;
}

export function filterSpeakingSlotsForSession(sess, slotsByKey) {
  if (!slotsByKey) return null;
  const lrwMins = localMinutes(sess.dateTimeLocal);
  if (lrwMins === null) return { slotCount: 0, availableSeats: 0, slots: [] };

  const prior = Math.max(0, Number(sess.speakingPriorDays || 0));
  const post = Math.max(0, Number(sess.speakingPostDays || 0));
  const cat = String(sess.testCategory || "IELTS").toUpperCase();
  const mod = String(sess.testModule || "ACADEMIC").toUpperCase();
  const fmt = String(sess.testFormat || "CD").toUpperCase();

  // IDP excludes speaking slots overlapping [lrw_start - 20m, lrw_start + 3h) on the same day.
  const blockStart = lrwMins - 20;
  const blockEnd = lrwMins + 180;
  const valid = [];

  for (let offset = -prior; offset <= post; offset++) {
    const checkDay = addDaysIso(sess.date, offset);
    const key = `${sess.centreId}|${cat}|${mod}|${fmt}|${checkDay}`;
    const candidates = slotsByKey[key] || [];
    for (const slot of candidates) {
      if ((slot.remaining || 0) <= 0) continue;
      const sMins = localMinutes(slot.dateTimeLocal);
      if (sMins === null) continue;
      if (slot.date === sess.date && sMins > blockStart && sMins < blockEnd) {
        continue;
      }
      valid.push(slot);
    }
  }

  valid.sort((a, b) => a.dateTimeLocal.localeCompare(b.dateTimeLocal));
  const availableSeats = valid.reduce((acc, s) => acc + Number(s.remaining || 0), 0);
  return {
    slotCount: valid.length,
    availableSeats,
    slots: valid,
  };
}
