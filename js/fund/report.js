// ============================================================
// 基金诊断报告导出
// ------------------------------------------------------------
// 生成一份独立单页 HTML（内嵌样式与 SVG 曲线，不依赖外部资源），
// 可预览后 Ctrl+P 打印成 PDF，或直接下载 .html 存档。
// 数据全部取自 calcFund / calcPerformance / generateFundCommentary，不另算口径。
// ============================================================

// 净值折线（纯 SVG，不依赖 Chart.js，保证导出的文件离线可看）
function reportNavSvg(fund, width = 660, height = 190) {
  const navs = (fund.navHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  if (navs.length < 2) {
    return `<div style="height:${height}px;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:12px;border:1px dashed #e2e8f0;border-radius:8px;">净值数据不足，无法绘图</div>`;
  }
  const series = navs.map(p => ({ date: p.date, v: cumNavValue(fund, p) })).filter(p => isFinite(p.v) && p.v > 0);
  if (series.length < 2) return '';

  const vals = series.map(p => p.v);
  const min = Math.min(...vals), max = Math.max(...vals);
  const pad = (max - min) * 0.12 || Math.abs(max) * 0.02 || 1;
  const y0 = min - pad, y1 = max + pad;

  const pts = series.map((p, i) => {
    const x = i / (series.length - 1) * width;
    const y = height - (p.v - y0) / (y1 - y0) * height;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  // 峰值线（用于直观看出回撤深度）
  let peakIdx = 0;
  series.forEach((p, i) => { if (p.v > series[peakIdx].v) peakIdx = i; });
  const peakX = peakIdx / (series.length - 1) * width;

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" style="display:block;">
    <defs>
      <linearGradient id="navfill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#3b82f6" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <polyline points="${pts.join(' ')} ${width},${height} 0,${height}" fill="url(#navfill)" stroke="none"/>
    <polyline points="${pts.join(' ')}" fill="none" stroke="#3b82f6" stroke-width="1.8" stroke-linejoin="round"/>
    <line x1="${peakX.toFixed(1)}" y1="0" x2="${peakX.toFixed(1)}" y2="${height}" stroke="#ef4444" stroke-width="0.8" stroke-dasharray="3,3"/>
    <text x="${(peakX + 4).toFixed(1)}" y="12" font-size="9" fill="#ef4444">峰值 ${series[peakIdx].v.toFixed(4)}</text>
    <text x="2" y="${height - 3}" font-size="9" fill="#94a3b8">${series[0].date}</text>
    <text x="${width - 2}" y="${height - 3}" font-size="9" fill="#94a3b8" text-anchor="end">${series[series.length - 1].date}</text>
  </svg>`;
}

// 指标行：label + value + 说明
function rptRow(label, value, note, cls) {
  return `<tr>
    <td style="padding:7px 10px;border-bottom:1px solid #eef2f7;font-size:12px;color:#475569;">${label}</td>
    <td style="padding:7px 10px;border-bottom:1px solid #eef2f7;font-size:13px;font-weight:600;text-align:right;${cls ? `color:${cls};` : 'color:#0f172a;'}">${value}</td>
    <td style="padding:7px 10px;border-bottom:1px solid #eef2f7;font-size:11px;color:#94a3b8;">${note || ''}</td>
  </tr>`;
}

function buildFundReportHtml(fund) {
  const c = calcFund(fund, currentCustomerId);
  const perf = calcPerformance(fund);
  const latestNav = Number(fund.latestNav) || 0;
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const commentary = generateFundCommentary(fund);
  const fmtP = v => (v == null || !isFinite(v)) ? '--' : ((v >= 0 ? '+' : '') + (v * 100).toFixed(2) + '%');

  const perfGroups = perf ? [
    { name: '收益能力', rows: [
      ['区间总收益', fmtP(perf.totalReturn), `${perf.startDate} → ${perf.endDate}`, perf.totalReturn >= 0 ? '#ef4444' : '#10b981'],
      ['年化收益（复利）', fmtP(perf.annualizedReturn), `区间 ${perf.years} 年，按 365 天复利外推`, perf.annualizedReturn >= 0 ? '#ef4444' : '#10b981'],
      ['年化收益（单利）', fmtP(perf.annualizedReturnSimple), '区间收益 ÷ 年数，不做复利放大', null],
      ['正收益段占比', perf.positiveRate == null ? '--' : (perf.positiveRate * 100).toFixed(1) + '%', `${perf.navCount} 个净值点`, null],
      ['年化分红收益率', fmtP(perf.divYieldAnnual), '含已兑现分红', null],
    ]},
    { name: '投资性价比', rows: [
      ['夏普比率', perf.sharpe == null ? 'N/A' : fmt(perf.sharpe, 2), '(年化收益 − 无风险利率) ÷ 年化波动率', null],
      ['索提诺比率', perf.sortino == null ? 'N/A' : fmt(perf.sortino, 2), '只用下行波动作为分母', null],
      ['卡玛比率', perf.calmar == null ? 'N/A' : fmt(perf.calmar, 2), '年化收益 ÷ |最大回撤|', null],
      ['Omega 比率', perf.omegaRatio == null ? 'N/A' : fmt(perf.omegaRatio, 2), '上行收益总和 ÷ 下行损失总和，>1 为优', null],
      ['盈亏比', perf.profitLossRatio == null ? 'N/A' : fmt(perf.profitLossRatio, 2), '平均上涨段 ÷ 平均下跌段', null],
    ]},
    { name: '抗风险能力', rows: [
      ['最大回撤', fmtP(perf.maxDrawdown), `${perf.maxDDDate} 触底`, '#ef4444'],
      ['年化波动率', fmtP(perf.annualizedVol), '对数收益率按日历天数年化', null],
      ['回撤修复耗时', perf.ddRecoveryDays == null ? '尚未修复' : perf.ddRecoveryDays + ' 天', '回到前高所需天数', null],
      ['回撤≥5% 次数', perf.dd5Count == null ? '--' : perf.dd5Count + ' 次', '衡量回撤频度', null],
      ['95% VaR', fmtP(perf.var95), '95% 置信度下的单段最大损失', null],
    ]},
    { name: '超额能力', rows: [
      ['信息比率', perf.infoRatio == null ? '需设定基准' : fmt(perf.infoRatio, 2), '(基金年化 − 基准年化) ÷ 跟踪误差', null],
    ]},
  ] : [];

  const groupsHtml = perfGroups.map(g => `
    <div style="margin-bottom:16px;">
      <div style="font-size:12px;font-weight:600;color:#3b82f6;margin-bottom:6px;padding-left:2px;">${g.name}</div>
      <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #eef2f7;border-radius:8px;">
        <tbody>${g.rows.map(r => rptRow(r[0], r[1], r[2], r[3])).join('')}</tbody>
      </table>
    </div>`).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<title>基金诊断报告 · ${fund.name}</title>
<style>
  body { margin:0; padding:32px 28px; font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif; color:#0f172a; background:#f8fafc; }
  .page { max-width:760px; margin:0 auto; background:#fff; border-radius:12px; padding:28px 30px 34px; box-shadow:0 1px 3px rgba(15,23,42,0.08); }
  h1 { font-size:20px; margin:0 0 4px; font-weight:600; }
  .sub { font-size:12px; color:#94a3b8; }
  .grid { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; margin:18px 0 22px; }
  .cell { background:#f8fafc; border-radius:8px; padding:10px 12px; }
  .cell .k { font-size:11px; color:#94a3b8; }
  .cell .v { font-size:15px; font-weight:600; margin-top:2px; }
  .sec { font-size:13px; font-weight:600; margin:22px 0 10px; padding-bottom:6px; border-bottom:1px solid #eef2f7; }
  .note { font-size:11px; color:#94a3b8; line-height:1.8; margin-top:22px; padding-top:12px; border-top:1px solid #eef2f7; }
  .commentary { font-size:12px; line-height:1.9; color:#334155; }
  .commentary b { color:#0f172a; }
  .toolbar { max-width:760px; margin:0 auto 14px; display:flex; gap:8px; justify-content:flex-end; }
  .toolbar button { padding:6px 14px; font-size:12px; border-radius:6px; border:1px solid #cbd5e1; background:#fff; cursor:pointer; }
  .toolbar button.primary { background:#3b82f6; color:#fff; border-color:#3b82f6; }
  @media print {
    body { background:#fff; padding:0; }
    .page { box-shadow:none; border-radius:0; padding:0; max-width:none; }
    .toolbar { display:none; }
    .sec { page-break-after:avoid; }
    table { page-break-inside:avoid; }
  }
</style></head>
<body>
  <div class="toolbar">
    <button onclick="window.print()" class="primary">打印 / 存为 PDF</button>
    <button onclick="downloadSelf()">下载 HTML</button>
  </div>
  <div class="page">
    <h1>${fund.name}</h1>
    <div class="sub">
      ${[fund.company, fund.strategy, fund.status === 'holding' ? '持仓中' : fund.status === 'exited' ? '已退出' : '投前跟踪']
        .filter(Boolean).join(' · ')}
      &nbsp;|&nbsp; 报告生成于 ${stamp}
    </div>

    <div class="grid">
      <div class="cell"><div class="k">合计投入本金</div><div class="v">${fmtWan(c.totalCost)}</div></div>
      <div class="cell"><div class="k">最新净值</div><div class="v">${latestNav ? fmt(latestNav, 4) : '--'}<span style="font-size:11px;color:#94a3b8;font-weight:400;"> ${fund.navDate || ''}</span></div></div>
      <div class="cell"><div class="k">净盈亏</div><div class="v" style="color:${c.netGain >= 0 ? '#ef4444' : '#10b981'};">${c.netGain >= 0 ? '+' : ''}${fmtWan(c.netGain)}</div></div>
    </div>

    <div class="sec">净值走势（累计口径）</div>
    ${reportNavSvg(fund)}

    ${perf ? `<div class="sec">绩效指标</div>${groupsHtml}` : `<div class="sec">绩效指标</div>
      <div style="font-size:12px;color:#94a3b8;">净值记录不足，无法计算绩效指标。</div>`}

    ${commentary ? `<div class="sec">诊断结论</div><div class="commentary">${commentary}</div>` : ''}

    <div class="note">
      数据来源：本系统本地账本（localStorage），净值为手工录入或表格导入。<br>
      计算口径：年化复利按 365 天外推，波动率用对数收益率并做频率自适应年化，最大回撤基于累计净值。<br>
      信息比率需要设定基准；基准与基金净值频率不同时按日期就近配对。<br>
      本报告仅为个人投资复盘用途，不构成任何投资建议。
    </div>
  </div>
  <script>
    function downloadSelf() {
      var html = '<!DOCTYPE html>' + document.documentElement.outerHTML;
      var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = ${JSON.stringify(`基金诊断报告-${fund.name}-${stamp}.html`)};
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }
  <\/script>
</body></html>`;
}

function exportFundReport(fundId) {
  // 报告按「当前客户视角」出：状态/业绩报酬/批次都是账套级字段，
  // 直接用顶层对象会把别的客户或旧结构的数据写进报告
  const fund = getFundView((typeof funds !== 'undefined' ? funds : []).find(f => f.id === fundId));
  if (!fund) { uiAlert('未找到该基金'); return; }
  const html = buildFundReportHtml(fund);
  const w = window.open('', '_blank');
  if (!w) {
    uiAlert('浏览器拦截了新窗口。请允许本页弹出窗口后重试，或在基金详情页改用「下载报告」。');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

function downloadFundReport(fundId) {
  const rawFund = (typeof funds !== 'undefined' ? funds : []).find(f => f.id === fundId);
  const fund = getFundView(rawFund);
  if (!fund) { uiAlert('未找到该基金'); return; }
  const stamp = new Date().toISOString().slice(0, 10);
  const blob = new Blob([buildFundReportHtml(fund)], { type: 'text/html;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `基金诊断报告-${fund.name}-${stamp}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
