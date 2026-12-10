// Тести віджета з імітацією Scriptable, YASNO та GitHub Releases.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const useDist = process.argv.includes("--dist");
const scripts = new URL(useDist ? "../dist/" : "../src/", import.meta.url);
const readableCode = readFileSync(new URL("yasno-widget.js", scripts), "utf8");
const code = useDist ? readFileSync(new URL("yasno-widget.min.js", scripts), "utf8") : readableCode;
const loaderCode = readFileSync(new URL("yasno-widget-loader.js", scripts), "utf8");
const updateUrl = "https://github.com/s-varenia/yasno-widget/releases/latest/download/yasno-widget.min.js";
const fallbackUrl = "https://github.com/s-varenia/yasno-widget/releases/latest/download/yasno-widget.js";

// ---------------- мокі Scriptable ----------------
const fileStore = new Map();
globalThis.FileManager = {
  local: () => ({
    libraryDirectory: () => "lib://",
    joinPath: (u, n) => u + "/" + n,
    exists: (p) => fileStore.has(p),
    readString: (p) => fileStore.get(p),
    writeString: (p, s) => fileStore.set(p, s),
    remove: (p) => fileStore.delete(p),
  }),
};

let failNetwork = false;
let fixture = {};
let releaseSource;
let releaseStatus = 200;
let releaseRequests = 0;
let legacyRelease = false;
let outageRequests = 0;
globalThis.Request = class {
  constructor(url) { this.url = url; }
  async loadString() {
    const url = this.url.split("?")[0];
    assert(url === updateUrl || url === fallbackUrl, this.url);
    releaseRequests++;
    if (releaseSource == null) throw new Error("GitHub unavailable");
    if (legacyRelease) {
      this.response = { statusCode: url === updateUrl ? 404 : 200 };
      return url === updateUrl ? "Not Found" : readableCode;
    }
    this.response = { statusCode: releaseStatus };
    return releaseSource;
  }
  async loadJSON() {
    if (this.url.includes("/planned-outages")) outageRequests++;
    if (failNetwork) throw new Error("network unavailable");
    if (this.url.includes("/planned-outages")) return fixture;
    const url = new URL(this.url);
    switch (url.pathname.split("/").pop()) {
      case "regions": return [{ id: 25, value: "Київ", hasCities: false, dsos: [{ id: 902 }] }];
      case "streets": return url.searchParams.get("query") === "Хрещатик" ? [{ id: 100, value: "вул. Хрещатик" }] : [];
      case "houses": return url.searchParams.get("query") === "22" ? [{ id: 200, value: "22" }] : [];
      case "group": return { group: 20, subgroup: 1 };
    }
    throw new Error("unexpected URL: " + this.url);
  }
};

// Колір: зберігаємо обидва варіанти, щоб перевірити динамічні кольори на віджеті.
globalThis.__appearance = { dark: false };
globalThis.Color = class {
  constructor(...a) {
    this.args = a;
    if (typeof a[0] === "string") {
      const m = /^#?([0-9a-f]{6})$/i.exec(a[0]);
      this.red = m ? parseInt(m[1].slice(0, 2), 16) / 255 : 1;
    } else {
      this.red = typeof a[0] === "number" ? a[0] : 1;
    }
  }
  static white() { return new globalThis.Color("#FFFFFF"); }
  static black() { return new globalThis.Color("#000000"); }
  static dynamic(lightColor, darkColor) {
    return { light: lightColor, dark: darkColor };
  }
};

globalThis.SFSymbol = { named: name => ({ image: { symbol: name } }) };

globalThis.Rect = class { constructor(x, y, w, h) { Object.assign(this, { x, y, w, h }); } };
globalThis.Size = class { constructor(w, h) { Object.assign(this, { w, h }); } };
let screen = { width: 393, height: 852 };
let isPad = false;
globalThis.Device = { screenSize: () => screen, isPad: () => isPad };
globalThis.Point = class { constructor(x, y) { Object.assign(this, { x, y }); } };

globalThis.Path = class {
  constructor() { this.ops = []; }
  move(p) { this.ops.push(["move", p]); }
  addLine(p) { this.ops.push(["line", p]); }
  addEllipse(r) { this.ops.push(["ellipse", r]); }
  addRect(r) { this.ops.push(["rect", r]); }
  addRoundedRect(r, cw, ch) { this.ops.push(["rrect", r, cw, ch]); }
  closeSubpath() { this.ops.push(["close"]); }
};

