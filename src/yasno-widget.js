// yasno-widget: scriptable
// ============================================================
//  Віджет «Відключення світла» для Scriptable (iOS/iPadOS)
//  Дані: офіційний API «Ясно» (app.yasno.ua) — графіки відключень
//
//  Запустіть скрипт у Scriptable, щоб зберегти адресу на iPhone.
//  Для окремого віджета можна вказати іншу адресу в Parameter:
//      вулиця|будинок|назва          наприклад:  Хрещатик|22|Дім
//  (префікс «вул.»/«просп.» — за бажанням; назва — за бажанням)
//
//  Якщо параметр порожній, використовується збережена адреса або CONFIG.
//
//  Також можна вказати чергу Києва: 20.1|Дім.
//  Тап по віджету відкриває сайт Ясно.
// ============================================================

// ---------- НАЛАШТУВАННЯ: адреси за замовчуванням ----------
const CONFIG = {
  // Використовується, якщо немає параметра віджета та збереженої адреси.
  // Формат: { name: "Дім", street: "Хрещатик", house: "22" }
  addresses: [],
  region: "Київ",      // регіон за замовчуванням
  cacheMinutes: 10,    // кеш графіка (хвилин)
};
// -----------------------------------------------------------

const WIDGET_VERSION = "1.0.9";

const API = "https://app.yasno.ua/api/blackout-service/public/shutdowns";
const YASNO_URL = "https://static.yasno.ua/kyiv/outages";
const REFRESH_ACTION = "refresh-outages";
const REFRESH_FEEDBACK_MS = 60000;

function adaptiveColor(light, dark) {
  return Color.dynamic(new Color(light), new Color(dark));
}

const P = {
  background: adaptiveColor("#F8F8FA", "#222327"),
  text: adaptiveColor("#15161B", "#F4F4F5"),
  muted: adaptiveColor("#616570", "#AEB3BF"),
  muted2: adaptiveColor("#656A75", "#A7ACB7"),
  bannerBg: adaptiveColor("#EDEEF2", "#303136"),
  bannerOffBg: adaptiveColor("#FFDEDB", "#552C2B"),
  bannerOffFg: adaptiveColor("#A52B24", "#FFAAA4"),
  track: adaptiveColor("#E2E5EB", "#363840"),
  iconOnBg: adaptiveColor("#C8EED8", "#224730"),
  iconOnFg: adaptiveColor("#155634", "#47DB76"),
  iconErrBg: adaptiveColor("#E3E4E8", "#373940"),
  iconErrFg: adaptiveColor("#626671", "#B9BDC6"),
};

// DrawContext фіксує колір у зображенні. Напівпрозорі минулі
// інтервали змішуються з фоном віджета після перемикання теми.
const CHART = {
  on: new Color("#27C554"),
  off: new Color("#FF483E"),
  pastOn: new Color("#27C554", 0.48),
  pastOff: new Color("#FF483E", 0.48),
  unknown: new Color("#80848F", 0.26),
  markerOutline: new Color("#191B21"),
  markerCenter: new Color("#F9FAFC"),
};

const LAYOUTS = {
  extraLarge: {
    icon: 56, pad: 18, gap: 12, tlSpacing: 5,
    titleFont: 27, subFont: 13, bannerFont: 15, dayFont: 13, axisFont: 12,
    headingFont: 13, rangeFont: 20, expandedRangeFont: 21, labelW: 82, barHeight: 19,
  },
  large: {
    icon: 54, pad: 17, gap: 13, tlSpacing: 5,
    titleFont: 25, subFont: 12, bannerFont: 14, dayFont: 12, axisFont: 11,
    headingFont: 12, rangeFont: 14, labelW: 72, barHeight: 17,
  },
  medium: {
    icon: 36, pad: 12, gap: 5, tlSpacing: 2,
    titleFont: 19, subFont: 11, bannerFont: 13, dayFont: 11, axisFont: 9,
    headingFont: 11, rangeFont: 12, labelW: 51, barHeight: 11,
  },
  small: {
    icon: 18, pad: 11, gap: 4, titleFont: 17, subFont: 10,
    bannerFont: 11, headingFont: 11, rangeFont: 15, tlSpacing: 2, axisFont: 9, barHeight: 11,
  },
};

function ipadCanvas(width, height) {
  // Apple HIG: розміри полотна iPadOS до зменшення на домашньому екрані.
  // Small, Medium/Large та Extra Large.
  if (width >= 1192) return [188, 412, 860];
  if (width >= 1024) return [170, 378.5, 795];
  if (width >= 954) return [162, 350, 726];
  if (width === 834 && height === 1112) return [150, 327.5, 682];
  if (width >= 820) return [155, 342, 715.5];
  if (width >= 810) return [146, 320.5, 669];
  return [141, 305.5, 634.5];
}

