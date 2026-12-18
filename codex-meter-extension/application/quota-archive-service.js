(function () {
  'use strict';
  let pending = null;
  const fail = i18nKey => { throw Object.assign(new Error(i18nKey), { i18nKey }); };
  const capture = ({ report, client, persist }) => {
    if (pending) return pending;
    pending = (async () => {
      if (!report?.capturedAt || !report.startDate || !report.endDate) fail('errors.noReport');
      if (!report.accountScope) fail('errors.accountMissing');
      const age = Date.now() - Date.parse(report.capturedAt);
      if (!Number.isFinite(age) || age < 0 || age > 5 * 60 * 1000) fail('errors.staleReport');
      const token = client.getBootstrapToken();
      if (!token) fail('errors.signIn');
      // Only the explicit archive command calls these endpoints. No refresh hook.
      const [usage, percentageData] = await Promise.all([
        client.apiGet('/backend-api/wham/usage', token),
        client.apiGet(`/backend-api/wham/usage/daily-token-usage-breakdown?start_date=${encodeURIComponent(report.startDate)}&end_date=${encodeURIComponent(report.endDate)}&group_by=day`, token),
      ]);
      if (!usage?.account_id || !usage?.user_id) fail('errors.unknownAccount');
      const scope = `${usage.account_id}:${usage.user_id}`;
      if (!report.accountScope || report.accountScope !== scope) fail('errors.accountChanged');
      if (percentageData?.units !== 'percent' || percentageData?.group_by !== 'day') fail('errors.invalidPercent');
      await persist({ ...report, sourceCapturedAt: report.capturedAt, capturedAt: new Date().toISOString(), percentageData });
    })().finally(() => { pending = null; });
    return pending;
  };
  window.CodexMeterQuotaArchiveService = { capture };
})();
