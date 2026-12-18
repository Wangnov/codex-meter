(function () {
  "use strict";

  const { CONFIG, DEFAULT_SETTINGS, ROUTES, isAnalyticsRoute } = window.CodexMeterConfig;
  const domain = window.CodexMeterDomain;
  const reportRepository = window.CodexMeterReportRepository;

  const $ = (selector) => document.querySelector(selector);
  const icon = (name, className = "cqc-icon", label = "") =>
    window.CQCIcons?.icon(name, className, label) || "";

  const { locale, t, translatePage, formatTime } = window.CodexMeterI18n;
  const snapshotTime = (snapshot) => formatTime(snapshot.capturedAt, snapshot.capturedAtLocal);

  const CHATGPT_THEME_PROPERTIES = [
    "--color-surface",
    "--color-surface-canvas",
    "--color-surface-elevated-secondary",
    "--color-surface-secondary",
    "--color-surface-tertiary",
    "--color-text",
    "--color-text-primary",
    "--color-text-secondary",
    "--color-text-tertiary",
    "--color-text-inverse",
    "--color-border-strong",
    "--color-border-subtle",
    "--color-token-border-default",
    "--segmented-control-background",
  ];

  const escapeHtml = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");

  const isValidChartMode = (mode) => mode === "source" || mode === "meter";

  const normalizeSettings = (settings = {}) => ({
    ...DEFAULT_SETTINGS,
    ...settings,
    defaultChartMode: isValidChartMode(settings.defaultChartMode)
      ? settings.defaultChartMode
      : DEFAULT_SETTINGS.defaultChartMode,
  });

  const setStatus = (message, kind = "info") => {
    const el = $("#status");
    el.innerHTML = `${icon(kind === "error" ? "alert" : kind === "loading" ? "loader" : "check")}<span>${escapeHtml(message)}</span>`;
    el.dataset.kind = kind;
  };

  const storageError = () => setStatus(t("errors.storageFailed"), "error");

  const loadSettings = async () => {
    const data = await chrome.storage.local.get(CONFIG.STORAGE_SETTINGS);
    return normalizeSettings(data[CONFIG.STORAGE_SETTINGS]);
  };

  const saveSettings = async (patch) => {
    const current = await loadSettings();
    const next = normalizeSettings({ ...current, ...patch });
    await chrome.storage.local.set({ [CONFIG.STORAGE_SETTINGS]: next });
    renderSettings(next);
    setStatus(t("status.saved"));
  };

  const loadState = async () => {
    setStatus(t("status.loading"), "loading");
    const [settings, data] = await Promise.all([loadSettings(), reportRepository.load()]);
    renderSettings(settings);
    renderSnapshots(data.latest, data.snapshots);
    setStatus(data.latest ? t("status.updated", { time: snapshotTime(data.latest) }) : t("status.noSnapshot"));
  };

  const renderSettings = (settings) => {
    $("#showPageButton").checked = Boolean(settings.showPageButton);
    $("#showChartControls").checked = Boolean(settings.showChartControls);
    document.querySelectorAll("[data-chart-mode]").forEach((button) => {
      const active = button.dataset.chartMode === settings.defaultChartMode;
      button.dataset.active = active ? "true" : "false";
      button.setAttribute("aria-selected", active ? "true" : "false");
      button.tabIndex = active ? 0 : -1;
    });
  };

  const renderSnapshots = (latest, snapshots) => {
    $("#latestSnapshot").textContent = latest ? snapshotTime(latest) : "—";
    $("#snapshotCount").textContent = t("snapshot.countValue", {
      count: snapshots.length.toLocaleString(locale),
    });
  };

  const decorateStaticContent = () => {
    translatePage();
    document.querySelectorAll("[data-icon]").forEach((slot) => {
      slot.innerHTML = icon(slot.dataset.icon);
    });
    $("#brandIcon").innerHTML = icon("gauge");
  };

  const activeTab = async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0] || null;
  };

  const syncChatGptTheme = async () => {
    const tab = await activeTab();
    if (!tab?.id) return;

    try {
      if (new URL(tab.url).origin !== ROUTES.analyticsOrigin) return;
    } catch {
      return;
    }

    const [{ result } = {}] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (propertyNames) => {
        const styles = getComputedStyle(document.documentElement);
        return {
          colorScheme: styles.colorScheme,
          variables: Object.fromEntries(
            propertyNames
              .map((name) => [name, styles.getPropertyValue(name).trim()])
              .filter(([, value]) => value),
          ),
        };
      },
      args: [CHATGPT_THEME_PROPERTIES],
    });

    for (const [name, value] of Object.entries(result?.variables || {})) {
      document.documentElement.style.setProperty(name, value);
    }
    if (result?.colorScheme) {
      document.documentElement.style.colorScheme = result.colorScheme;
    }
  };

  const isAnalyticsUrl = (url) => {
    try {
      return isAnalyticsRoute(new URL(url));
    } catch {
      return false;
    }
  };

  const runActiveAnalysis = async ({ openPanel = false } = {}) => {
    try {
      const tab = await activeTab();
      if (!tab?.id || !isAnalyticsUrl(tab.url)) return setStatus(t("openAnalyticsFirst"), "error");
      setStatus(t("status.reading"), "loading");
      let response = await sendRefreshMessage(tab.id, openPanel);
      if (!response?.ok && /Receiving end does not exist|Could not establish connection/i.test(response?.error || "")) {
        await injectIntoTab(tab.id);
        response = await sendRefreshMessage(tab.id, openPanel);
      }
      if (!response?.ok) return setStatus(t(response?.errorCode || "status.noResponse"), "error");
      await loadState().catch(storageError);
    } catch {
      setStatus(t("status.noResponse"), "error");
    }
  };

  const sendRefreshMessage = async (tabId, openPanel) => {
    try {
      return await chrome.tabs.sendMessage(tabId, {
        type: "CQC_RUN_ANALYSIS",
        openPanel,
      });
    } catch (error) {
      return { ok: false, error: error.message || String(error) };
    }
  };

  const injectIntoTab = async (tabId) => {
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ["content.css"],
    });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: chrome.runtime.getManifest().content_scripts[0].js,
    });
  };

  const openAnalytics = () => {
    chrome.tabs.create({ url: ROUTES.analyticsUrl });
  };

  const exportJson = async () => {
    const data = await reportRepository.load();
    downloadText(
      `codex-meter-snapshots-${domain.localDate()}.json`,
      JSON.stringify({
        [CONFIG.STORAGE_LATEST]: data.latest,
        [CONFIG.STORAGE_SNAPSHOTS]: data.snapshots,
      }, null, 2),
      "application/json",
    );
  };

  const clearHistory = async () => {
    if (!window.confirm(t("confirmClear"))) return;
    await reportRepository.clear();
    renderSnapshots(null, []);
    setStatus(t("status.cleared"));
  };

  const downloadText = (filename, text, type) => {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  $("#showPageButton").addEventListener("change", (event) => {
    saveSettings({ showPageButton: event.target.checked }).catch(storageError);
  });

  $("#showChartControls").addEventListener("change", (event) => {
    saveSettings({ showChartControls: event.target.checked }).catch(storageError);
  });

  document.querySelectorAll("[data-chart-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      saveSettings({ defaultChartMode: button.dataset.chartMode }).catch(storageError);
    });
  });

  $("#openQuotaHistory").addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("history.html") });
  });
  $("#captureQuotaArchive").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const tab = await activeTab();
      if (!tab?.id || !isAnalyticsUrl(tab.url)) return setStatus(t("openAnalyticsFirst"), "error");
      setStatus(t("archive.capturing"), "loading");
      const response = await chrome.tabs.sendMessage(tab.id, { type: "CQC_CAPTURE_QUOTA_ARCHIVE" });
      if (!response?.ok) return setStatus(t(response?.errorCode || "errors.captureFailed"), "error");
      setStatus(t("archive.saved"));
    } catch {
      setStatus(t("status.noResponse"), "error");
    } finally {
      button.disabled = false;
    }
  });
  $("#openAnalytics").addEventListener("click", openAnalytics);
  $("#openPanel").addEventListener("click", () => runActiveAnalysis({ openPanel: true }));
  $("#refresh").addEventListener("click", () => runActiveAnalysis({ openPanel: false }));
  $("#exportJson").addEventListener("click", () => exportJson().catch(storageError));
  $("#clearHistory").addEventListener("click", () => clearHistory().catch(storageError));

  decorateStaticContent();
  syncChatGptTheme().catch(() => {});
  loadState().catch(storageError);
})();
