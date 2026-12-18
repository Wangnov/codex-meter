(async function () {
  'use strict';
  const { locale, t, translatePage, formatDate, formatTime } = window.CodexMeterI18n;
  document.title = 'Codex Meter · ' + t('history.title');
  translatePage();
  const archive = window.CodexMeterQuotaArchive;
  const status = document.getElementById('status');
  const account = document.getElementById('account');
  const exportButton = document.getElementById('export');
  let all = [];
  const number = value => Number.isFinite(value) ? value.toLocaleString(locale, { maximumFractionDigits: 3 }) : t('unknown');
  const accountName = scope => scope === 'unknown' ? t('unknown') : scope;
  const change = new Intl.NumberFormat(locale, { style: 'percent', signDisplay: 'always', maximumFractionDigits: 3 });
  const render = () => {
    const selected = account.value;
    const rows = all.filter(row => selected === 'all' || row.accountScope === selected);
    const previous = new Map();
    const changes = new Map();
    [...all].reverse().forEach(row => {
      const prior = previous.get(row.accountScope);
      changes.set(row.key, prior > 0 && row.basis > 0 ? row.basis / prior - 1 : null);
      if (row.basis > 0) previous.set(row.accountScope, row.basis);
    });
    const body = document.getElementById('rows');
    body.replaceChildren();
    rows.forEach(row => {
      const tr = document.createElement('tr');
      const delta = changes.get(row.key);
      const values = [formatTime(row.capturedAt), accountName(row.accountScope), number(row.basis),
        row.count ? t('sections.historyRange', { start: number(row.min), end: number(row.max) }) : t('unknown'),
        delta == null ? (row.basis > 0 ? t('history.noPrevious') : t('history.noSamples')) : change.format(delta), number(row.count),
        row.count ? t('sections.historyRange', { start: formatDate(row.startDate), end: formatDate(row.endDate) }) : t('history.noSamples')];
      values.forEach((value, index) => {
        const cell = document.createElement(index === 0 ? 'th' : 'td');
        if (index === 0) cell.scope = 'row';
        cell.textContent = value;
        tr.append(cell);
      });
      body.append(tr);
    });
    status.textContent = t('history.summary', { total: number(all.length), shown: number(rows.length) });
  };
  const exportArchive = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), snapshots: all }, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = `codex-meter-quota-history-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  try {
    const cached = await chrome.storage.local.get(['codexQuotaCompassLatest', 'codexQuotaCompassSnapshots']);
    await archive.saveReports([...(cached.codexQuotaCompassSnapshots || []).filter(report => report.percentageData), cached.codexQuotaCompassLatest?.percentageData ? cached.codexQuotaCompassLatest : null].filter(Boolean));
  } catch {
    const warning = document.getElementById('warning');
    warning.textContent = t('history.importFailed');
    warning.hidden = false;
  }
  try {
    all = await archive.list();
    for (const scope of new Set(all.map(row => row.accountScope))) {
      const option = document.createElement('option'); option.value = scope; option.textContent = accountName(scope);
      account.append(option);
    }
    render();
  } catch {
    status.textContent = t('history.readFailed');
    return;
  }
  if (all.length) {
    account.addEventListener('change', render);
    exportButton.addEventListener('click', exportArchive);
    account.disabled = false;
    exportButton.disabled = false;
  }
})();