function widgetDimensions(family) {
  const screen = Device.screenSize();
  const width = Math.min(screen.width, screen.height);
  const height = Math.max(screen.width, screen.height);
  if (Device.isPad()) {
    const [small, large, extraLarge] = ipadCanvas(width, height);
    if (family === "small") return { width: small, height: small, isPad: true };
    return {
      width: family === "extraLarge" ? extraLarge : large,
      height: family === "medium" ? small : large,
      isPad: true,
    };
  }
  // Small, ширина Medium/Large, висота Large у пунктах.
  let sizes;
  if (width >= 428) sizes = [170, 364, 382];
  else if (width === 414 && height >= 896) sizes = [169, 360, 379];
  else if (width === 414 && height <= 736) sizes = [157, 348, 357];
  else if (width >= 390) sizes = [158, 338, 354];
  else if (width >= 375 && height < 812) sizes = [148, 321, 324];
  else if (width >= 360 && height >= 780) sizes = [155, 329, 345];
  else sizes = [141, 292, 311];
  if (family === "small") return { width: sizes[0], height: sizes[0] };
  return { width: sizes[1], height: family === "medium" ? sizes[0] : sizes[2] };
}

// ================= кеш (локальний файл) =================

const fm = FileManager.local();
const CACHE_PATH = fm.joinPath(fm.libraryDirectory(), "yasno-cache.json");
const ADDRESS_PATH = fm.joinPath(fm.libraryDirectory(), "yasno-address.json");

function loadCache() {
  try { return JSON.parse(fm.readString(CACHE_PATH)) || {}; } catch (e) { return {}; }
}
function saveCache(cache) {
  try { fm.writeString(CACHE_PATH, JSON.stringify(cache)); } catch (e) {}
}

function loadSavedAddress() {
  try {
    const address = JSON.parse(fm.readString(ADDRESS_PATH));
    return address && typeof address.street === "string" && typeof address.house === "string" && address.street && address.house ? address : null;
  } catch (e) {
    return null;
  }
}

async function promptAddress(current) {
  let address = current || {};
  let message = "Збережена адреса використовується, коли поле Parameter віджета порожнє.";
  while (true) {
    const form = new Alert();
    form.title = "Адреса в Києві";
    form.message = message;
    form.addTextField("Вулиця", address.street || "");
    form.addTextField("Номер будинку", address.house || "");
    form.addTextField("Назва (необов’язково)", address.name || "");
    form.addAction("Зберегти адресу");
    if (current) form.addAction("Перегляд графіка");
    form.addCancelAction("Скасувати");
    const action = await form.presentAlert();
    if (action < 0) return undefined;
    if (action !== 0) return null;

    address = {
      street: form.textFieldValue(0).trim(),
      house: form.textFieldValue(1).trim(),
      name: form.textFieldValue(2).trim(),
    };
    if (address.street && address.house) return address;
    message = "Вкажіть вулицю та номер будинку.";
  }
}

// ================= API =================

function qs(params) {
  const parts = [];
  for (const k of Object.keys(params)) {
    const v = params[k];
    if (v === null || v === undefined || v === "") continue;
    parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  }
  return parts.length ? "?" + parts.join("&") : "";
}

async function apiGet(path, params) {
  const req = new Request(API + path + qs(params || {}));
  return await req.loadJSON();
}

const norm = (s) => String(s).toLowerCase().replace(/\s+/g, " ").trim();

// ================= визначення черги за адресою =================

async function resolveAddress(cache, addr) {
  const regionName = addr.region || CONFIG.region;
  const key = [regionName, addr.city || "", addr.street, addr.house].join("|");
  if (cache.resolved && cache.resolved[key]) return cache.resolved[key];

  if (!cache.regions) cache.regions = await apiGet("/addresses/v2/regions");
  const region =
    cache.regions.find((r) => norm(r.value) === norm(regionName)) ||
    cache.regions.find((r) => norm(r.value).includes(norm(regionName)));
  if (!region) throw new Error("регіон не знайдено: " + regionName);

  let dso = (region.dsos || [])[0];
  if (addr.dso) dso = (region.dsos || []).find((d) => norm(d.name).includes(norm(addr.dso))) || dso;
  if (!dso) throw new Error("немає постачальника в регіоні " + region.value);

  let cityId = null;
  if (region.hasCities) {
    if (!addr.city) throw new Error("для регіону «" + region.value + "» додайте поле city");
    const cities = await apiGet("/addresses/v2/cities", { regionId: region.id, dsoId: dso.id, query: addr.city });
    const city = cities.find((c) => norm(c.value) === norm(addr.city)) || cities[0];
    if (!city) throw new Error("місто не знайдено: " + addr.city);
    cityId = city.id;
  }

  const streetQuery = addr.street.replace(/^(вул\.?|просп\.?|пр\.?|шосе|пл\.?):?\s+/i, "").trim();
  const streets = await apiGet("/addresses/v2/streets", {
    regionId: region.id, cityId: cityId, dsoId: dso.id, query: streetQuery || addr.street,
  });
  const exact = streets.filter((s) => norm(s.value) === norm(addr.street));
  const matches = streets.filter((s) => norm(s.value).includes(norm(streetQuery)));
  const street = exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : null;
  if (!street && matches.length > 1) throw new Error("знайдено кілька вулиць; уточніть повну назву");
  if (!street) throw new Error("вулицю не знайдено: " + addr.street);

  const houses = await apiGet("/addresses/v2/houses", {
    regionId: region.id, cityId: cityId, streetId: street.id, dsoId: dso.id, query: addr.house,
  });
  const house = houses.find((h) => norm(h.value) === norm(addr.house));
  if (!house) throw new Error("будинок не знайдено: " + addr.street + ", " + addr.house);

  const g = await apiGet("/addresses/v2/group", {
    regionId: region.id, streetId: street.id, houseId: house.id, dsoId: dso.id,
  });
  const groupKey = (typeof g === "object" && g !== null) ? String(g.group) + "." + String(g.subgroup || 0) : String(g);
  if (!/^\d+\.\d+$/.test(groupKey)) throw new Error("Ясно повернув невідому чергу; перевірте адресу на сайті");

  const resolved = { regionId: region.id, dsoId: dso.id, cityId: cityId, groupKey: groupKey, regionName: region.value };
  cache.resolved = cache.resolved || {};
  cache.resolved[key] = resolved;
  return resolved;
}