globalThis.DrawContext = class {
  constructor() { this.ops = []; this._fill = null; this._fontSize = null; this._textColor = null; }
  setFillColor(c) { this._fill = c; }
  fillRect(r) { this.ops.push({ op: "fillRect", fill: this._fill, rect: r }); }
  fillEllipse(r) { this.ops.push({ op: "fillEllipse", fill: this._fill, rect: r }); }
  addPath(p) { this.ops.push({ op: "addPath", path: p }); }
  fillPath() { this.ops.push({ op: "fillPath", fill: this._fill }); }
  setFontSize(s) { this._fontSize = s; }
  setTextColor(c) { this._textColor = c; }
  setTextAlignedCenter() { this._align = "center"; }
  drawTextInRect(t, r) { this.ops.push({ op: "text", text: t, rect: r, color: this._textColor, size: this._fontSize, align: this._align }); }
  async getImage() { return { mock: "image", size: this.size, ops: this.ops }; }
};

const fontStub = { ofSize: () => ({}) };
globalThis.Font = {
  thin: fontStub, light: fontStub, regular: fontStub, medium: fontStub,
  semibold: fontStub, bold: fontStub, heavy: fontStub,
  boldSystemFont: () => ({}), semiboldSystemFont: size => ({ size }), mediumSystemFont: size => ({ size }),
  regularSystemFont: size => ({ size }), lightSystemFont: () => ({}), systemFont: () => ({}),
};

function makeStack() {
  const s = {
    _texts: [], _children: [], _imagesList: [], _refresh: 0,
    backgroundColor: null, cornerRadius: null, url: null, spacing: 0, size: null,
    layoutHorizontally() { s._layout = "h"; return s; },
    layoutVertically() { s._layout = "v"; return s; },
    setPadding() { return s; },
    centerAlignContent() { return s; },
    topAlignContent() { return s; },
    bottomAlignContent() { return s; },
    useDefaultPadding() { return s; },
    addSpacer(length) { (s._spacers ||= []).push(length); return {}; },
    addStack() { const c = makeStack(); s._children.push(c); return c; },
    addText(t) { const el = { text: t, font: null, textColor: null, lineLimit: 0, url: null }; s._texts.push(el); return el; },
    addDate(date) { const el = { date, timer: false, applyTimerStyle() { this.timer = true; } }; (s._dates ||= []).push(el); return el; },
    addImage(img) { const el = { image: img, imageSize: null, url: null }; s._imagesList.push(el); return el; },
    addRefreshButton(title) { s._refresh++; return { title }; },
    addButton(title, options) { s._refresh++; s._widgetButton = { title, id: options.id }; },
    presentLarge: async () => { globalThis.__presented = "large"; },
    presentSheet: async () => { globalThis.__presented = "sheet"; },
  };
  (globalThis.__allStacks ||= []).push(s);
  return s;
}
globalThis.ListWidget = function ListWidget() { return makeStack(); };

let addressForm;
globalThis.Alert = class {
  addAction() {}
  addCancelAction() {}
  addTextField() {}
  async presentAlert() { return addressForm ? 0 : 1; }
  textFieldValue(index) { return addressForm[index]; }
};

let capturedWidget = null;
globalThis.Script = { setWidget(w) { capturedWidget = w; } };
globalThis.config = { runsInWidget: true, widgetFamily: "large" };
globalThis.log = (...a) => console.log("[log]", ...a);

// ---------------- збір даних з дерева віджета ----------------
function collect(s, out) {
  for (const t of s._texts) out.texts.push(t.text);
  for (const d of s._dates || []) out.dates.push(d);
  out.refresh += s._refresh || 0;
  if (s.cornerRadius) out.pills++;
  for (const el of s._imagesList || []) {
    out.images++;
    out.imageSizes.push(el.imageSize);
    if (el.image && el.image.ops) {
      for (const op of el.image.ops) if (op.op === "text") out.imageTexts.push(op.text);
      out.imageOps.push(el.image.ops);
    }
  }
  for (const c of s._children) collect(c, out);
  return out;
}

