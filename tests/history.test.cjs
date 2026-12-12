const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.resolve(__dirname, '../codex-meter-extension/history.js'), 'utf8');
const saved = [{ key: 'a', accountScope: 'fixture', capturedAt: '2026-10-06T12:00:00Z', count: 0 }];
const fail = async () => { throw new Error('storage unavailable'); };

async function load({ get = async () => ({}), saveReports = async () => {}, list = async () => saved } = {}) {
  const element = () => ({
    disabled: true, hidden: true, children: [], value: 'all',
    append(child) { this.children.push(child); },
    replaceChildren() { this.children = []; },
    addEventListener(name, fn) { this[name] = fn; },
  });
  const elements = Object.fromEntries(['account', 'export', 'status', 'warning', 'rows'].map(id => [id, element()]));
  const context = {
    window: { CodexMeterQuotaArchive: { saveReports, list } },
    chrome: { storage: { local: { get } } },
    document: { getElementById: id => elements[id], createElement: () => ({ ...element(), click() {} }) },
    URL: { createObjectURL(blob) { elements.blob = blob; return 'blob:fixture'; } },
    Blob, setTimeout() {},
  };
  await vm.runInNewContext(source, context);
  return elements;
}

for (const operation of ['get', 'saveReports']) {
  test(operation + ' failure preserves existing archive and warning across filtering and export', async () => {
    const ui = await load({ [operation]: fail });
    assert.equal(ui.warning.hidden, false);
    assert.match(ui.warning.textContent, /导入失败/);
    assert.equal(ui.rows.children.length, 1);
    assert.equal(ui.export.disabled, false);
    ui.account.value = 'unknown';
    ui.account.change();
    assert.equal(ui.rows.children.length, 0);
    assert.equal(ui.warning.hidden, false);
    ui.export.click();
    assert.deepEqual(JSON.parse(await ui.blob.text()).snapshots, saved);
  });
}
test('unreadable archive keeps its error and never offers an empty backup', async () => {
  const ui = await load({ list: fail });
  assert.match(ui.status.textContent, /读取失败/);
  assert.equal(ui.account.change, undefined);
  assert.equal(ui.export.disabled, true);
  assert.equal(ui.export.click, undefined);
});
test('empty archive is distinct from read failure and cannot be exported', async () => {
  const ui = await load({ list: async () => [] });
  assert.match(ui.status.textContent, /共 0 份/);
  assert.equal(ui.warning.hidden, true);
  assert.equal(ui.export.disabled, true);
  assert.equal(ui.export.click, undefined);
});