async function getOutages(cache, regionId, dsoId, forceRefresh) {
  const key = regionId + "-" + dsoId;
  const cached = cache.outages && cache.outages[key];
  if (!forceRefresh && cached && Date.now() - cached.ts < CONFIG.cacheMinutes * 60000) {
    return { data: cached.data, stale: false };
  }
  try {
    const data = await apiGet("/regions/" + regionId + "/dsos/" + dsoId + "/planned-outages");
    cache.outages = cache.outages || {};
    cache.outages[key] = { ts: Date.now(), data: data };
    return { data: data, stale: false };
  } catch (e) {
    if (cached) return { data: cached.data, stale: true };
    throw e;
  }
}

// ================= стан графіка =================

function fmtHM(min) {
  const p = (n) => String(n).padStart(2, "0");
  if (min === 1440) return "24:00";
  return p(Math.floor(min / 60) % 24) + ":" + p(min % 60);
}

function formatDuration(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return minutes + " хв";
  return hours + " год" + (minutes ? " " + minutes + " хв" : "");
}

function slotToDate(dateStr, min) {
  return new Date(dateStr).getTime() + min * 60000;
}

function kyivParts(date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const p = {}; for (const part of parts) p[part.type] = part.value;
  return { date: p.year + "-" + p.month + "-" + p.day, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

function dayInfo(day, nowMin) {
  if (day && day.status === "NoOutages") {
    return { hasSchedule: true, windows: [], current: null, slots: [{ start: 0, end: 1440, type: "NotPlanned" }] };
  }
  if (!day || day.status !== "ScheduleApplies" || !Array.isArray(day.slots) || !day.slots.length) {
    return { hasSchedule: false, emergency: !!day && day.status === "EmergencyShutdowns", windows: [], current: null, slots: [] };
  }
  const windows = [];
  for (const s of day.slots.slice().sort((a, b) => a.start - b.start)) {
    if (s.type !== "Definite") continue;
    const last = windows[windows.length - 1];
    if (last && last.end >= s.start) last.end = Math.max(last.end, s.end);
    else windows.push({ start: s.start, end: s.end });
  }
  const current = windows.find((w) => nowMin >= w.start && nowMin < w.end) || null;
  return { hasSchedule: true, windows: windows, current: current, slots: day.slots };
}

function computeState(entry, now) {
  const kyiv = kyivParts(now);
  const nowMin = kyiv.minutes;
  const nextDate = new Date(Date.parse(kyiv.date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  const days = entry ? [entry.today, entry.tomorrow].filter(Boolean) : [];
  const todayDay = days.find((d) => String(d.date || "").slice(0, 10) === kyiv.date);
  const tomorrowDay = days.find((d) => String(d.date || "").slice(0, 10) === nextDate);
  const today = dayInfo(todayDay, nowMin);
  const tomorrow = dayInfo(tomorrowDay, nowMin);
  let event = null; // { ts, label, kind }
  if (today.current) {
    const continuation = today.current.end === 1440 && tomorrow.windows.find((w) => w.start === 0);
    if (continuation) event = { ts: slotToDate(tomorrowDay.date, continuation.end), label: "Світло буде завтра з " + fmtHM(continuation.end), kind: "off" };
    else if (today.current.end === 1440 && !tomorrow.hasSchedule) event = null;
    else event = { ts: slotToDate(todayDay.date, today.current.end), label: "Світло буде з " + fmtHM(today.current.end), kind: "off" };
  } else {
    const nextToday = today.windows.find((w) => w.start > nowMin);
    if (nextToday) {
      event = { ts: slotToDate(todayDay.date, nextToday.start), label: "Без світла з " + fmtHM(nextToday.start), kind: "on" };
    } else if (today.hasSchedule && tomorrow.hasSchedule && tomorrow.windows.length) {
      const w = tomorrow.windows[0];
      event = { ts: slotToDate(tomorrowDay.date, w.start), label: "Без світла завтра з " + fmtHM(w.start), kind: "on" };
    }
  }
  return {
    nowMin: nowMin, today: today, tomorrow: tomorrow, event: event,
    inOutage: !!today.current, updatedOn: entry && entry.updatedOn,
  };
}

// «оновлено»: свіже — час HH:MM; старше доби — «вчора»; далі — «N дн. тому»
function updatedLabel(updatedOn) {
  if (!updatedOn) return null;
  const d = new Date(updatedOn);
  if (isNaN(d.getTime())) return null;
  const diff = Date.now() - d.getTime();
  const DAY = 24 * 3600 * 1000;
  if (diff < DAY) return fmtHM(kyivParts(d).minutes);
  if (diff < 2 * DAY) return "вчора";
  return Math.floor(diff / DAY) + " дн. тому";
}

// текст у «таблетці»-банері
function bannerFor(st) {
  if (st.today.emergency) return { text: "Аварійні відключення", off: true };
  if (!st.today.hasSchedule) return { text: "Графік на сьогодні невідомий", off: false };
  if (st.event) {
    return { text: st.event.label, off: st.inOutage, eventTs: st.event.ts };
  }
  if (st.inOutage) return { text: "Без світла до кінця дня", off: true };
  return { text: "Сьогодні більше відключень немає", off: false };
}

function footerLines(st) {
  const days = [["Сьогодні", st.today], ["Завтра", st.tomorrow]];
  return days.map(([name, info]) => {
    if (!info.hasSchedule) return null;
    const ranges = info.windows.map(({ start, end }) => {
      const endOfRange = Math.min(end, 1440);
      return { label: fmtHM(start) + "–" + fmtHM(endOfRange), minutes: endOfRange - start };
    });
    const totalMinutes = ranges.reduce((total, range) => total + range.minutes, 0);
    const title = ranges.length ? name + " світла не буде" : name + ": відключень не заплановано";
    return { day: name, title, ranges, totalMinutes };
  }).filter(Boolean);
}

function addStatusIcon(parent, kind, size) {
  const circle = horizontal(parent);
  circle.size = new Size(size, size);
  circle.cornerRadius = size / 2;
  circle.backgroundColor = kind === "on" ? P.iconOnBg : kind === "off" ? P.bannerOffBg : P.iconErrBg;
  circle.addSpacer();
  const bolt = circle.addImage(SFSymbol.named("bolt.fill").image);
  const symbolSize = Math.round(size / 2);
  bolt.imageSize = new Size(symbolSize, symbolSize);
  bolt.tintColor = kind === "on" ? P.iconOnFg : kind === "off" ? P.bannerOffFg : P.iconErrFg;
  circle.addSpacer();
}

// ================= малювання: таймлайн-бар =================

function fillRounded(ctx, x, y, width, height, radius, color) {
  if (width < 0.5) return;
  const path = new Path();
  const r = Math.min(radius, width / 2, height / 2);
  path.addRoundedRect(new Rect(x, y, width, height), r, r);
  ctx.addPath(path);
  ctx.setFillColor(color);
  ctx.fillPath();
}

async function barImage(spec, height, width) {
  const padY = 2;
  const imageHeight = height + 2 * padY;
  const ctx = new DrawContext();
  ctx.size = new Size(width, imageHeight);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const hourX = minute => Math.max(0, Math.min(width, minute / 1440 * width));
  const nowX = spec.marker ? hourX(spec.nowMin) : 0;
  for (const slot of spec.info.slots) {
    const start = hourX(slot.start);
    const end = hourX(slot.end);
    if (end <= start) continue;
    const drawnEnd = end === width ? end : end - Math.min(2, (end - start) / 3);
    const off = slot.type === "Definite";
    const on = slot.type === "NotPlanned";
    const color = off ? CHART.off : on ? CHART.on : CHART.unknown;
    const pastColor = off ? CHART.pastOff : on ? CHART.pastOn : CHART.unknown;
    const split = Math.max(start, Math.min(nowX, drawnEnd));
    fillRounded(ctx, start, padY, split - start, height, height / 2, pastColor);
    fillRounded(ctx, split, padY, drawnEnd - split, height, height / 2, color);
  }
  if (spec.marker) {
    const markX = Math.max(0, Math.min(width - 4, nowX - 2));
    fillRounded(ctx, markX, 0, 4, imageHeight, 2, CHART.markerOutline);
    fillRounded(ctx, markX + 1, 0, 2, imageHeight, 1, CHART.markerCenter);
  }
  return await ctx.getImage();
}

// ================= складання віджета =================

function addLine(stack, text, font, color, lines = 1, scale = 0.85) {
  const label = stack.addText(text);
  label.font = font;
  label.textColor = color;
  label.lineLimit = lines;
  label.minimumScaleFactor = scale;
}

function horizontal(parent, spacing = 0) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.spacing = spacing;
  return row;
}

function addBanner(root, banner, family, layout, contentWidth, now) {
  const small = family === "small";
  const hasTimer = banner.eventTs > now;
  const stacked = hasTimer && !layout.inlineBannerTimer &&
    (small || (family !== "medium" && contentWidth < 292 && banner.text.includes("завтра")));
  const pill = root.addStack();
  pill.layoutVertically();
  pill.spacing = 0;
  const verticalPad = layout.bannerPadY ?? (small ? 5 : 6);
  const horizontalPad = layout.bannerPadX ?? (small ? 4 : 11);
  pill.setPadding(verticalPad, horizontalPad, verticalPad, horizontalPad);
  pill.cornerRadius = small ? 13 : 22;
  pill.backgroundColor = banner.off ? P.bannerOffBg : P.bannerBg;

  const color = banner.off ? P.bannerOffFg : P.text;
  const font = Font.semiboldSystemFont(layout.bannerFont);
  const labelRow = horizontal(pill, 4);
  if (small) labelRow.addSpacer();
  addLine(labelRow, banner.text + (hasTimer && !stacked ? " через" : ""),
    font, color, small && !hasTimer ? 2 : 1, small ? 0.76 : 0.84);
  if (hasTimer) {
    const timerFont = small ? Font.mediumSystemFont(10) : font;
    const timerRow = stacked ? horizontal(pill, 3) : labelRow;
    if (stacked) {
      if (small) timerRow.addSpacer();
      addLine(timerRow, "через", timerFont, color);
    }
    // WidgetDate може розтягнутися на весь рядок і витіснити текст.
    const timerCell = timerRow.addStack();
    timerCell.size = new Size(layout.bannerTimerWidth ?? (small ? 44 : 60), 0);
    const timer = timerCell.addDate(new Date(banner.eventTs));
    timer.applyTimerStyle();
    timer.font = timerFont;
    timer.textColor = color;
    timer.lineLimit = 1;
    timer.minimumScaleFactor = 0.86;
    if (stacked) timerRow.addSpacer();
  }
  labelRow.addSpacer();
}

async function addTimeline(root, view, family, layout, contentWidth) {
  const timeline = root.addStack();
  timeline.layoutVertically();
  timeline.spacing = layout.tlSpacing;
  const small = family === "small";
  const labelGap = small ? 0 : 8;
  const labelWidth = small ? 0 : layout.labelW;
  const width = contentWidth - labelWidth - labelGap;
  const barHeight = layout.barHeight;
  const days = [["Сьогодні", view.barToday]];
  if (!small && family !== "medium") days.push(["Завтра", view.barTomorrow]);
  for (const [label, spec] of days) {
    if (!spec) continue;
    const row = horizontal(timeline, labelGap);
    if (!small) {
      const heading = row.addStack();
      heading.size = new Size(labelWidth, 0);
      addLine(heading, label, Font.semiboldSystemFont(layout.dayFont), P.muted);
    }
    if (spec.emptyText !== undefined) {
      const frame = horizontal(row);
      frame.size = new Size(width, barHeight + 4);
      const track = horizontal(frame);
      track.size = new Size(width, barHeight);
      track.cornerRadius = barHeight / 2;
      track.backgroundColor = P.track;
      track.addSpacer();
      const message = small ? (view.banner?.text || spec.emptyText) : spec.emptyText;
      addLine(track, message, Font.regularSystemFont(layout.axisFont), P.muted2);
      track.addSpacer();
    } else {
      const image = row.addImage(await barImage(spec, barHeight, width));
      image.imageSize = new Size(width, barHeight + 4);
    }
  }

  const axisRow = horizontal(timeline);
  if (!small) axisRow.addSpacer(labelWidth + labelGap);
  const ticks = horizontal(axisRow);
  ticks.size = new Size(width, 0);
  const hourStep = family === "medium" || family === "extraLarge" ? 3 : 6;
  for (let hour = 0; hour <= 24; hour += hourStep) {
    if (hour > 0) ticks.addSpacer();
    addLine(ticks, String(hour).padStart(2, "0"), Font.regularSystemFont(layout.axisFont), P.muted2);
  }
}

function addRange(row, range, font) {
  const item = horizontal(row, 4);
  const dot = item.addStack();
  dot.size = new Size(4, 4);
  dot.cornerRadius = 2;
  dot.backgroundColor = CHART.off;
  addLine(item, range.label, font, P.text);
}

function addMore(row, count) {
  if (count > 0) addLine(row, "+" + count, Font.mediumSystemFont(10), P.muted);
}

function addMediumFooter(root, days, layout) {
  const list = root.addStack();
  list.layoutVertically();
  list.spacing = 1;
  const rangeFont = Font.semiboldSystemFont(layout.rangeFont);
  const labelFont = Font.semiboldSystemFont(10);
  for (const [label, day] of days) {
    const row = horizontal(list, 5);
    const heading = row.addStack();
    heading.size = new Size(31, 0);
    addLine(heading, label, labelFont, P.muted);
    const ranges = day?.ranges;
    if (ranges?.length) {
      for (const range of ranges.slice(0, 3)) addRange(row, range, rangeFont);
      addMore(row, ranges.length - 3);
    } else {
      addLine(row, ranges ? "без відключень" : "графіка ще немає", labelFont, P.muted);
    }
    row.addSpacer();
  }
}

function addCompactFooter(root, ranges, layout) {
  const shown = ranges.slice(0, 3);
  const remaining = ranges.length - shown.length;
  const font = Font.semiboldSystemFont(layout.rangeFont);
  const list = root.addStack();
  list.layoutVertically();
  list.spacing = 1;
  for (let index = 0; index < shown.length; index++) {
    const row = horizontal(list);
    row.addSpacer();
    const centered = horizontal(row, 5);
    addRange(centered, shown[index], font);
    if (index === shown.length - 1) addMore(centered, remaining);
    row.addSpacer();
  }
}

function addLargeFooter(root, days, family, layout, contentWidth, dimensions) {
  const widgetHeight = dimensions.height;
  const twoDays = days.length === 2;
  const extraLarge = family === "extraLarge";
  const shortWidget = widgetHeight < 340;
  const roomForDividers = widgetHeight >= 325;
  const singleDayRanges = twoDays ? 0 : days[0].ranges.length;
  const expanded = widgetHeight >= 300 && singleDayRanges >= 1 && singleDayRanges <= 3;
  const columnGap = 14;
  const columnWidth = twoDays ? Math.floor((contentWidth - columnGap) / 2) : contentWidth;
  const parent = twoDays ? horizontal(root, columnGap) : root;
  if (twoDays) parent.topAlignContent();

  let max = shortWidget ? 3 : 5;
  let rangeSize = expanded ? (layout.expandedRangeFont || 19) : layout.rangeFont;
  if (twoDays) {
    max = widgetHeight >= 340 ? 4 : widgetHeight >= 300 ? 3 : 2;
    rangeSize = widgetHeight >= 340 ? 18 : widgetHeight >= 300 ? 16 : 13;
    if (dimensions.isPad) rangeSize = Math.max(rangeSize, layout.rangeFont);
  }
  const font = Font.semiboldSystemFont(rangeSize);
  const durationFont = extraLarge ? Font.mediumSystemFont(layout.headingFont) : null;
  for (const day of days) {
    const list = parent.addStack();
    list.layoutVertically();
    list.spacing = 4;
    if (twoDays) list.size = new Size(columnWidth, 0);

    const headingSize = expanded ? 15 : layout.headingFont;
    const heading = twoDays ? (extraLarge ? horizontal(list) : list.addStack()) : list;
    if (twoDays) heading.size = new Size(columnWidth, 25);
    const title = day.ranges.length ? day.title + ":" : day.title;
    const label = extraLarge ? title + " (" + formatDuration(day.totalMinutes) + ")" : title;
    addLine(heading, label, Font.mediumSystemFont(headingSize), expanded ? P.text : P.muted,
      twoDays && !extraLarge ? 2 : 1);
    if (extraLarge && twoDays) heading.addSpacer();

    const ranges = day.ranges.slice(0, max);
    for (let index = 0; index < ranges.length; index++) {
      if (expanded && roomForDividers && index > 0) {
        const divider = list.addStack();
        divider.size = new Size(columnWidth, 0.5);
        divider.backgroundColor = P.track;
      }
      const row = horizontal(list, 5);
      if (expanded && roomForDividers) row.setPadding(2, 0, 2, 0);
      const range = ranges[index];
      addRange(row, range, font);
      if (durationFont) addLine(row, "(" + formatDuration(range.minutes) + ")", durationFont, P.muted);
      if (index === ranges.length - 1) addMore(row, day.ranges.length - ranges.length);
      row.addSpacer();
    }
  }
}

function addVersionFooter(root) {
  const row = horizontal(root);
  row.addSpacer();
  addLine(row, "v" + WIDGET_VERSION, Font.regularSystemFont(10), P.muted2);
}

async function buildWidget(view, family, accessory = false, refreshFeedback = null) {
  const dimensions = widgetDimensions(family);
  const layout = { ...LAYOUTS[family] };
  const isNotice = view.kind === "notice";
  const medium = family === "medium";
  const tomorrow = medium && !isNotice && view.footer.find(day => day.day === "Завтра");
  if (family === "medium" && dimensions.height <= 148) {
    Object.assign(layout, { icon: 28, pad: 10, gap: 3, bannerFont: 12, bannerPadY: 4, tlSpacing: 0 });
  }
  if (tomorrow) {
    Object.assign(layout, { icon: 28, gap: 3, bannerFont: 12, bannerPadY: 3, tlSpacing: 0, axisFont: 8, barHeight: 9, rangeFont: 11 });
  }
  const smallHome = family === "small" && !accessory;
  if (smallHome && dimensions.height <= 141) {
    Object.assign(layout, { icon: 16, pad: 9, gap: 3, barHeight: 10, tlSpacing: 1, rangeFont: 14 });
  }
  if (accessory) Object.assign(layout, { icon: dimensions.height <= 141 ? 24 : 28, titleFont: 16 });
  const detailed = family === "large" || family === "extraLarge";
  if (detailed && dimensions.isPad && family === "large") layout.rangeFont = 18;
  if (detailed && dimensions.height < 340) Object.assign(layout, { icon: 43, gap: 9, pad: 14 });
  if (detailed && dimensions.height < 325) Object.assign(layout, { gap: 7, tlSpacing: 3, barHeight: 17 });
  if (family === "large" && dimensions.isPad && dimensions.width === 305.5) {
    Object.assign(layout, { bannerFont: 13.5, bannerPadX: 8, bannerTimerWidth: 54, inlineBannerTimer: true });
  }

  const contentWidth = dimensions.width - 2 * layout.pad;
  const root = new ListWidget();
  const now = Date.now();
  const refresh = refreshFeedback?.until ?? now + CONFIG.cacheMinutes * 60000;
  root.refreshAfterDate = new Date(view.banner && view.banner.eventTs > now ? Math.min(refresh, view.banner.eventTs) : refresh);
  const verticalPad = tomorrow && dimensions.height <= 148 ? 7 : layout.pad;
  root.setPadding(verticalPad, layout.pad, verticalPad, layout.pad);
  root.spacing = 0;
  root.backgroundColor = P.background;
  root.url = YASNO_URL;

  const top = horizontal(root, family === "small" ? 7 : 10);
  addStatusIcon(top, view.iconKind, layout.icon);
  const address = top.addStack();
  address.layoutVertically();
  address.spacing = 1;
  const titleSize = isNotice && family === "small" ? 14 : layout.titleFont;
  addLine(address, view.title, Font.boldSystemFont(titleSize), P.text, isNotice ? 2 : 1);
  const subtitle = family === "small" && !isNotice ? view.compactSubtitle : view.subtitle;
  if (medium) {
    const meta = horizontal(address, 3);
    const metaFont = Font.regularSystemFont(layout.subFont);
    if (subtitle) addLine(meta, subtitle, metaFont, P.muted, 1, 0.7);
    addLine(meta, (subtitle ? "· " : "") + "v" + WIDGET_VERSION, metaFont, P.muted2, 1, 1);
  } else if (subtitle && !(isNotice && family === "small" && view.title === "Адресу не вказано")) {
    if (smallHome) {
      root.addSpacer(2);
      addLine(root, subtitle, Font.regularSystemFont(layout.subFont), P.muted, 1, 0.72);
    } else {
      addLine(address, subtitle, Font.regularSystemFont(layout.subFont), P.muted);
    }
  }
  top.addSpacer();
  if (family !== "small") {
    if (typeof top.addButton === "function") {
      const title = refreshFeedback ? (refreshFeedback.succeeded ? "✓" : "!") : "↻";
      top.addButton(title, { id: REFRESH_ACTION });
    } else if (typeof top.addRefreshButton === "function") {
      top.addRefreshButton("↻");
    }
  }

  if (view.banner && !smallHome) {
    root.addSpacer(layout.gap);
    addBanner(root, view.banner, family, layout, contentWidth, now);
  }
  if (view.barToday && (family !== "small" || (smallHome && !isNotice))) {
    root.addSpacer(layout.gap);
    await addTimeline(root, view, family, layout, contentWidth);
  }
  const today = isNotice ? undefined : view.footer.find(day => day.day === "Сьогодні");
  const showCompactRanges = !accessory && !detailed && today?.ranges.length > 0;
  const showLargeFooter = detailed && !isNotice && view.footer.length > 0;
  if (showLargeFooter) root.addSpacer(dimensions.height >= 325 ? 12 : 7);
  else if (medium && (today || tomorrow)) root.addSpacer(tomorrow ? 5 : 7);
  else if (showCompactRanges) root.addSpacer(3);
  else if (isNotice) root.addSpacer(detailed ? 6 : 3);
  if (family === "small") root.addSpacer();

  if (isNotice) {
    const note = root.addStack();
    note.layoutVertically();
    note.spacing = 4;
    const lines = detailed ? view.footer : view.footer.slice(0, 1);
    for (const line of lines) {
      addLine(note, line, Font.regularSystemFont(layout.headingFont), P.muted, family === "small" ? 4 : 2);
    }
  } else if (showLargeFooter) {
    addLargeFooter(root, view.footer, family, layout, contentWidth, dimensions);
  } else if (medium && (today || tomorrow)) {
    const days = [["сьог.:", today]];
    if (tomorrow) days.push(["зав.:", tomorrow]);
    addMediumFooter(root, days, layout);
  } else if (showCompactRanges) {
    addCompactFooter(root, today.ranges, layout);
  }
  if (detailed) {
    root.addSpacer();
    addVersionFooter(root);
  }
  return root;
}

// ================= стани-повідомлення =================

function noticeView(opts) {
  return {
    kind: "notice",
    iconKind: "err",
    title: opts.title,
    subtitle: opts.subtitle,
    banner: null,
    barToday: { emptyText: opts.barToday },
    barTomorrow: { emptyText: "—" },
    footer: opts.lines,
  };
}

function okView(st, name, groupKey) {
  const upd = updatedLabel(st.updatedOn);
  return {
    kind: "ok",
    iconKind: !st.today.hasSchedule ? "err" : st.inOutage ? "off" : "on",
    title: name,
    subtitle: "черга " + groupKey + (upd ? " · оновлено " + upd : ""),
    compactSubtitle: "черга " + groupKey + (upd ? " · оновл. " + upd : ""),
    banner: bannerFor(st),
    barToday: st.today.hasSchedule
      ? { info: st.today, nowMin: st.nowMin, marker: true }
      : { emptyText: "графіка ще немає" },
    barTomorrow: st.tomorrow.hasSchedule
      ? { info: st.tomorrow }
      : { emptyText: "графіка ще немає" },
    footer: footerLines(st),
  };
}

// ================= головний потік =================

// нормалізація config.widgetFamily під наші три макети
function normalizeFamily(f) {
  if (f === "medium") return "medium";
  if (f === "small" || String(f).indexOf("accessory") === 0) return "small";
  if (f === "extraLarge") return "extraLarge";
  return "large";
}

async function main() {
  const cache = loadCache();
  const family = !config.runsInWidget ? "large" : normalizeFamily(config.widgetFamily);
  const canRefresh = config.runsInWidget && family !== "small";
  const manualRefresh = canRefresh && typeof args !== "undefined" && args?.widgetAction?.id === REFRESH_ACTION;

  // Параметр віджета має пріоритет над адресою, збереженою в застосунку.
  let param = "";
  try {
    param = (typeof args !== "undefined" && args && args.widgetParameter) ? String(args.widgetParameter).trim() : "";
  } catch (e) { param = ""; }

  let addr = null;
  let saveAddress = false;
  let formatHint = null;
  if (param) {
    const parts = param.split("|").map((s) => s.trim());
    if (/^\d+\.\d+$/.test(parts[0]) && parts.length <= 2) addr = { groupKey: parts[0], name: parts[1] || "Черга " + parts[0] };
    else if (parts[0] && parts[1]) addr = { street: parts[0], house: parts[1], name: parts[2] || "" };
    else formatHint = "у параметрі вкажіть вулицю та будинок: вулиця|будинок|назва";
  } else {
    addr = loadSavedAddress() || (CONFIG.addresses || [])[0] || null;
    if (config.runsInApp && !config.runsInWidget) {
      const input = await promptAddress(addr);
      if (input === undefined) return;
      if (input) {
        addr = input;
        saveAddress = true;
      }
    }
  }

  let view;
  let refreshSucceeded = false;
  if (!addr) {
    view = noticeView({
      title: "Адресу не вказано",
      subtitle: formatHint ? "перевірте параметр віджета" : "відкрийте скрипт у Scriptable",
      barToday: "адресу не вказано",
      lines: [
        formatHint || "Запустіть скрипт у Scriptable, щоб зберегти адресу.",
        "Або вкажіть у Parameter: Хрещатик|22|Дім",
      ],
    });
  } else {
    const name = addr.name || (addr.street + " " + addr.house);
    let resolved = null;
    try {
      resolved = addr.groupKey ? { regionId: 25, dsoId: 902, groupKey: addr.groupKey } : await resolveAddress(cache, addr);
    } catch (e) {
      view = noticeView({
        title: name,
        subtitle: "не вдалося визначити чергу",
        barToday: "чергу визначити не вдалося",
        lines: [e.message || String(e), saveAddress ? "Адресу не збережено. Запустіть скрипт, щоб спробувати ще раз." : "Перевірте адресу в Scriptable або в полі Parameter."],
      });
    }
    if (!view && resolved) {
      if (saveAddress) {
        try {
          fm.writeString(ADDRESS_PATH, JSON.stringify(addr));
        } catch (e) {
          const error = new Alert();
          error.title = "Не вдалося зберегти адресу";
          error.message = "Спробуйте запустити скрипт і зберегти адресу ще раз.";
          error.addAction("Гаразд");
          await error.presentAlert();
        }
      }
      let out = null;
      try {
        out = await getOutages(cache, resolved.regionId, resolved.dsoId, manualRefresh);
      } catch (e) {
        view = noticeView({
          title: name,
          subtitle: "дані недоступні",
          barToday: "не вдалося отримати графік",
          lines: [
            "Не вдалося отримати графік: сервіс Ясно не відповів (мережа або сервер).",
            "Тапніть на віджет, щоб перевірити на сайті Ясно, або ↻ — оновити.",
          ],
        });
      }
      if (!view && out) {
        const entry = out.data[resolved.groupKey];
        if (!entry) {
          view = noticeView({
            title: name,
            subtitle: "адресу не знайдено",
            barToday: "чергу визначити не вдалося",
            lines: ["Черга " + resolved.groupKey + " не знайдена в графіку.", "Формат параметра: вулиця|будинок|назва."],
          });
        } else {
          refreshSucceeded = !out.stale;
          view = okView(computeState(entry, new Date()), name, resolved.groupKey);
          if (out.stale) {
            view.subtitle = "КЕШ " + new Date(cache.outages[resolved.regionId + "-" + resolved.dsoId].ts).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" }) + " · " + view.subtitle;
            view.compactSubtitle += " · кеш";
          }
        }
      }
    }
  }
  let refreshFeedback = null;
  if (canRefresh) {
    const key = JSON.stringify([family, param, addr?.groupKey, addr?.street, addr?.house]);
    const now = Date.now();
    if (manualRefresh) {
      cache.refreshFeedback = { key, succeeded: refreshSucceeded, until: now + REFRESH_FEEDBACK_MS };
    }
    if (cache.refreshFeedback?.key === key && cache.refreshFeedback.until > now) {
      refreshFeedback = cache.refreshFeedback;
    }
  }
  saveCache(cache);

  const accessory = config.runsInWidget && String(config.widgetFamily).startsWith("accessory");
  const widget = await buildWidget(view, family, accessory, refreshFeedback);

  if (config.runsInWidget) {
    Script.setWidget(widget);
  } else {
    await widget.presentLarge();
  }
}

await main();