// ---------------- запуск скрипта ----------------
async function run(codeToRun, label, opts = {}) {
  if (!opts.keepCache) fileStore.clear();
  capturedWidget = null;
  globalThis.__presented = null;
  globalThis.__appearance.dark = !!opts.dark;
  globalThis.args = "widgetParameter" in opts ? { widgetParameter: opts.widgetParameter } : undefined;
  if (opts.widgetAction) globalThis.args = { ...globalThis.args, widgetAction: opts.widgetAction };
  globalThis.config.runsInWidget = opts.app !== true;
  globalThis.config.runsInApp = opts.app === true;
  addressForm = opts.addressForm;
  globalThis.config.widgetFamily = opts.family || "large";
  screen = opts.screen || { width: 393, height: 852 };
  isPad = opts.isPad === true;
  const stacksBefore = (globalThis.__allStacks || []).length;
  try {
    await (0, eval)("(async () => {\n" + codeToRun + "\n})()");
  } catch (e) {
    console.log(`\n=== ${label}: ВИНАТОК ===\n`, e);
    process.exitCode = 1;
    return null;
  }
  const root = (globalThis.__allStacks || [])[stacksBefore];
  if (!root) { console.log(`\n=== ${label}: віджет не створено ===`); process.exitCode = 1; return null; }
  const out = collect(root, { texts: [], dates: [], imageTexts: [], imageOps: [], imageSizes: [], images: 0, refresh: 0, pills: 0 });
  out.root = root;
  console.log(`\n=== ${label} ===`);
  console.log(out.texts.join("\n"));
  if (out.imageTexts.length) console.log("(текст усередині картинок: " + out.imageTexts.join(" | ") + ")");
  console.log(`( картинок: ${out.images}, ↻-кнопок: ${out.refresh}, пілюль: ${out.pills}, url: ${out.root.url}, presented: ${globalThis.__presented})`);
  return out;
}


