// Встановіть цей файл у Scriptable один раз. Далі він завантажує оновлення віджета.
// Завантажувач використовує файл з останнього стабільного релізу GitHub.
const RELEASE_URL = "https://github.com/s-varenia/yasno-widget/releases/latest/download/";
const UPDATE_URL = RELEASE_URL + "yasno-widget.min.js";
const FALLBACK_URL = RELEASE_URL + "yasno-widget.js";
const CHECK_INTERVAL = 15 * 60 * 1000;
const loaderFiles = FileManager.local();
const LOADER_CACHE = loaderFiles.joinPath(loaderFiles.libraryDirectory(), "yasno-loader-cache.json");

function readCachedScript() {
  try {
    const saved = JSON.parse(loaderFiles.readString(LOADER_CACHE));
    if (saved && (saved.url === UPDATE_URL || saved.url === FALLBACK_URL) && typeof saved.code === "string") return saved;
  } catch (error) {
    // Перший запуск або пошкоджений кеш.
  }
  return null;
}

async function requestScript(url) {
  const req = new Request(url + "?t=" + Date.now());
  req.timeoutInterval = 5;
  const code = await req.loadString();
  return { code, status: req.response.statusCode };
}

async function downloadScript() {
  let result = await requestScript(UPDATE_URL);
  if (result.status === 404) result = await requestScript(FALLBACK_URL);
  if (result.status !== 200) throw new Error("HTTP " + result.status);
  return result.code;
}

async function runWidgetCode(code) {
  if (!/^\/\/ yasno-widget: scriptable\s*$/m.test(code.slice(0, 1024))) {
    throw new Error("Реліз GitHub не містить сумісного скрипта віджета");
  }
  // Обгортка підтримує await у файлі та передає йому контекст Scriptable.
  const run = eval("(async () => {\n" + code + "\n})");
  await run();
}

async function runLoader() {
  const cached = readCachedScript();
  const manualRun = config.runsInApp && !config.runsInWidget;
  const cacheAge = cached ? Date.now() - cached.checkedAt : Infinity;
  const checkForUpdate = manualRun || !(cacheAge >= 0 && cacheAge < CHECK_INTERVAL);
  let attemptedCode;

  if (checkForUpdate) {
    try {
      attemptedCode = await downloadScript();
      await runWidgetCode(attemptedCode);
      try {
        loaderFiles.writeString(LOADER_CACHE, JSON.stringify({ url: UPDATE_URL, code: attemptedCode, checkedAt: Date.now() }));
      } catch (error) {
        console.log("Ясно: не вдалося зберегти завантажене оновлення: " + error.message);
      }
      return;
    } catch (error) {
      console.log("Ясно: не вдалося завантажити або запустити оновлення: " + error.message);
    }
  }

  if (cached && cached.code !== attemptedCode) {
    try {
      await runWidgetCode(cached.code);
      return;
    } catch (error) {
      console.log("Ясно: не вдалося запустити збережену версію: " + error.message);
    }
  }

  const message = "Перевірте підключення до інтернету та наявність файлу віджета в останньому релізі GitHub.";
  if (config.runsInWidget) {
    const widget = new ListWidget();
    widget.addText("Ясно · код недоступний");
    widget.addText("Запустіть скрипт у Scriptable");
    widget.refreshAfterDate = new Date(Date.now() + CHECK_INTERVAL);
    Script.setWidget(widget);
  } else if (manualRun) {
    const alert = new Alert();
    alert.title = "Ясно · код недоступний";
    alert.message = message;
    alert.addAction("Гаразд");
    await alert.presentAlert();
  }
}

await runLoader();
