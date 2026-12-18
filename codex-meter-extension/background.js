self.window = self;
importScripts('domain/quota-snapshot.js', 'infrastructure/quota-archive.js');
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message?.type !== 'CQC_ARCHIVE_REPORT') return false;
  const report = message.report;
  if (!report?.accountScope || !Array.isArray(report.dailyList)) {
    reply({ ok: false, errorCode: 'errors.invalidReport' });
    return false;
  }
  CodexMeterQuotaArchive.saveReports([report])
    .then(() => reply({ ok: true }), () => reply({ ok: false, errorCode: 'errors.saveFailed' }));
  return true;
});

importScripts("shared/config.js");
const { ROUTES, isAnalyticsRoute } = CodexMeterConfig;
let opening;
async function showReport() {
  const tabs = await chrome.tabs.query({ url: ROUTES.analyticsOrigin + "/*" });
  let tab = tabs.find(t => isAnalyticsRoute({ href: t.pendingUrl || t.url }));
  if (tab) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    tab = await chrome.tabs.create({ url: ROUTES.analyticsUrl });
  }
  // Allow the document_idle listener to register, including on a newly created tab.
  for (let attempt = 0; attempt < 80; attempt++) {
    const current = await chrome.tabs.get(tab.id);
    if (!isAnalyticsRoute({ href: current.pendingUrl || current.url })) return;
    try {
      const result = await chrome.tabs.sendMessage(tab.id, { type: "CQC_SHOW_REPORT" });
      if (result?.accepted) return;
    } catch {
      if (current.status === "complete" && attempt === 4) {
        const script = chrome.runtime.getManifest().content_scripts[0];
        await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: script.css });
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: script.js });
      }
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}
chrome.action.onClicked.addListener(() => {
  opening ??= showReport().catch(console.error).finally(() => { opening = null; });
});
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === chrome.runtime.id && message?.type === "CQC_SETTINGS") {
    chrome.runtime.openOptionsPage();
  }
});