const now = new Date();
const kyivDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
const tomorrow = new Date(Date.parse(kyivDate + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
const day = (date, slots) => ({ date: date + "T00:00:00+02:00", status: "ScheduleApplies", slots });
fixture = { "20.1": { today: day(kyivDate, [{ start: 0, end: 1440, type: "Definite" }]), tomorrow: day(tomorrow, [{ start: 0, end: 180, type: "Definite" }, {start: 180, end: 1440, type: "NotPlanned" }]), updatedOn: now.toISOString() } };
let result = await run(code, "Графік за чергою", {widgetParameter: "20.1|Дім"});
assert(result.texts.includes("Дім"));
assert(result.texts.some(t => t.includes("черга 20.1")));
assert(result.texts.some(t => t.includes("Світло буде завтра з 03:00 через")));
assert(result.dates.length === 1 && result.dates[0].timer);
assert.equal(result.dates[0].date.getTime(), Date.parse(tomorrow + "T03:00:00+02:00"));
assert(result.texts.some(t => t.includes("00:00–24:00")));
assert(result.texts.includes("00:00–03:00"));

// Three independent outage windows and a tomorrow-only interval.
const continuous = fixture["20.1"];
const ranges = ["04:00–07:00", "13:30–19:30", "22:30–24:00"];
const waitingTomorrow = { ...continuous.tomorrow, status: "WaitingForSchedule", slots: [] };
fixture["20.1"] = { ...continuous, tomorrow: waitingTomorrow, today: day(kyivDate, [
  { start: 240, end: 420, type: "Definite" },
  { start: 810, end: 1170, type: "Definite" },
  { start: 1350, end: 1440, type: "Definite" },
]) };
const small = await run(code, "Small: шкала на всю ширину та три інтервали", {family: "small", widgetParameter: "20.1|Дім"});
assert.deepEqual(small.texts.filter(t => t.includes("–")), ranges);
assert.equal(small.images, 2);
assert.equal(small.imageSizes[1].w, 136);
assert.equal(small.dates.length, 0);
assert(!small.texts.includes("Сьогодні") && !small.texts.includes("Завтра"));
assert(small.root._texts.some(t => /^черга 20\.1 · оновл\. \d{2}:\d{2}$/.test(t.text)));
const medium = await run(code, "Medium: вісь і три інтервали на вузькому iPhone", {family: "medium", widgetParameter: "20.1|Дім", screen: { width: 320, height: 568 }});
assert.deepEqual(medium.texts.filter(t => t.includes("–")), ranges);
const hourTicks = result => result.texts.filter(t => /^\d{2}$/.test(t));
const everyThreeHours = ["00", "03", "06", "09", "12", "15", "18", "21", "24"];
assert.deepEqual(hourTicks(small), ["00", "06", "12", "18", "24"]);
assert.deepEqual(hourTicks(medium), everyThreeHours);
assert(!medium.texts.includes("Завтра"));
assert.equal(medium.imageSizes[1].w, 292 - 20 - 51 - 8);
const rangeRow = medium.root._children.at(-1)._children[0];
assert(findRenderedText(rangeRow, "сьог.:"));
assert(!medium.texts.includes("зав.:"));
assert.equal(findRenderedText(rangeRow, ranges[0]).font.size, 12);
assert(medium.root._spacers.includes(7));
assert.deepEqual([medium.root.backgroundColor.light.args[0], medium.root.backgroundColor.dark.args[0]],
  ["#F8F8FA", "#222327"]);
assert(medium.root._children[0]._children[0].backgroundColor.dark);
function barWidths(result) {
  const timeline = result.root._children.find(stack =>
    stack._children[0]?._children[0]?._texts[0]?.text === "Сьогодні");
  return timeline._children.slice(0, -1).map(row => row._imagesList[0]?.imageSize.w ?? row._children[1].size.w);
}
function findRenderedText(stack, text) {
  return stack._texts.find(item => item.text === text) ||
    stack._children.map(child => findRenderedText(child, text)).find(Boolean);
}
const largeOptions = {family: "large", widgetParameter: "20.1|Дім", screen: { width: 375, height: 667 }};
const tomorrowRanges = ["03:00–07:00", "12:30–16:00", "20:00–23:00"];
fixture["20.1"].tomorrow = day(tomorrow, [
  { start: 180, end: 420, type: "Definite" },
  { start: 750, end: 960, type: "Definite" },
  { start: 1200, end: 1380, type: "Definite" },
]);
const bothDays = await run(code, "Large: сьогодні ліворуч, завтра праворуч", largeOptions);
const columns = bothDays.root._children.at(-2);
assert.equal(columns._layout, "h");
assert.equal(columns._children.length, 2);
const [left, right] = columns._children;
assert.equal(left.size.w, right.size.w);
assert(findRenderedText(left, "Сьогодні світла не буде:"));
assert(findRenderedText(right, "Завтра світла не буде:"));
for (const range of ranges) {
  assert.equal(findRenderedText(left, range).font.size, 16);
  assert(!findRenderedText(right, range));
}
for (const range of tomorrowRanges) {
  assert.equal(findRenderedText(right, range).font.size, 16);
  assert(!findRenderedText(left, range));
}
const mediumBoth = await run(code, "Medium: два дні на вузькому iPhone", {
  ...largeOptions, family: "medium", screen: { width: 320, height: 568 },
});
const [mediumToday, mediumTomorrow] = mediumBoth.root._children.at(-1)._children;
assert(findRenderedText(mediumToday, "сьог.:"));
assert(findRenderedText(mediumTomorrow, "зав.:"));
assert.deepEqual(mediumBoth.texts.filter(t => t.includes("–")), [...ranges, ...tomorrowRanges]);
assert.deepEqual(hourTicks(mediumBoth), everyThreeHours);
fixture["20.1"].tomorrow = waitingTomorrow;
const expanded = await run(code, "Large: збільшені інтервали за сьогодні", largeOptions);
assert.equal(findRenderedText(expanded.root, "Сьогодні світла не буде:").font.size, 15);
for (const range of ranges) assert.equal(findRenderedText(expanded.root, range).font.size, 19);
const versionPattern = /(\bWIDGET_VERSION\s*=\s*)"([^"]+)"/;
const version = versionPattern.exec(code)[2];
assert(expanded.texts.includes("v" + version));
assert.equal(findRenderedText(small.root, ranges[0]).font.size, 15);
const ipadOptions = {isPad: true, widgetParameter: "20.1|Дім", screen: { width: 768, height: 1024 }};
const ipadSmall = await run(code, "iPad Small: компактна шкала та збільшені інтервали", {...ipadOptions, family: "small"});
assert.equal(ipadSmall.imageSizes[1].w, 123);
assert.equal(findRenderedText(ipadSmall.root, ranges[0]).font.size, 14);
const ipadMedium = await run(code, "iPad Medium: ширина полотна", {...ipadOptions, family: "medium"});
assert.equal(ipadMedium.imageSizes[1].w, 226.5);
assert.deepEqual(hourTicks(ipadMedium), everyThreeHours);
assert(ipadMedium.root._spacers.includes(7));
for (const widget of [medium, ipadMedium, mediumBoth]) {
  const metadata = widget.root._children[0]._children[1]._children[0];
  assert.match(metadata._texts[0].text, /оновлено \d{2}:\d{2}$/);
  assert.equal(metadata._texts[1].text, "· v" + version);
  assert.equal(metadata._texts[1].font.size, metadata._texts[0].font.size);
  assert(!findRenderedText(widget.root._children.at(-1), "· v" + version));
}
assert(!small.texts.some(t => t.startsWith("v" + version)));
const ipadLarge = await run(code, "iPad Large: шкала та збільшені інтервали", {...ipadOptions, family: "large"});
assert.deepEqual(barWidths(ipadLarge), [197.5, 197.5]);
assert.deepEqual(hourTicks(ipadLarge), ["00", "06", "12", "18", "24"]);
for (const range of ranges) assert.equal(findRenderedText(ipadLarge.root, range).font.size, 19);
assert(!ipadLarge.texts.some(t => t.startsWith("(")));
assert(ipadLarge.texts.includes("v" + version));
const originalSchedule = fixture["20.1"];
fixture["20.1"] = {
  ...originalSchedule,
  today: { ...originalSchedule.today, status: "NoOutages", slots: [] },
  tomorrow: day(tomorrow, [{ start: 120, end: 450, type: "Definite" }]),
};
const ipadMiniLarge = await run(code, "iPad mini Large: завтрашнє відключення і таймер в одному рядку", {
  ...ipadOptions, family: "large", screen: { width: 744, height: 1133 },
});
const countdownText = "Без світла завтра з 02:00 через";
const countdownBanner = ipadMiniLarge.root._children.find(stack => findRenderedText(stack, countdownText));
assert.equal(countdownBanner._children.length, 1);
const countdownRow = countdownBanner._children[0];
assert.equal(countdownRow._texts[0].font.size, 13.5);
const countdownTimer = countdownRow._children[0]._dates[0];
assert.equal(countdownTimer.font.size, 13.5);
assert(countdownTimer.timer);
fixture["20.1"] = originalSchedule;
const ipadXL = await run(code, "iPad Extra Large: широке полотно в альбомній орієнтації", {
  ...ipadOptions, family: "extraLarge", screen: { width: 1024, height: 768 },
});
assert.deepEqual(barWidths(ipadXL), [516.5, 516.5]);
assert.deepEqual(hourTicks(ipadXL), everyThreeHours);
assert.equal(findRenderedText(ipadXL.root, ranges[0]).font.size, 21);
assert(ipadXL.texts.includes("Завтра") && ipadXL.texts.includes("v" + version));
assert(ipadXL.texts.includes("Сьогодні світла не буде: (10 год 30 хв)"));
assert.deepEqual(ipadXL.texts.filter(t => t.startsWith("(")), ["(3 год)", "(6 год)", "(1 год 30 хв)"]);
assert(!ipadXL.texts.some(t => t.startsWith("Завтра світла не буде:")));
fixture["20.1"].today.slots.unshift({ start: 0, end: 60, type: "Definite" });
const dense = await run(code, "Більше трьох інтервалів у Small", {family: "small", widgetParameter: "20.1|Дім"});
assert(dense.texts.includes("+1"));
assert(!dense.texts.includes(ranges.at(-1)));
fixture["20.1"].today.slots.push({ start: 540, end: 600, type: "Definite" });
const denseMedium = await run(code, "Medium: п’ять інтервалів, один рядок і версія",
  {family: "medium", widgetParameter: "20.1|Дім", screen: { width: 320, height: 568 }});
