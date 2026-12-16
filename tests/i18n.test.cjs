const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.resolve(__dirname, "../codex-meter-extension", file), "utf8");
const script = new vm.Script(read("shared/i18n.js"));
const locales = ["de-DE", "en-US", "es-ES", "fr-FR", "ja-JP", "ru-RU", "zh-CN", "zh-HK", "zh-TW"];

function load(language, navigatorLanguage = "zh-CN") {
  const window = {};
  script.runInNewContext({
    window,
    chrome: { i18n: { getUILanguage: () => language } },
    navigator: { language: navigatorLanguage, languages: [navigatorLanguage, "zh-CN"] },
    document: { documentElement: { lang: "zh-CN" } },
  });
  return window.CodexMeterI18n;
}

test("all extension surfaces use the browser UI language and fall back to English", () => {
  for (const locale of locales) assert.equal(load(locale).locale, locale);
  for (const [language, expected] of Object.entries({
    ru: "ru-RU", ru_KZ: "ru-RU", "fr-CA": "fr-FR", "es-419": "es-ES", "de-AT": "de-DE",
    "zh-Hans": "zh-CN", "zh-Hans-HK": "zh-CN", "zh-Hant": "zh-TW", "zh-Hant-HK": "zh-HK",
    "it-IT": "en-US", "bad locale": "en-US",
  })) assert.equal(load(language).locale, expected, language);
  assert.equal(load(undefined, "ja").locale, "ja-JP");
  assert.equal(load("it-IT").t("archive.capture"), "Save baseline");
  assert.equal(load("ru").t("chart.aria.day", { date: "01.01", total: 0 }), "01.01, всего 0");
});

test("a missing translation falls back to English even on a Chinese host page", () => {
  const { messages, t } = load("ru");
  delete messages["ru-RU"].archive.title;
  assert.equal(t("archive.title"), "Baseline archive");
});

function signature(copy, key = "") {
  if (typeof copy === "string") {
    assert.ok(copy.trim(), key);
    return { [key]: (copy.match(/\{\w+\}/g) || []).sort().join() };
  }
  // Heading aliases can have several spellings in one language.
  if (Array.isArray(copy) && ["usageDetails", "personalUsage"].includes(key)) {
    return signature(copy[0], key);
  }
  const result = {};
  for (const [part, value] of Object.entries(copy)) {
    Object.assign(result, signature(value, key ? key + "." + part : part));
  }
  return result;
}

test("each dictionary has the full English keys and placeholders before fallback", () => {
  const { messages } = load("en");
  assert.deepEqual(Object.keys(messages).sort(), locales);
  const expected = signature(messages["en-US"]);
  for (const locale of locales) assert.deepEqual(signature(messages[locale]), expected, locale);
});

test("popup, history, panel and error codes reference translated keys", () => {
  const { messages } = load("en");
  const keys = signature(messages["en-US"]);
  for (const file of ["popup.html", "history.html", "content.js", "popup.js", "history.js",
    "background.js", "application/quota-archive-service.js", "application/report-service.js"]) {
    for (const [, key] of read(file).matchAll(/(?:data-i18n(?:-title)?=|\b(?:t|translate|fail)\(|errorCode: )["']([\w.]+)["']/g)) {
      assert.ok(Object.hasOwn(keys, key), file + " " + key);
    }
  }
});

test("the manifest and standalone pages load translations before the UI scripts", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const scripts = manifest.content_scripts[0].js;
  assert.ok(scripts.includes("shared/i18n.js") && scripts.indexOf("shared/i18n.js") < scripts.indexOf("content.js"));
  for (const page of ["popup", "history"]) {
    const html = read(page + ".html");
    assert.match(html, /<body hidden>/);
    assert.doesNotMatch(html, /\p{Script=Han}/u);
    assert.ok(html.includes('src="shared/i18n.js"') && html.indexOf("shared/i18n.js") < html.indexOf(page + ".js"));
  }
});

test("popup labels and accessible button names are ready before the first visible render", () => {
  const window = {};
  const heading = { dataset: { i18n: "archive.title" } };
  const button = { dataset: { i18nTitle: "refresh" }, setAttribute(name, value) { this[name] = value; } };
  const document = {
    documentElement: {},
    querySelectorAll: selector => selector === "[data-i18n]" ? [heading] : [button],
    body: {
      set hidden(value) {
        assert.equal(document.documentElement.lang, "ru-RU");
        assert.equal(heading.textContent, "Архив оценок квоты");
        assert.equal(button.title, "Обновить");
        assert.equal(button["aria-label"], button.title);
        this.visible = !value;
      },
    },
  };
  script.runInNewContext({ window, document, chrome: { i18n: { getUILanguage: () => "ru" } } });
  window.CodexMeterI18n.translatePage();
  assert.ok(document.body.visible);
});

test("timestamps from an old snapshot are formatted again with the current locale", () => {
  const { formatDate, formatTime } = load("ru");
  const iso = "2026-10-06T12:00:00Z";
  assert.equal(formatTime(iso, "旧时间"), new Date(iso).toLocaleString("ru-RU"));
  assert.equal(formatDate("2026-10-06"), "06.10.2026");
  assert.equal(formatTime(undefined, "legacy time"), "legacy time");
  assert.equal(formatDate(undefined), "—");
});

test("numbers and estimated USD amounts use the browser locale", () => {
  const { locale } = load("de-AT");
  const window = {};
  vm.runInNewContext(read("domain/usage-domain.js"), { window });
  const { formatCredits, formatUsd, formatNumber } = window.CodexMeterDomain;
  assert.equal(formatCredits(1234.5, 2, locale), "1.234,50");
  assert.equal(formatUsd(12.5, 0.04, locale), (0.5).toLocaleString(locale, { style: "currency", currency: "USD" }));
  assert.equal(formatNumber(1_500_000, locale), (1_500_000).toLocaleString(locale, { notation: "compact" }));
});
