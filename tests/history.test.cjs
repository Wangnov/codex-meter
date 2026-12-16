const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.resolve(__dirname, '../codex-meter-extension/history.js'), 'utf8');
const i18n = fs.readFileSync(path.resolve(__dirname, '../codex-meter-extension/shared/i18n.js'), 'utf8');
const saved = [{ key: 'a', accountScope: 'fixture', capturedAt: '2026-10-06T12:00:00Z', count: 0 }];
const fail = async () => { throw new Error('storage unavailable'); };

async function load({ locale = 'zh-CN', get = async () => ({}), saveReports = async () => {}, list = async () => saved } = {}) {
  const element = () => ({
    disabled: true, hidden: true, children: [], value: 'all',
    append(child) { this.children.push(child); },
    replaceChildren() { this.children = []; },
    addEventListener(name, fn) { this[name] = fn; },
  });
  const elements = Object.fromEntries(['account', 'export', 'status', 'warning', 'rows'].map(id => [id, element()]));
  const context = {
    window: { CodexMeterQuotaArchive: { saveReports, list } },
    chrome: { i18n: { getUILanguage: () => locale }, storage: { local: { get } } },
    document: {
      documentElement: {}, body: { hidden: true }, querySelectorAll: () => [],
      getElementById: id => elements[id], createElement: () => ({ ...element(), click() {} }),
    },
    URL: { createObjectURL(blob) { elements.blob = blob; return 'blob:fixture'; } },
    Blob, setTimeout() {},
  };
  vm.runInNewContext(i18n, context);
  await vm.runInNewContext(source, context);
  elements.document = context.document;
  return elements;
}

test('direct access formats the archive in the browser language without changing the export', async () => {
  const rows = [{ ...saved[0], basis: 12.5, count: 1, min: 12.5, max: 12.5, startDate: '2026-10-06', endDate: '2026-10-06' }];
  const ui = await load({ locale: 'ru-RU', list: async () => rows });
  assert.equal(ui.document.documentElement.lang, 'ru-RU');
  assert.equal(ui.document.body.hidden, false);
  assert.match(ui.document.title, /История/);
  const cells = ui.rows.children[0].children;
  assert.equal(cells[2].textContent, '12,5');
  assert.match(cells[6].textContent, /06\.10\.2026/);
  ui.export.click();
  assert.deepEqual(JSON.parse(await ui.blob.text()).snapshots, rows);
  const unavailable = await load({ locale: 'it-IT', list: fail });
  assert.equal(unavailable.document.documentElement.lang, 'en-US');
  assert.match(unavailable.status.textContent, /Export is disabled/);
});

test('a snapshot without samples is not labelled as a missing prior baseline', async () => {
  const baseline = { ...saved[0], key: 'b', capturedAt: '2026-10-05T12:00:00Z', basis: 12.5, count: 1, min: 12.5, max: 12.5, startDate: '2026-10-05', endDate: '2026-10-05' };
  const ui = await load({ list: async () => [saved[0], baseline] });
  const changes = ui.rows.children.map(row => row.children[4].textContent);
  assert.deepEqual(changes, ['无有效样本', '暂无历史数据']);
});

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