assert.deepEqual(denseMedium.texts.filter(t => t.includes("–")), ["00:00–01:00", ranges[0], "09:00–10:00"]);
const mediumFooter = denseMedium.root._children.at(-1)._children[0];
assert.equal(mediumFooter._layout, "h");
assert.equal(mediumFooter._children.length, 4);
assert(mediumFooter._texts.some(t => t.text === "+2"));
assert(findRenderedText(denseMedium.root._children[0], "· v" + version));
fixture["20.1"].tomorrow = day(tomorrow, [{ start: 180, end: 225, type: "Definite" }]);
const denseXL = await run(code, "iPad Extra Large: ліве вирівнювання і підсумки за два дні", {
  ...ipadOptions, family: "extraLarge",
});
const [xlToday, xlTomorrow] = denseXL.root._children.at(-2)._children;
for (const column of [xlToday, xlTomorrow]) {
  assert.equal(column._children[0]._layout, "h");
  assert.deepEqual(column._children[0]._spacers, [undefined]);
}
assert(findRenderedText(xlToday, "Сьогодні світла не буде: (12 год 30 хв)"));
assert(findRenderedText(xlTomorrow, "Завтра світла не буде: (45 хв)"));
const tomorrowInterval = xlTomorrow._children[1];
assert(findRenderedText(tomorrowInterval, "03:00–03:45"));
assert.equal(findRenderedText(tomorrowInterval, "(45 хв)").font.size, 13);
assert(denseXL.texts.some(t => /^\+\d+$/.test(t)));
fixture["20.1"] = continuous;

