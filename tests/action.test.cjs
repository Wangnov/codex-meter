const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const root = path.join(__dirname, "../codex-meter-extension");
for (const existing of [true, false]) {
  test("toolbar click coalesces requests with existing tab = " + existing, async () => {
    let click, created = 0, sent = 0, focused = 0;
    const tab = { id: 4, windowId: 3, url: "https://chatgpt.com/settings/usage?tab=analytics" };
    const ctx = vm.createContext({ URL, console, setTimeout, chrome: {
      action: { onClicked: { addListener(fn) { click = fn; } } },
      runtime: { onMessage: { addListener() {} } },
      tabs: {
        query: async () => existing ? [tab] : [],
        create: async ({ url }) => { assert.equal(url, tab.url); created++; return tab; },
        get: async () => tab, update: async id => assert.equal(id, 4),
        sendMessage: async (id, msg) => {
          assert.equal(id, 4);
          assert.equal(msg.type, "CQC_SHOW_REPORT");
          sent++;
          return { accepted: true };
        },
      },
      windows: { update: async () => { focused++; } },
    } });
    ctx.self = ctx;
    ctx.importScripts = (...scripts) => scripts.forEach(file =>
      vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), ctx));
    ctx.importScripts("background.js");
    click();
    click();
    await vm.runInContext("opening", ctx);
    assert.equal(sent, 1);
    assert.equal(created, existing ? 0 : 1);
    assert.equal(focused, existing ? 1 : 0);
  });
}
