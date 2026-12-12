(async function () {
  'use strict';
  const archive = window.CodexMeterQuotaArchive;
  const status = document.getElementById('status');
  const account = document.getElementById('account');
  const exportButton = document.getElementById('export');
  let all = [];
  const number = value => Number.isFinite(value) ? value.toLocaleString('zh-CN', { maximumFractionDigits: 3 }) : '未知';
  const render = () => {
    const selected = account.value;
    const rows = all.filter(row => selected === 'all' || row.accountScope === selected);
    const previous = new Map();
    const changes = new Map();
    [...all].reverse().forEach(row => {
      const prior = previous.get(row.accountScope);
      changes.set(row.key, prior > 0 && row.basis > 0 ? (row.basis / prior - 1) * 100 : null);
      if (row.basis > 0) previous.set(row.accountScope, row.basis);
    });
    const body = document.getElementById('rows');
    body.replaceChildren();
    rows.forEach(row => {
      const tr = document.createElement('tr');
      const delta = changes.get(row.key);
      const values = [new Date(row.capturedAt).toLocaleString('zh-CN'), row.accountScope,
        number(row.basis), row.count ? `${number(row.min)} 至 ${number(row.max)}` : '未知',
        delta == null ? '暂无' : `${delta >= 0 ? '+' : ''}${number(delta)}%`, row.count,
        row.count ? `${row.startDate} 至 ${row.endDate}` : '无有效样本'];
      values.forEach((value, index) => {
        const cell = document.createElement(index === 0 ? 'th' : 'td');
        if (index === 0) cell.scope = 'row';
        cell.textContent = value;
        tr.append(cell);
      });
      body.append(tr);
    });
    status.textContent = `共 ${all.length} 份长期快照，当前显示 ${rows.length} 份。`;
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
    warning.textContent = '普通快照导入失败。下方列表和导出仅包含已归档的数据，请保留原快照并稍后重试。';
    warning.hidden = false;
  }
  try {
    all = await archive.list();
    for (const scope of new Set(all.map(row => row.accountScope))) {
      const option = document.createElement('option'); option.value = scope; option.textContent = scope;
      account.append(option);
    }
    render();
  } catch {
    status.textContent = '本地归档读取失败，已暂停导出。请保留原快照并稍后重试。';
    return;
  }
  if (all.length) {
    account.addEventListener('change', render);
    exportButton.addEventListener('click', exportArchive);
    account.disabled = false;
    exportButton.disabled = false;
  }
})();