// Re-render to seed the cache for the stale-data scenario below.
await run(code, "Підготувати кеш графіка", {widgetParameter: "20.1|Дім"});
failNetwork = true;
const cachePath = "lib:///yasno-cache.json";
const cache = JSON.parse(fileStore.get(cachePath));
cache.outages["25-902"].ts -= 3600000;
fileStore.set(cachePath, JSON.stringify(cache));
result = await run(code, "Застарілий кеш", {widgetParameter: "20.1|Дім", keepCache: true});
assert(result.texts.some(t => t.includes("КЕШ")));
failNetwork = false;

const refreshOptions = { family: "medium", widgetParameter: "20.1|Дім", keepCache: true };
const refreshControl = widget => widget.root._children[0]._widgetButton;
const beforeRefresh = await run(code, "Ручне оновлення: кнопка до натискання", refreshOptions);
assert.equal(refreshControl(beforeRefresh).title, "↻");
assert.equal(refreshControl(small), undefined);
const action = { widgetAction: { id: refreshControl(beforeRefresh).id } };
const requestsBeforeTap = outageRequests;
await run(code, "Ручне оновлення: запит попри свіжий кеш", { ...refreshOptions, ...action });
assert.equal(outageRequests, requestsBeforeTap + 1);
result = await run(code, "Ручне оновлення: галочка після перерисовки", refreshOptions);
assert.equal(refreshControl(result).title, "✓");
assert.equal(outageRequests, requestsBeforeTap + 1);
result = await run(code, "Ручне оновлення: інший віджет", { ...refreshOptions, widgetParameter: "20.1|Офіс" });
assert.equal(refreshControl(result).title, "↻");
failNetwork = true;
result = await run(code, "Ручне оновлення: помилка зі збереженням кешу", { ...refreshOptions, ...action });
assert.equal(refreshControl(result).title, "!");
assert(result.texts.some(t => t.startsWith("КЕШ")));
assert.equal(outageRequests, requestsBeforeTap + 2);
result = await run(code, "Ручне оновлення: помилка після перерисовки", refreshOptions);
assert.equal(refreshControl(result).title, "!");
const feedbackCache = JSON.parse(fileStore.get(cachePath));
assert.equal(result.root.refreshAfterDate.getTime() <= feedbackCache.refreshFeedback.until, true);
feedbackCache.refreshFeedback.until = Date.now() - 1;
fileStore.set(cachePath, JSON.stringify(feedbackCache));
result = await run(code, "Ручне оновлення: знову стрілка після завершення", refreshOptions);
assert.equal(refreshControl(result).title, "↻");
failNetwork = false;

fixture["20.1"].today.date = "2020-01-01T00:00:00+02:00";
result = await run(code, "Застаріла дата", {widgetParameter: "20.1|Дім"});
assert(result.texts.includes("Графік на сьогодні невідомий"));
fixture["20.1"].today = { date: kyivDate + "T00:00:00+02:00", status: "NoOutages", slots: [] };
result = await run(code, "Відключень немає", {widgetParameter: "20.1|Дім"});
assert(result.texts.some(t => t.includes("відключень не заплановано")));
fixture["20.1"].today.status = "EmergencyShutdowns";
result = await run(code, "Аварійні відключення", {widgetParameter: "20.1|Дім"});
assert(result.texts.includes("Аварійні відключення"));
result = await run(code, "Невірний параметр", {widgetParameter: "Хрещатик||Дім"});
assert(result.texts.includes("Адресу не вказано"));
failNetwork = true;
result = await run(code, "Помилка мережі", {widgetParameter: "20.1|Дім"});
assert(result.texts.includes("дані недоступні"));
failNetwork = false;
result = await run(code, "Зберегти адресу в Scriptable", {app: true, addressForm: ["Хрещатик", "22", "Мій дім"]});
assert(result.texts.includes("Мій дім"));
assert(result.texts.some(t => t.includes("черга 20.1")));
result = await run(code, "Віджет без параметра", {keepCache: true});
assert(result.texts.includes("Мій дім"));
result = await run(code, "Параметр має пріоритет", {widgetParameter: "20.1|Офіс", keepCache: true});
assert(result.texts.includes("Офіс"));
result = await run(code, "Невідома адреса не замінює збережену", {app: true, addressForm: ["Хрещатик", "99", "Інша адреса"], keepCache: true});
assert(result.texts.includes("не вдалося визначити чергу"));
result = await run(code, "Збережена адреса після невдалої зміни", {keepCache: true});
assert(result.texts.includes("Мій дім"));

releaseSource = code;
result = await run(loaderCode, "Перше завантаження з GitHub", {keepCache: true});
assert(result.texts.includes("Мій дім"));
assert(result.texts.includes("v" + version));
assert.equal(releaseRequests, 1);
result = await run(loaderCode, "Свіжий код працює з кешу", {keepCache: true});
assert(result.texts.includes("v" + version));
assert(result.texts.includes("Мій дім"));
assert.equal(releaseRequests, 1);

const loaderCachePath = "lib:///yasno-loader-cache.json";
const savedLoaderCache = JSON.parse(fileStore.get(loaderCachePath));
assert.equal(savedLoaderCache.url, updateUrl);
savedLoaderCache.checkedAt -= 16 * 60 * 1000;
fileStore.set(loaderCachePath, JSON.stringify(savedLoaderCache));
for (const [label, source, status] of [
  ["GitHub недоступний", null, 200],
  ["GitHub повернув HTTP 404", "Not Found", 404],
  ["Синтаксична помилка в оновленні", "// yasno-widget: scriptable\nconst", 200],
  ["Помилка виконання оновлення", '// yasno-widget: scriptable\nthrow new Error("bad update");', 200],
]) {
  releaseSource = source;
  releaseStatus = status;
  result = await run(loaderCode, label, {keepCache: true});
  assert(result.texts.includes("Мій дім"));
  assert(result.texts.includes("v" + version));
  assert.deepEqual(JSON.parse(fileStore.get(loaderCachePath)), savedLoaderCache);
}

releaseSource = code.replace("Аварійні відключення", "Нова версія графіка")
  .replace(versionPattern, '$1"9.9.9"');
result = await run(loaderCode, "Встановлення нової версії", {keepCache: true});
assert(result.texts.includes("Нова версія графіка"));
assert(result.texts.includes("v9.9.9"));
assert.equal(JSON.parse(fileStore.get(loaderCachePath)).code, releaseSource);
releaseSource = code;
const checksBeforeManualRun = releaseRequests;
result = await run(loaderCode, "Ручний запуск перевіряє оновлення одразу", {app: true, keepCache: true});
assert(result.texts.includes("Аварійні відключення"));
assert.equal(releaseRequests, checksBeforeManualRun + 1);

fileStore.set(loaderCachePath, JSON.stringify({ ...savedLoaderCache, url: "https://example.com/old-feed" }));
const checksBeforeMigration = releaseRequests;
result = await run(loaderCode, "Перехід на нове джерело зі збереженою адресою", {keepCache: true});
assert.equal(releaseRequests, checksBeforeMigration + 1);
assert(result.texts.includes("Мій дім"));
assert.equal(JSON.parse(fileStore.get(loaderCachePath)).url, updateUrl);

legacyRelease = true;
const checksBeforeFallback = releaseRequests;
result = await run(loaderCode, "У старому релізі доступний звичайний файл", { app: true, keepCache: true });
assert(result.texts.includes("v" + version));
assert.equal(releaseRequests, checksBeforeFallback + 2);
assert.equal(JSON.parse(fileStore.get(loaderCachePath)).code, readableCode);
legacyRelease = false;

fileStore.set(loaderCachePath, JSON.stringify({ ...savedLoaderCache, url: fallbackUrl, code: readableCode }));
releaseSource = null;
result = await run(loaderCode, "Оновлений завантажувач читає попередній кеш GitHub", { keepCache: true });
assert(result.texts.includes("v" + version));
result = await run(loaderCode, "Перший запуск без GitHub", {});
assert(result.texts.includes("Ясно · код недоступний"));
console.log("Усі перевірки пройдено.");


