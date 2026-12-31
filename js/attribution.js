// ============================================================
// ATTRIBUTION ANALYSIS
// ============================================================
let attrSourceChart = null;
let attrRankChart = null;
let attrAllocationChart = null;
let attrPnlChart = null;
let currentPortfolioSubTab = 'build';

let attrRankDim = 'fund';
let attrWaterfallChart = null;

// 收益归因辅助：横向条形图（红涨绿跌）
function attrHBarChart(canvasId, items) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;
  const labels = items.map(d => (d.label.length > 14 ? d.label.slice(0, 14) + '…' : d.label));
  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data: items.map(d => d.value),
        backgroundColor: items.map(d => (d.value >= 0 ? cv('--red') : cv('--green'))),
        borderRadius: 4,
        barThickness: items.length > 8 ? 16 : 22,
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      indexAxis: 'y',
      layout: { padding: { right: 12 } },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...chartBase().tooltip,
          callbacks: { label: ctx => `${ctx.raw >= 0 ? '+' : ''}${fmtWan(ctx.raw)}` }
        }
      },
      scales: {
        x: { ticks: { color: cv('--text3'), callback: v => fmtWan(v), maxTicksLimit: 5 }, grid: { color: cv('--border') } },
        y: { ticks: { color: cv('--text3'), font: { size: 12 } }, grid: { display: false } }
      }
    }
  });
}

function attrAggBy(fundRows, key) {
  const map = new Map();
  fundRows.forEach(r => {
    const k = r[key] || '未分类';
    const cur = map.get(k) || { label: k, value: 0, count: 0 };
    cur.value += r.netGain;
    cur.count++;
    map.set(k, cur);
  });
  return [...map.values()].sort((a, b) => b.value - a.value);
}

// 超过 n 项时把尾部合并成「其他 N 项」
function attrCollapseTop(list, n = 10) {
  if (list.length <= n) return list;
  const top = list.slice(0, n);
  const rest = list.slice(n);
  top.push({
    label: `其他 ${rest.length} 项`,
    value: rest.reduce((s, x) => s + x.value, 0),
    count: rest.reduce((s, x) => s + x.count, 0),
  });
  return top;
}

function attrRankEntities(dim) {
  const fundEntities = getActiveFunds().map(f => ({
    name: f.name,
    company: f.company || '未分类',
    strategy: f.strategy || '未分类',
    gain: calcFund(f, currentCustomerId).netGain,
    type: '基金',
  }));
  const others = [
    ...getActiveStockViews().map(s => ({ name: s.name, gain: (calcStockView(s).netGain || 0) / 10000, type: '股票' })),
    ...getActiveFuturesViews().map(f => ({ name: f.name, gain: (calcFuturesView(f).netGain || 0) / 10000, type: '期货' })),
  ];
  if (dim === 'fund') {
    return [...fundEntities, ...others].sort((a, b) => b.gain - a.gain).slice(0, 10);
  }
  const key = dim === 'company' ? 'company' : 'strategy';
  const map = new Map();
  fundEntities.forEach(e => {
    const k = e[key];
    map.set(k, (map.get(k) || 0) + e.gain);
  });
  // 股票 / 期货各自成组，不并入策略
  others.forEach(e => { map.set(e.type, (map.get(e.type) || 0) + e.gain); });
  return [...map.entries()].map(([name, gain]) => ({ name, gain })).sort((a, b) => b.gain - a.gain).slice(0, 10);
}

function renderAttrRankChart() {
  if (attrRankChart) { attrRankChart.destroy(); attrRankChart = null; }
  const ents = attrRankEntities(attrRankDim);
  const titleEl = document.getElementById('attribution-rank-title');
  if (titleEl) {
    titleEl.textContent = attrRankDim === 'company' ? '按管理人净盈亏排名'
      : attrRankDim === 'strategy' ? '按策略净盈亏排名' : '按标的净盈亏排名（Top 10）';
  }
  const canvas = document.getElementById('attribution-rank-chart');
  if (!canvas) return;
  attrRankChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: ents.map(d => (d.name.length > 10 ? d.name.slice(0, 10) + '…' : d.name)),
      datasets: [{
        label: '净盈亏',
        data: ents.map(d => d.gain),
        backgroundColor: ents.map(d => (d.gain >= 0 ? cv('--red') : cv('--green'))),
        borderRadius: 4,
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      indexAxis: 'y',
      plugins: {
        legend: { display: false },
        tooltip: {
          ...chartBase().tooltip,
          callbacks: { label: ctx => `${ctx.raw >= 0 ? '+' : ''}${fmtWan(ctx.raw)}` }
        }
      },
      scales: {
        x: { ticks: { color: cv('--text3'), callback: v => fmtWan(v), maxTicksLimit: 5 }, grid: { color: cv('--border') } },
        y: { ticks: { color: cv('--text3'), font: { size: 11 } }, grid: { display: false } }
      }
    }
  });
}

// 资金加权收益率（Modified Dietz，复用总览页的 calcFundPeriodReturn）：取成立以来全区间
function attrPeriodDietz() {
  const funds = getActiveFunds();
  let minD = null, maxD = null;
  // 区间起点取「最早一笔申购日」，不用 navHistory 最早日：
  // 净值序列的起点可能远早于首次建仓，把区间拉长会把每笔现金流的权重（剩余天数/总天数）整体压小，
  // 分母被摊薄、Dietz 收益率虚高。期初无持仓时区间内全部资金本来都是流入。
  funds.forEach(f => {
    const v = getFundView(f);
    (v.batches || []).forEach(b => {
      if (b.date && (!minD || b.date < minD)) minD = b.date;
      if (b.exitDate && (!maxD || b.exitDate > maxD)) maxD = b.exitDate;
    });
    (v.navHistory || []).forEach(n => {
      if (!n.date) return;
      if (!maxD || n.date > maxD) maxD = n.date;
    });
  });
  if (!minD || !maxD || minD >= maxD) return null;
  if (typeof calcFundPeriodReturn !== 'function') return null;
  const r = calcFundPeriodReturn(minD, maxD);
  if (!r || (r.beginAssets <= 0 && r.endAssets <= 0)) return null;
  return { ...r, days: Math.max(1, (new Date(maxD) - new Date(minD)) / 86400000), start: minD, end: maxD };
}

// 持仓加权最大回撤（按当前持仓市值加权各基金 maxDrawdown 绝对值）
function attrWeightedMaxDD(fundRows) {
  let wsum = 0, acc = 0;
  fundRows.forEach(r => {
    if (r.status !== 'holding' || r.maxDD == null || r.marketValue <= 0) return;
    acc += Math.abs(r.maxDD) * r.marketValue;
    wsum += r.marketValue;
  });
  return wsum > 0 ? acc / wsum : null;
}

// 盈亏构成瀑布：浮动盈亏 + 已实现利得 + 分红收益 − 业绩报酬 = 净到手
function renderAttrWaterfall(fundRows) {
  if (attrWaterfallChart) { attrWaterfallChart.destroy(); attrWaterfallChart = null; }
  const canvas = document.getElementById('attribution-waterfall-chart');
  if (!canvas) return;
  const steps = [
    { label: '浮动盈亏', value: fundRows.reduce((s, r) => s + r.floating, 0) },
    { label: '已实现利得', value: fundRows.reduce((s, r) => s + (r.realized - r.div), 0) },
    { label: '分红收益', value: fundRows.reduce((s, r) => s + r.div, 0) },
    { label: '业绩报酬', value: -fundRows.reduce((s, r) => s + r.perfFee, 0) },
  ];
  const total = steps.reduce((s, x) => s + x.value, 0);
  const labels = [...steps.map(s => s.label), '净到手'];
  const ranges = [];
  const colors = [];
  const raws = [];
  let cur = 0;
  steps.forEach(s => {
    if (s.value >= 0) { ranges.push([cur, cur + s.value]); colors.push(cv('--red')); }
    else { ranges.push([cur + s.value, cur]); colors.push(cv('--text3')); }
    cur += s.value;
    raws.push(s.value);
  });
  ranges.push([Math.min(0, total), Math.max(0, total)]);
  colors.push(cv('--accent'));
  raws.push(total);

  attrWaterfallChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data: ranges,
        backgroundColor: colors,
        borderRadius: 4,
        barThickness: 46,
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...chartBase().tooltip,
          callbacks: {
            label: ctx => {
              const v = raws[ctx.dataIndex];
              return `${ctx.label}: ${v >= 0 ? '+' : ''}${fmtWan(v)}`;
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: cv('--text3'), font: { size: 12 } }, grid: { display: false } },
        y: { ticks: { color: cv('--text3'), callback: v => fmtWan(v), maxTicksLimit: 6 }, grid: { color: cv('--border') } }
      }
    }
  });
}

function renderAttribution() {
  // 销毁旧图表（避免重复渲染）
  [attrSourceChart, attrRankChart, attrAllocationChart, attrPnlChart, attrWaterfallChart].forEach(c => { if (c) c.destroy(); });
  attrSourceChart = attrRankChart = attrAllocationChart = attrPnlChart = attrWaterfallChart = null;

  // —— 基金明细（当前客户口径）——
  const fundRows = getActiveFunds().map(f => {
    const c = calcFund(f, currentCustomerId);
    const perf = calcPerformance(f);
    return {
      name: f.name,
      company: f.company || '未分类',
      strategy: f.strategy || '未分类',
      status: getCustomerStatus(f),
      cost: c.totalCost,
      floating: c.totalFloating,
      realized: c.totalRealized,
      div: c.totalDivGain,
      perfFee: c.totalPerfFee,
      netGain: c.netGain,
      marketValue: c.totalCost + c.totalFloating,
      maxDD: perf ? perf.maxDrawdown : null,
    };
  });
  const totalFundCost = fundRows.reduce((s, r) => s + r.cost, 0);
  const totalFundGain = fundRows.reduce((s, r) => s + r.netGain, 0);
  const totalFundCount = fundRows.length;
  let profitableCount = fundRows.filter(r => r.netGain > 0).length;
  let losingCount = fundRows.filter(r => r.netGain < 0).length;

  // —— 股票 / 期货（折万元）——
  let totalStockCost = 0, totalStockGain = 0, totalStockCount = 0;
  getActiveStockViews().forEach(s => {
    const c = calcStockView(s);
    totalStockCost += (c.avgCostTotal || 0) / 10000;
    totalStockGain += (c.netGain || 0) / 10000;
    totalStockCount++;
    if (c.netGain > 0) profitableCount++; else if (c.netGain < 0) losingCount++;
  });
  let totalFuturesCost = 0, totalFuturesGain = 0, totalFuturesCount = 0;
  getActiveFuturesViews().forEach(f => {
    const c = calcFuturesView(f);
    totalFuturesCost += Math.abs(c.margin || 0) / 10000;
    totalFuturesGain += (c.netGain || 0) / 10000;
    totalFuturesCount++;
    if (c.netGain > 0) profitableCount++; else if (c.netGain < 0) losingCount++;
  });

  const totalCost = totalFundCost + totalStockCost + totalFuturesCost;
  const totalGain = totalFundGain + totalStockGain + totalFuturesGain;
  const totalCount = totalFundCount + totalStockCount + totalFuturesCount;

  // 三类资产混算时分母口径不同（基金=申购本金、股票=持仓成本、期货=保证金绝对值）
  const blendedCost = totalStockCost > 0 || totalFuturesCost > 0;
  const blendedTip = '分母 = 基金申购本金 + 股票持仓成本 + 期货保证金绝对值。期货是杠杆口径，'
    + '三类混合后的百分比不对应任何单一资产的真实收益率；单类收益请看「收益来源分布」。';

  // 资金加权（Modified Dietz）与年化、加权回撤
  const dietz = attrPeriodDietz();
  const dietzRate = dietz && dietz.rate != null ? dietz.rate : null;
  const dietzYears = dietz ? dietz.days / 365 : 0;
  const dietzAnn = (dietzRate != null && dietzYears > 0 && dietzRate > -1)
    ? Math.pow(1 + dietzRate, 1 / dietzYears) - 1 : null;
  const wdd = attrWeightedMaxDD(fundRows);
  const pctSpan = v => v == null ? '--' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(2)}%`;
  const dietzTip = '资金加权收益率（Modified Dietz）= 区间收益 ÷ [期初资产 + Σ(现金流 × 剩余天数 / 总天数)]，'
    + '已含区间内分红与出入金；仅基金，不含股票/期货，未扣业绩报酬。';

  // 概览卡片
  document.getElementById('attribution-overview').innerHTML = `
    <div class="stat-card">
      <div class="stat-label">累计投入本金</div>
      <div class="stat-value">${fmtWan(totalCost)}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">净盈亏合计</div>
      <div class="stat-value ${pnlClass(totalGain)}">${totalGain >= 0 ? '+' : ''}${fmtWan(totalGain)}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label"${blendedCost ? ` title="${blendedTip}"` : ''}>累计收益率</div>
      <div class="stat-value ${pnlClass(totalGain)}">${totalCost > 0 ? fmtPct(totalGain / totalCost) : '--'}</div>
      ${blendedCost
        ? `<div class="stat-sub" title="${blendedTip}" style="cursor:help;">分母含股票成本 / 期货保证金，非纯基金口径</div>`
        : '<div class="stat-sub">净盈亏 ÷ 累计投入本金</div>'}
    </div>
    <div class="stat-card">
      <div class="stat-label" title="${dietzTip}" style="cursor:help;">资金加权收益率</div>
      <div class="stat-value ${pnlClass(dietzRate || 0)}">${pctSpan(dietzRate)}</div>
      <div class="stat-sub">${dietz ? `${dietz.start} ~ ${dietz.end}` : '暂无足够数据'}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label" title="${dietzTip}" style="cursor:help;">资金加权年化</div>
      <div class="stat-value ${pnlClass(dietzAnn || 0)}">${pctSpan(dietzAnn)}</div>
      <div class="stat-sub">复利折算 · 仅基金</div>
    </div>
    <div class="stat-card">
      <div class="stat-label" title="各基金自身最大回撤按当前持仓市值加权平均，并非组合整体的历史最大回撤">持仓加权最大回撤</div>
      <div class="stat-value">${wdd == null ? '--' : '-' + (wdd * 100).toFixed(1) + '%'}</div>
      <div class="stat-sub">各基金最大回撤按持仓市值加权</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">投资标的数</div>
      <div class="stat-value">${totalCount}</div>
      <div class="stat-sub">基金${totalFundCount} · 股票${totalStockCount} · 期货${totalFuturesCount}</div>
    </div>
  `;

  const fundOnly = !(totalStockCost > 0 || totalFuturesCost > 0);

  // === 图1：收益来源分布（只有基金时改为「按管理人盈亏贡献」）===
  const sourceTitleEl = document.getElementById('attribution-source-title');
  if (fundOnly) {
    if (sourceTitleEl) sourceTitleEl.textContent = '按管理人盈亏贡献';
    const items = attrCollapseTop(attrAggBy(fundRows, 'company'), 10);
    if (items.length) attrSourceChart = attrHBarChart('attribution-source-chart', items);
  } else {
    if (sourceTitleEl) sourceTitleEl.textContent = '收益来源分布';
    const sourceData = [
      { label: '基金', value: totalFundGain, color: cv('--accent') },
      { label: '股票', value: totalStockGain, color: cv('--yellow') },
      { label: '期货', value: totalFuturesGain, color: cv('--purple') },
    ].filter(d => Math.abs(d.value) >= 0.005);

    // 条形末端数值：正数贴右侧、负数贴左侧，颜色按 A 股口径红涨绿跌
    const barValueLabels = {
      id: 'barValueLabels',
      afterDatasetsDraw(chart) {
        const ctx = chart.ctx;
        const meta = chart.getDatasetMeta(0);
        ctx.save();
        ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        meta.data.forEach((bar, i) => {
          const d = sourceData[i];
          if (!d) return;
          const txt = `${d.value >= 0 ? '+' : ''}${fmtWan(d.value)}`;
          ctx.fillStyle = d.value >= 0 ? cv('--red') : cv('--green');
          ctx.textAlign = d.value >= 0 ? 'left' : 'right';
          ctx.fillText(txt, bar.x + (d.value >= 0 ? 7 : -7), bar.y);
        });
        ctx.restore();
      }
    };

    attrSourceChart = new Chart(document.getElementById('attribution-source-chart'), {
      type: 'bar',
      data: {
        labels: sourceData.map(d => d.label),
        datasets: [{
          data: sourceData.map(d => d.value),
          backgroundColor: sourceData.map(d => d.color),
          borderRadius: 4,
          barThickness: 26,
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        indexAxis: 'y',
        layout: { padding: { left: 82, right: 82 } },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...chartBase().tooltip,
            callbacks: { label: ctx => `${ctx.raw >= 0 ? '+' : ''}${fmtWan(ctx.raw)}` }
          }
        },
        scales: {
          x: { ticks: { color: cv('--text3'), callback: v => fmtWan(v) }, grid: { color: cv('--border') } },
          y: { ticks: { color: cv('--text3'), font: { size: 13, weight: '600' } }, grid: { display: false } }
        }
      },
      plugins: [barValueLabels]
    });
  }

  // === 图2：净盈亏排名（基金 / 管理人 / 策略 可切换）===
  renderAttrRankChart();
  const dimWrap = document.getElementById('attribution-rank-dim');
  if (dimWrap) {
    dimWrap.querySelectorAll('button').forEach(b => {
      b.classList.toggle('active', b.dataset.rankDim === attrRankDim);
      b.onclick = () => {
        if (attrRankDim === b.dataset.rankDim) return;
        attrRankDim = b.dataset.rankDim;
        dimWrap.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
        renderAttrRankChart();
      };
    });
  }

  // === 瀑布：盈亏构成 ===
  renderAttrWaterfall(fundRows);

  // === 图3：资产配置占比（只有基金时改为「按策略盈亏贡献」）===
  const allocTitleEl = document.getElementById('attribution-allocation-title');
  if (fundOnly) {
    if (allocTitleEl) allocTitleEl.textContent = '按策略盈亏贡献';
    const items = attrCollapseTop(attrAggBy(fundRows, 'strategy'), 10);
    if (items.length) attrAllocationChart = attrHBarChart('attribution-allocation-chart', items);
  } else {
    if (allocTitleEl) allocTitleEl.textContent = '资产配置占比';
    const allocData = [
      { label: '基金', value: totalFundCost, color: cv('--accent') },
      { label: '股票', value: totalStockCost, color: cv('--yellow') },
      { label: '期货', value: totalFuturesCost, color: cv('--purple') },
    ].filter(d => d.value > 0);

    attrAllocationChart = new Chart(document.getElementById('attribution-allocation-chart'), {
      /* 用环形而非实心饼：单一类别时实心饼像占位图；环形至少留出中心 */
      type: 'doughnut',
      data: {
        labels: allocData.map(d => d.label),
        datasets: [{
          data: allocData.map(d => d.value),
          backgroundColor: allocData.map(d => d.color),
          borderColor: cv('--bg2'), borderWidth: allocData.length > 1 ? 2 : 0,
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        cutout: '62%',
        radius: '78%',
        plugins: {
          legend: { position: 'bottom', labels: { color: cv('--text3'), font: { size: 12 } } },
          tooltip: {
            ...chartBase().tooltip,
            callbacks: {
              label: ctx => {
                const pct = totalCost > 0 ? (ctx.raw / totalCost * 100).toFixed(1) : 0;
                return ` ${ctx.label}: ${fmtWan(ctx.raw)} (${pct}%)`;
              }
            }
          }
        }
      }
    });
  }

  // === 图4：盈亏分布（环形图）===
  attrPnlChart = new Chart(document.getElementById('attribution-pnl-chart'), {
    type: 'doughnut',
    data: {
      labels: ['盈利', '亏损', '持平'],
      datasets: [{
        data: [profitableCount, losingCount, Math.max(0, totalCount - profitableCount - losingCount)],
        backgroundColor: [cv('--red'), cv('--green'), cv('--text3')],
        borderColor: cv('--bg2'),
        borderWidth: [profitableCount, losingCount, Math.max(0, totalCount - profitableCount - losingCount)].filter(v => v > 0).length > 1 ? 2 : 0,
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      radius: '76%',
      cutout: '65%',
      plugins: {
        legend: { position: 'bottom', labels: { color: cv('--text3'), font: { size: 12 } } },
        tooltip: { ...chartBase().tooltip, callbacks: { label: ctx => ` ${ctx.label}: ${ctx.raw}个` } }
      }
    }
  });
}

// ============================================================
// ATTRIBUTION TAB SWITCHING
// ============================================================
let currentAttrTab = 'pnl';
let selectedCorrFunds = new Set();
let corrSkipAutoSelect = false;
let corrWindow = 'all'; // 'all' | '12m' | '6m' | '3m'
let corrRollChart = null;
let selectedNavFitFunds = new Set();
let navFitChart = null;
let navFitNavMode = 'unit'; // 'unit' = 单位净值, 'cum' = 累计净值
let navFitStartDate = null; // 净值拟合开始日期
let navFitEndDate = null;   // 净值拟合结束日期
let periodMode = 'all'; // 'all' | 'year' | 'custom'
let periodChart = null;

function switchNavFitMode(mode) {
  navFitNavMode = mode;
  document.getElementById('navfit-mode-unit').classList.toggle('active', mode === 'unit');
  document.getElementById('navfit-mode-cum').classList.toggle('active', mode === 'cum');
  renderNavFit();
}

document.addEventListener('click', function(e) {
  if (e.target.classList.contains('attr-tab')) {
    currentAttrTab = e.target.dataset.attrTab;
    document.querySelectorAll('.attr-tab').forEach(t => t.classList.remove('active'));
    e.target.classList.add('active');
    document.querySelectorAll('[id^="attr-tab-"]').forEach(el => el.style.display = 'none');
    document.getElementById('attr-tab-' + currentAttrTab).style.display = '';
    if (currentAttrTab === 'pnl') renderAttribution();
    if (currentAttrTab === 'correlation') renderCorrelation();
    if (currentAttrTab === 'navfit') renderNavFit();
    if (currentAttrTab === 'portfolio') switchPortfolioSubTab(currentPortfolioSubTab);
    if (currentAttrTab === 'period') { renderPeriodAnalysis(); renderMonthlyHeatmap(); }
    if (currentAttrTab === 'compare') renderFundCompare();
  }
});

// ============================================================
// CORRELATION ANALYSIS
// ============================================================
// 周期柱状图专用：避开红/绿，防止与「涨跌」语义混淆
function periodSeriesColors() {
  return [cv('--accent'), cv('--purple'), cv('--cyan'), cv('--yellow'), cv('--text2'), cv('--accent2')];
}

// 主题切换后必须重建：css 变量取的是「当前」主题的值
let CORR_COLORS = buildCorrColors();
function buildCorrColors() {
  return [
    cv('--accent'), cv('--red'), cv('--green'), cv('--yellow'), cv('--purple'),
    cv('--cyan'), cv('--accent2'), cv('--text2'), cv('--yellow'), cv('--purple')
  ];
}
window.__onThemeChange = () => { CORR_COLORS = buildCorrColors(); };

function getCorrelationFunds() {
  return getActiveFunds().filter(f => {
    const navs = f.navHistory || [];
    return navs.length >= 10;
  });
}

function calcCorrelationMatrix(selectedIds, windowMonths = null) {
  if (selectedIds.size < 2) return null;
  const selFunds = getActiveFunds().filter(f => selectedIds.has(String(f.id)));
  const cutoff = windowMonths ? corrCutoffDate(selFunds, windowMonths) : null;

  // Pearson correlation - 每对基金严格按共同日期对齐
  const ids = selFunds.map(f => f.id);
  const n = ids.length;
  const corr = {};
  const nullReason = {}; // 记录 null 原因
  for (let i = 0; i < n; i++) {
    corr[ids[i]] = {};
    nullReason[ids[i]] = {};
    for (let j = 0; j < n; j++) {
      if (i === j) { corr[ids[i]][ids[j]] = 1; continue; }

      const fundI = funds.find(f => f.id === ids[i]);
      const fundJ = funds.find(f => f.id === ids[j]);
      const histI = (fundI?.navHistory || []).filter(n => !cutoff || n.date >= cutoff);
      const histJ = (fundJ?.navHistory || []).filter(n => !cutoff || n.date >= cutoff);
      const datesI = histI.map(n => n.date).sort();
      const datesJ = histJ.map(n => n.date).sort();
      const navMapI = {};
      const navMapJ = {};
      histI.forEach(n => {
        navMapI[n.date] = Number(n.cumNav != null ? n.cumNav : n.nav);
      });
      histJ.forEach(n => {
        navMapJ[n.date] = Number(n.cumNav != null ? n.cumNav : n.nav);
      });

      const commonDates = datesI.filter(d => navMapJ[d] !== undefined);
      if (commonDates.length < 6) {
        corr[ids[i]][ids[j]] = null;
        nullReason[ids[i]][ids[j]] = `共同日期仅 ${commonDates.length} 天（需 ≥6）`;
        continue;
      }

      const ri = [], rj = [];
      for (let k = 1; k < commonDates.length; k++) {
        const prevDate = commonDates[k - 1];
        const currDate = commonDates[k];
        const prevI = navMapI[prevDate], currI = navMapI[currDate];
        const prevJ = navMapJ[prevDate], currJ = navMapJ[currDate];
        if (prevI > 0 && prevJ > 0) {
          ri.push((currI - prevI) / prevI);
          rj.push((currJ - prevJ) / prevJ);
        }
      }

      const len = ri.length;
      if (len < 5) {
        corr[ids[i]][ids[j]] = null;
        nullReason[ids[i]][ids[j]] = `收益率样本仅 ${len} 个（需 ≥5）`;
        continue;
      }

      const meanI = ri.reduce((a, b) => a + b, 0) / len;
      const meanJ = rj.reduce((a, b) => a + b, 0) / len;
      const cov = ri.reduce((s, v, k) => s + (v - meanI) * (rj[k] - meanJ), 0);
      const stdI = Math.sqrt(ri.reduce((s, v) => s + (v - meanI) ** 2, 0));
      const stdJ = Math.sqrt(rj.reduce((s, v) => s + (v - meanJ) ** 2, 0));
      corr[ids[i]][ids[j]] = stdI > 0 && stdJ > 0 ? cov / (stdI * stdJ) : null;
      if (corr[ids[i]][ids[j]] === null) {
        nullReason[ids[i]][ids[j]] = '收益率标准差为0（无波动）';
      }
    }
  }
  return { corr, ids, funds: selFunds, nullReason };
}

// 诊断：获取两只基金的相关性计算详情（用于调试）
function getCorrelationDiag(fundA, fundB) {
  const datesA = (fundA.navHistory || []).map(n => n.date).sort();
  const datesB = (fundB.navHistory || []).map(n => n.date).sort();
  const navMapA = {};
  const navMapB = {};
  (fundA.navHistory || []).forEach(n => { navMapA[n.date] = Number(n.cumNav != null ? n.cumNav : n.nav); });
  (fundB.navHistory || []).forEach(n => { navMapB[n.date] = Number(n.cumNav != null ? n.cumNav : n.nav); });

  const commonDates = datesA.filter(d => navMapB[d] !== undefined);

  const ri = [], rj = [];
  for (let k = 1; k < commonDates.length; k++) {
    const prevDate = commonDates[k - 1];
    const currDate = commonDates[k];
    const prevA = navMapA[prevDate];
    const currA = navMapA[currDate];
    const prevB = navMapB[prevDate];
    const currB = navMapB[currDate];
    if (prevA > 0 && prevB > 0) {
      ri.push((currA - prevA) / prevA);
      rj.push((currB - prevB) / prevB);
    }
  }

  return {
    commonDatesCount: commonDates.length,
    returnPoints: ri.length,
    dateRange: commonDates.length >= 2 ? `${commonDates[0]} ~ ${commonDates[commonDates.length - 1]}` : '-',
    fundADates: datesA.length,
    fundBDates: datesB.length,
    meanReturnA: ri.length > 0 ? ri.reduce((a, b) => a + b, 0) / ri.length : null,
    meanReturnB: rj.length > 0 ? rj.reduce((a, b) => a + b, 0) / rj.length : null,
    sample: ri.length >= 5 ? ri.slice(0, 3).map((v, i) => ({
      date: commonDates[i + 1],
      retA: (v * 100).toFixed(2) + '%',
      retB: (rj[i] * 100).toFixed(2) + '%'
    })) : []
  };
}

function corrColor(val) {
  // 用「语义色 + 透明度」叠加，而不是插值到固定浅色：
  // 深色主题叠出暗红/暗绿，浅色主题叠出淡红/淡绿，两套都成立。
  if (val === null || Math.abs(val) < 0.3) return 'transparent';
  const abs = Math.abs(val);
  const s = Math.min((abs - 0.3) / 0.7, 1);
  const a = Math.round(0x24 + (0x96 - 0x24) * s);   // 0.14 → 0.59
  const hex = cv(val >= 0 ? '--red' : '--green');
  return hex + a.toString(16).padStart(2, '0');
}

function corrTextColor(val) {
  // 底色始终是半透明叠加，所以文字跟随正文色即可保证可读
  if (val === null) return cv('--text3');
  return Math.abs(val) >= 0.6 ? cv('--text') : cv('--text2');
}

function renderCorrelation() {
  const allCorrFunds = getCorrelationFunds();
  if (allCorrFunds.length === 0) {
    document.getElementById('corr-heatmap').innerHTML =
      '<div class="attr-hint" style="text-align:center;padding:40px;">至少需要 2 只以上有 10 条以上净值数据的基金才能计算相关性</div>';
    document.getElementById('corr-summary').innerHTML = '';
    document.getElementById('corr-pairs-list').innerHTML = '';
    document.getElementById('corr-indep-list').innerHTML = '';
    document.getElementById('corr-selected-count').textContent = '';
    const diagPanel = document.querySelector('.corr-diag-panel');
    if (diagPanel) diagPanel.remove();
    renderCorrRollChart([]);
    return;
  }

  // 切客户后剔除不在当前范围的已选基金
  const inScopeIds = new Set(allCorrFunds.map(f => String(f.id)));
  [...selectedCorrFunds].forEach(id => { if (!inScopeIds.has(String(id))) selectedCorrFunds.delete(String(id)); });

  // Render fund chips (selector)
  const selDiv = document.getElementById('corr-fund-selector');
  // 默认：按持仓规模取前 12 只（24 只以上矩阵数字挤成一团，可读性差）
  const CORR_DEFAULT_MAX = 12;
  if (selectedCorrFunds.size === 0 && !corrSkipAutoSelect) {
    const bySize = allCorrFunds.slice().sort((a, b) => {
      const ca = calcFund(a, currentCustomerId);
      const cb = calcFund(b, currentCustomerId);
      return (cb.totalCost + cb.totalFloating) - (ca.totalCost + ca.totalFloating);
    });
    bySize.slice(0, CORR_DEFAULT_MAX).forEach(f => selectedCorrFunds.add(String(f.id)));
  }
  corrSkipAutoSelect = false;
  selDiv.innerHTML = allCorrFunds.map((f, i) => {
    const sel = selectedCorrFunds.has(String(f.id)) ? 'selected' : '';
    const color = CORR_COLORS[i % CORR_COLORS.length];
    return `<span class="corr-chip ${sel}" data-corr-id="${f.id}" data-corr-idx="${i}" style="${sel ? `background:${color};border-color:${color};` : ''}">
      <span class="chip-dot" style="background:${color}"></span>${f.name.length > 8 ? f.name.slice(0, 8) + '…' : f.name}
    </span>`;
  }).join('');
  document.getElementById('corr-selected-count').textContent = `已选 ${selectedCorrFunds.size} / ${allCorrFunds.length} 只`;

  // Chip click
  selDiv.querySelectorAll('.corr-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const id = String(chip.dataset.corrId);
      if (selectedCorrFunds.has(id)) {
        selectedCorrFunds.delete(id);
        chip.classList.remove('selected');
        chip.style.background = '';
        chip.style.borderColor = '';
      } else {
        selectedCorrFunds.add(id);
        const idx = parseInt(chip.dataset.corrIdx);
        chip.classList.add('selected');
        chip.style.background = CORR_COLORS[idx % CORR_COLORS.length];
        chip.style.borderColor = CORR_COLORS[idx % CORR_COLORS.length];
      }
      renderCorrelation();
    });
  });

  const btnAll = document.getElementById('corr-select-all');
  const btnClear = document.getElementById('corr-select-clear');
  if (btnAll) {
    btnAll.onclick = () => {
      getCorrelationFunds().forEach(f => selectedCorrFunds.add(String(f.id)));
      renderCorrelation();
    };
  }
  if (btnClear) {
    btnClear.onclick = () => {
      selectedCorrFunds.clear();
      corrSkipAutoSelect = true;
      renderCorrelation();
    };
  }

  // 窗口切换
  document.querySelectorAll('#corr-window-seg button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.corrWin === corrWindow);
    btn.onclick = () => {
      if (corrWindow === btn.dataset.corrWin) return;
      corrWindow = btn.dataset.corrWin;
      renderCorrelation();
    };
  });

  const emptyState = msg => {
    document.getElementById('corr-heatmap').innerHTML = `<div class="attr-hint" style="text-align:center;padding:40px;">${msg}</div>`;
    document.getElementById('corr-summary').innerHTML = '';
    document.getElementById('corr-pairs-list').innerHTML = '';
    document.getElementById('corr-indep-list').innerHTML = '';
    const diagPanel = document.querySelector('.corr-diag-panel');
    if (diagPanel) diagPanel.remove();
    renderCorrRollChart([]);
  };

  if (selectedCorrFunds.size < 2) {
    emptyState('请选择至少 2 只基金以计算相关性');
    return;
  }

  const result = calcCorrelationMatrix(selectedCorrFunds, corrWindowMonths(corrWindow));
  if (!result) {
    emptyState('净值数据不足以计算相关性（需至少 5 个共同交易日）');
    return;
  }
  const { corr, ids, funds: selFunds, nullReason } = result;

  // Summary stats
  const vals = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (corr[ids[i]][ids[j]] !== null) vals.push(corr[ids[i]][ids[j]]);
    }
  }
  const avgCorr = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  const maxCorr = vals.length > 0 ? Math.max(...vals.map(Math.abs)) : 0;
  const highCorrPairs = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const v = corr[ids[i]][ids[j]];
      if (v !== null && Math.abs(v) > 0.6) {
        const fi = selFunds.find(f => f.id === ids[i]);
        const fj = selFunds.find(f => f.id === ids[j]);
        highCorrPairs.push({ fi, fj, v });
      }
    }
  }
  highCorrPairs.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));

  const winLabel = { all: '成立以来', '12m': '近1年', '6m': '近6月', '3m': '近3月' }[corrWindow] || '成立以来';
  document.getElementById('corr-summary').innerHTML = `
    <div class="stat-card">
      <div class="stat-label">平均相关性</div>
      <div class="stat-value" style="color:var(--accent);">${avgCorr >= 0 ? '+' : ''}${avgCorr.toFixed(3)}</div>
      <div class="stat-sub">窗口：${winLabel}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">最大相关度</div>
      <div class="stat-value" style="color:${maxCorr > 0.7 ? 'var(--red)' : 'var(--green)'};">${maxCorr.toFixed(3)}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">相关组合数</div>
      <div class="stat-value">${vals.length}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">高相关对（|r|>0.6）</div>
      <div class="stat-value" style="color:${highCorrPairs.length > 0 ? 'var(--yellow)' : 'var(--green)'};">${highCorrPairs.length}</div>
    </div>
  `;

  // Heatmap HTML
  const nameMap = {};
  selFunds.forEach(f => { nameMap[f.id] = f.name; });
  const shortName = n => (n.length > 5 ? n.slice(0, 5) + '…' : n);
  const displayNames = ids.map(id => shortName(nameMap[id]));
  const headerTh = displayNames.map((n, i) => {
    const fund = selFunds.find(f => f.id === ids[i]);
    const color = CORR_COLORS[selFunds.indexOf(fund) % CORR_COLORS.length];
    return `<th title="${nameMap[ids[i]]}" style="color:${color};">${n}</th>`;
  }).join('');
  const rows = ids.map((rowId, i) => {
    const cells = ids.map((colId, j) => {
      const v = corr[rowId][colId];
      if (v === null) {
        const reason = nullReason?.[rowId]?.[colId] || '数据不足';
        return `<td><div class="corr-cell" style="background:var(--bg3);color:var(--text3);cursor:help;" title="${nameMap[rowId]} vs ${nameMap[colId]}：${reason}">—</div></td>`;
      }
      const bg = corrColor(v);
      const tc = corrTextColor(v);
      return `<td><div class="corr-cell" style="background:${bg};color:${tc};" title="${nameMap[rowId]} vs ${nameMap[colId]}: ${v.toFixed(3)}">${v.toFixed(2)}</div></td>`;
    }).join('');
    return `<tr><th title="${nameMap[rowId]}" style="color:${CORR_COLORS[selFunds.findIndex(f => f.id === rowId) % CORR_COLORS.length]};">${displayNames[i]}</th>${cells}</tr>`;
  }).join('');

  document.getElementById('corr-heatmap').innerHTML =
    `<table class="corr-heatmap-table"><thead><tr><th></th>${headerTh}</tr></thead><tbody>${rows}</tbody></table>`;

  // 滚动相关性图
  renderCorrRollChart(selFunds);

  // 最独立基金（与其他已选基金的平均 |r| 升序）
  const indep = ids.map(id => {
    const others = ids.filter(x => x !== id).map(x => corr[id][x]).filter(v => v != null).map(Math.abs);
    return { id, name: nameMap[id], avg: others.length ? others.reduce((a, b) => a + b, 0) / others.length : null };
  }).filter(x => x.avg != null).sort((a, b) => a.avg - b.avg);
  document.getElementById('corr-indep-list').innerHTML = indep.length
    ? indep.map((x, i) => `
      <div class="corr-rank-item">
        <span style="width:20px;color:var(--text3);font-size:12px;">${i + 1}</span>
        <span class="corr-rank-name" style="color:var(--accent);cursor:pointer;" onclick="openDetail('${x.id}')">${x.name}</span>
        <span class="corr-rank-val" style="color:${x.avg < 0.3 ? 'var(--green)' : x.avg > 0.6 ? 'var(--red)' : 'var(--text2)'};">${x.avg.toFixed(3)}</span>
      </div>`).join('')
    : '<div class="attr-hint">数据不足</div>';

  // 诊断信息：显示选中基金的相关性计算详情（默认折叠）
  const diagPairs = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const fi = selFunds.find(f => f.id === ids[i]);
      const fj = selFunds.find(f => f.id === ids[j]);
      const v = corr[ids[i]][ids[j]];
      if (fi && fj) {
        const diag = getCorrelationDiag(fi, fj);
        diagPairs.push({ fi, fj, v, diag });
      }
    }
  }
  diagPairs.sort((a, b) => Math.abs(b.v || 0) - Math.abs(a.v || 0));

  let diagHtml = '';
  diagHtml += '<div class="card" style="margin-top:16px;padding:0;overflow:hidden;">';
  diagHtml += '<div id="corr-diag-toggle" style="padding:12px 16px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;background:var(--bg2);border-bottom:1px solid transparent;transition:border-color 0.2s;" onclick="toggleCorrDiag()">';
  diagHtml += '<div><span style="font-size:13px;font-weight:600;color:var(--text);">相关性诊断</span><span class="attr-hint" style="margin-left:8px;">判断相关性低是「样本不足」还是「走势确实不同」</span></div>';
  diagHtml += '<span id="corr-diag-arrow" style="font-size:14px;color:var(--text3);transition:transform 0.2s;">▶</span>';
  diagHtml += '</div>';
  diagHtml += '<div id="corr-diag-content" style="display:none;padding:12px;">';
  diagHtml += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px;">';
  diagPairs.forEach(p => {
    const vStr = p.v === null ? '—' : (p.v >= 0 ? '+' : '') + p.v.toFixed(3);
    const color = p.v === null ? 'var(--text3)' : (p.v >= 0 ? 'var(--red)' : 'var(--green)');
    diagHtml += `
      <div style="background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:10px;font-size:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span style="font-weight:600;color:var(--accent);">${p.fi.name} vs ${p.fj.name}</span>
          <span style="font-weight:700;color:${color};">${vStr}</span>
        </div>
        <div style="color:var(--text3);line-height:1.6;">
          <div>共同日期：<b style="color:var(--text2);">${p.diag.commonDatesCount}</b> 天（${p.fi.name} ${p.diag.fundADates} 天 / ${p.fj.name} ${p.diag.fundBDates} 天）</div>
          <div>收益率样本：<b style="color:var(--text2);">${p.diag.returnPoints}</b> 个点</div>
          <div>日期范围：${p.diag.dateRange}</div>
          ${p.diag.returnPoints >= 5 ? `
          <div>平均日收益：${p.fi.name} ${(p.diag.meanReturnA * 100).toFixed(3)}% / ${p.fj.name} ${(p.diag.meanReturnB * 100).toFixed(3)}%</div>
          ` : '<div style="color:var(--red);">样本量不足，无法可靠计算相关</div>'}
        </div>
      </div>
    `;
  });
  diagHtml += '</div></div></div>';

  const heatmapContainer = document.getElementById('corr-heatmap-container');
  let existingDiag = heatmapContainer.querySelector('.corr-diag-panel');
  if (existingDiag) existingDiag.remove();
  const diagDiv = document.createElement('div');
  diagDiv.className = 'corr-diag-panel';
  diagDiv.innerHTML = diagHtml;
  heatmapContainer.appendChild(diagDiv);

  // High corr pairs（附同期最大回撤）
  const pairsEl = document.getElementById('corr-pairs-list');
  const stLabel = s => s === 'tracking' ? '跟踪' : s === 'holding' ? '持仓' : s === 'exited' ? '已退出' : '—';
  if (highCorrPairs.length === 0) {
    pairsEl.innerHTML = '<div style="text-align:center;padding:20px;color:var(--green);font-size:12px;">暂无 |r|>0.6 的高相关组合，走势相对独立</div>';
  } else {
    pairsEl.innerHTML = highCorrPairs.slice(0, 8).map(p => {
      const badge = Math.abs(p.v) > 0.8 ? { text: '极强', bg: 'var(--red)' } : { text: '强', bg: 'var(--yellow)' };
      const direction = p.v > 0 ? '正相关' : '负相关';
      const ddA = corrFundMaxDD(p.fi), ddB = corrFundMaxDD(p.fj);
      return `<div class="corr-pair-card">
        <div>
          <div class="corr-pair-names" style="color:var(--accent);">${p.fi.name}</div>
          <div style="font-size:12px;color:var(--text3);margin-top:2px;">${stLabel(getCustomerStatus(p.fi))} vs ${stLabel(getCustomerStatus(p.fj))} · ${direction} · 同期最大回撤 ${(ddA * 100).toFixed(1)}% / ${(ddB * 100).toFixed(1)}%</div>
        </div>
        <div style="text-align:right;">
          <div class="corr-pair-val" style="color:${Math.abs(p.v) > 0.8 ? 'var(--red)' : 'var(--yellow)'};">${p.v > 0 ? '+' : ''}${p.v.toFixed(3)}</div>
          <span class="corr-pair-badge" style="background:${badge.bg};color:#fff;">${badge.text}</span>
        </div>
      </div>`;
    }).join('');
  }
}

// 时间窗口 → 月数
function corrWindowMonths(win) {
  return win === '3m' ? 3 : win === '6m' ? 6 : win === '12m' ? 12 : null;
}

// 以所选基金中最晚净值日为终点，向前推 N 个月
function corrCutoffDate(fundsSel, windowMonths) {
  if (!windowMonths) return null;
  let maxD = null;
  fundsSel.forEach(f => (f.navHistory || []).forEach(n => { if (!maxD || n.date > maxD) maxD = n.date; }));
  if (!maxD) return null;
  const d = new Date(maxD + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() - windowMonths);
  return d.toISOString().slice(0, 10);
}

// 单只基金历史最大回撤（累计净值口径；用于高相关组合参考）
const corrFundDDCache = new Map();
function corrFundMaxDD(f) {
  const key = String(f.id) + '|' + (f.navHistory || []).length;
  if (corrFundDDCache.has(key)) return corrFundDDCache.get(key);
  const navs = (f.navHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  let peak = null, dd = 0;
  navs.forEach(p => {
    const v = Number(p.cumNav != null ? p.cumNav : p.nav);
    if (!(v > 0)) return;
    if (peak == null || v > peak) peak = v;
    else dd = Math.max(dd, (peak - v) / peak);
  });
  corrFundDDCache.set(key, dd);
  return dd;
}

// 所选基金两两相关性的滚动均值（窗口 = win 个观测）
function calcRollingAvgCorr(fundList, win = 20) {
  const byDate = new Map();
  for (let i = 0; i < fundList.length; i++) {
    for (let j = i + 1; j < fundList.length; j++) {
      const A = fundList[i], B = fundList[j];
      const mapA = {}, mapB = {};
      (A.navHistory || []).forEach(n => { mapA[n.date] = Number(n.cumNav != null ? n.cumNav : n.nav); });
      (B.navHistory || []).forEach(n => { mapB[n.date] = Number(n.cumNav != null ? n.cumNav : n.nav); });
      const dates = Object.keys(mapA).filter(d => mapB[d] !== undefined).sort();
      if (dates.length < win + 2) continue;
      const ra = [], rb = [], rd = [];
      for (let k = 1; k < dates.length; k++) {
        const a0 = mapA[dates[k - 1]], a1 = mapA[dates[k]], b0 = mapB[dates[k - 1]], b1 = mapB[dates[k]];
        if (a0 > 0 && b0 > 0) { ra.push((a1 - a0) / a0); rb.push((b1 - b0) / b0); rd.push(dates[k]); }
      }
      for (let t = win; t < ra.length; t++) {
        let sa = 0, sb = 0;
        for (let u = t - win; u < t; u++) { sa += ra[u]; sb += rb[u]; }
        const ma = sa / win, mb = sb / win;
        let cov = 0, va = 0, vb = 0;
        for (let u = t - win; u < t; u++) { const da = ra[u] - ma, db = rb[u] - mb; cov += da * db; va += da * da; vb += db * db; }
        if (va > 0 && vb > 0) {
          const r = cov / Math.sqrt(va * vb);
          const dt = rd[t - 1];
          let arr = byDate.get(dt);
          if (!arr) { arr = []; byDate.set(dt, arr); }
          arr.push(r);
        }
      }
    }
  }
  return [...byDate.entries()]
    .map(([date, arr]) => ({ date, v: arr.reduce((s, x) => s + x, 0) / arr.length }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function renderCorrRollChart(selFunds) {
  if (corrRollChart) { corrRollChart.destroy(); corrRollChart = null; }
  const canvas = document.getElementById('corr-roll-chart');
  const desc = document.getElementById('corr-roll-desc');
  if (!canvas) return;
  if (!selFunds || selFunds.length < 2) {
    if (desc) desc.textContent = '请选择至少 2 只基金以查看滚动相关性';
    return;
  }
  const series = calcRollingAvgCorr(selFunds, 20);
  if (!series.length) {
    if (desc) desc.textContent = '所选基金共同交易日不足（需 ≥22 个观测），无法画滚动相关性';
    return;
  }
  let pts = series;
  if (series.length > 140) {
    const step = Math.ceil(series.length / 140);
    pts = series.filter((_, i) => i % step === 0 || i === series.length - 1);
  }
  if (desc) desc.textContent = `所选基金两两相关性的滚动均值（窗口 20 个观测，共 ${series.length} 个时点${series.length > 140 ? '，图中抽样显示' : ''}）`;
  corrRollChart = new Chart(canvas, {
    type: 'line',
    data: {
      labels: pts.map(p => p.date),
      datasets: [{
        label: '平均相关性',
        data: pts.map(p => Number(p.v.toFixed(3))),
        borderColor: cv('--accent'),
        backgroundColor: cv('--accent') + '22',
        tension: 0.2, pointRadius: 0, pointHoverRadius: 3, borderWidth: 1.6, fill: true,
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { ...chartBase().tooltip } },
      scales: {
        x: { ticks: { color: cv('--text3'), maxTicksLimit: 10, font: { size: 11 }, maxRotation: 0 }, grid: { display: false } },
        y: { min: -1, max: 1, ticks: { color: cv('--text3'), font: { size: 11 }, callback: v => v.toFixed(1) }, grid: { color: cv('--border') } }
      }
    }
  });
}

function toggleCorrDiag() {
  const content = document.getElementById('corr-diag-content');
  const arrow = document.getElementById('corr-diag-arrow');
  const toggle = document.getElementById('corr-diag-toggle');
  if (!content) return;
  if (content.style.display === 'none') {
    content.style.display = 'block';
    if (arrow) arrow.style.transform = 'rotate(90deg)';
    if (toggle) toggle.style.borderBottomColor = 'var(--border)';
  } else {
    content.style.display = 'none';
    if (arrow) arrow.style.transform = 'rotate(0deg)';
    if (toggle) toggle.style.borderBottomColor = 'transparent';
  }
}

// ============================================================
// NAV FIT ANALYSIS
// ============================================================
let navFitCompareMode = false;

// PORTFOLIO SIMULATION
// ============================================================
let portfolioAlloc = {}; // { fundId: amount in 万 }
let portfolioChart = null;

function getPortfolioFunds() {
  return getActiveFunds().filter(f => {
    const navs = f.navHistory || [];
    return navs.length >= 5;
  });
}

let portfolioRebalance = 'none'; // 'none' | 'month' | 'quarter'
let portfolioPoolFilter = '';

// 从当前客户持仓导入：按持仓市值（本金 + 浮动）作为配置金额
function importPortfolioFromHoldings() {
  const pool = getPortfolioFunds();
  const alloc = {};
  let n = 0, total = 0;
  pool.forEach(f => {
    if (getCustomerStatus(f) !== 'holding') return;
    const c = calcFund(f, currentCustomerId);
    const mv = c.totalCost + c.totalFloating;
    if (mv > 0) { alloc[f.id] = Math.round(mv * 100) / 100; n++; total += mv; }
  });
  if (!n) { uiAlert('当前客户没有可导入的持仓基金（需要状态=持仓中且有净值数据）'); return; }
  portfolioAlloc = alloc;
  renderPortfolioSim();
  const hint = document.getElementById('portfolio-stats-hint');
  if (hint) hint.textContent = `已按当前持仓市值导入 ${n} 只 · 合计 ${total.toFixed(2)} 万`;
}

// 该日期是否是月度/季度末（与下一交易日的周期不同）
function isRebalanceDate(dates, i, mode) {
  if (mode === 'none' || i >= dates.length - 1) return false;
  const d = dates[i], next = dates[i + 1];
  if (mode === 'month') return d.slice(0, 7) !== next.slice(0, 7);
  if (mode === 'quarter') {
    const q = s => s.slice(0, 4) + '-Q' + Math.ceil(Number(s.slice(5, 7)) / 3);
    return q(d) !== q(next);
  }
  return false;
}

// 风险贡献占比：w_i·(Σ_j w_j σ_ij) / (w'Σw)，σ 由各基金共同交易日收益率估计
function calcRiskContrib(allocFunds, weights, startDate, endDate) {
  if (!allocFunds.length || allocFunds.length !== weights.length) return null;
  const maps = allocFunds.map(f => {
    const m = {};
    (f.navHistory || []).forEach(n => {
      if (n.date >= startDate && n.date <= endDate) {
        m[n.date] = Number(n.cumNav != null ? n.cumNav : n.nav);
      }
    });
    return m;
  });
  let common = Object.keys(maps[0] || {});
  for (let i = 1; i < maps.length; i++) {
    const s = new Set(Object.keys(maps[i]));
    common = common.filter(d => s.has(d));
  }
  common.sort();
  if (common.length < 4) return null;
  const n = allocFunds.length;
  const rets = [];
  for (let k = 1; k < common.length; k++) {
    const row = [];
    for (let i = 0; i < n; i++) {
      const v0 = maps[i][common[k - 1]], v1 = maps[i][common[k]];
      row.push(v0 > 0 ? (v1 - v0) / v0 : 0);
    }
    rets.push(row);
  }
  const T = rets.length;
  const mean = new Array(n).fill(0);
  rets.forEach(r => r.forEach((v, i) => { mean[i] += v / T; }));
  const cov = Array.from({ length: n }, () => new Array(n).fill(0));
  rets.forEach(r => {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) cov[i][j] += (r[i] - mean[i]) * (r[j] - mean[j]) / Math.max(1, T - 1);
    }
  });
  let pVar = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) pVar += weights[i] * weights[j] * cov[i][j];
  if (!(pVar > 0)) return null;
  return allocFunds.map((_, i) => {
    let mrc = 0;
    for (let j = 0; j < n; j++) mrc += weights[j] * cov[i][j];
    return weights[i] * mrc / pVar;
  });
}

function renderPortfolioSim() {
  // 清理之前残留的 date-range-hint div
  document.querySelectorAll('.date-range-hint').forEach(el => el.remove());

  const allFunds = getPortfolioFunds();
  if (allFunds.length === 0) {
    document.getElementById('portfolio-pool').innerHTML =
      '<div class="attr-hint" style="padding:10px;">暂无净值数据</div>';
    document.getElementById('portfolio-allocations').innerHTML = '';
    return;
  }

  // 池子搜索框：只过滤 chip 显示，不重建图表（只绑一次）
  const searchEl = document.getElementById('portfolio-pool-search');
  if (searchEl && !searchEl._bound) {
    searchEl._bound = true;
    searchEl.oninput = () => {
      portfolioPoolFilter = searchEl.value.trim().toLowerCase();
      document.querySelectorAll('#portfolio-pool .portfolio-pool-chip').forEach(ch => {
        const hit = !portfolioPoolFilter || (ch.dataset.pfName || '').toLowerCase().includes(portfolioPoolFilter);
        ch.style.display = hit ? '' : 'none';
      });
    };
  }

  // 导入当前持仓
  const importBtn = document.getElementById('pf-import-holdings');
  if (importBtn) importBtn.onclick = importPortfolioFromHoldings;

  // 再平衡选择
  const rbSel = document.getElementById('portfolio-rebalance');
  if (rbSel) {
    rbSel.value = portfolioRebalance;
    rbSel.onchange = () => { portfolioRebalance = rbSel.value || 'none'; renderPortfolioSim(); };
  }

  // Render fund pool chips (only those not yet in allocation)
  const poolDiv = document.getElementById('portfolio-pool');
  poolDiv.innerHTML = allFunds.map((f, i) => {
    const color = CORR_COLORS[i % CORR_COLORS.length];
    const inAlloc = portfolioAlloc.hasOwnProperty(f.id);
    const dim = portfolioPoolFilter && !f.name.toLowerCase().includes(portfolioPoolFilter);
    return `<span class="portfolio-pool-chip ${inAlloc ? 'used' : ''}"
      data-pf-id="${f.id}" data-pf-name="${f.name.replace(/"/g, '&quot;')}"
      style="${inAlloc ? 'opacity:0.4;cursor:not-allowed;' : `border-color:${color};color:${color};`}${dim ? ';display:none;' : ''}">
      ${f.name.length > 8 ? f.name.slice(0, 8) + '…' : f.name}
    </span>`;
  }).join('');

  poolDiv.querySelectorAll('.portfolio-pool-chip').forEach(chip => {
    if (!portfolioAlloc.hasOwnProperty(chip.dataset.pfId)) {
      chip.addEventListener('click', () => {
        const fid = chip.dataset.pfId;
        const f = allFunds.find(x => x.id === fid);
        if (f) {
          portfolioAlloc[fid] = 100; // default 100万
          renderPortfolioSim();
        }
      });
    }
  });

  // Render allocation list
  const allocDiv = document.getElementById('portfolio-allocations');
  const allocEntries = Object.entries(portfolioAlloc).filter(([id, amt]) => amt > 0);
  const totalBar = document.getElementById('portfolio-total-bar');
  if (allocEntries.length === 0) {
    if (totalBar) totalBar.style.display = 'none';
    allocDiv.innerHTML = '<div class="attr-hint" style="text-align:center;padding:8px;">点击上方基金名称加入配置，或点右上角「导入当前持仓」</div>';
  } else {
    const totalAmount = allocEntries.reduce((s, [, a]) => s + a, 0);
    if (totalBar) totalBar.style.display = 'block';
    document.getElementById('portfolio-total-amount').textContent = totalAmount.toFixed(1) + ' 万';

    allocDiv.innerHTML = allocEntries.map(([id, amt]) => {
      const f = allFunds.find(x => x.id === id);
      if (!f) return '';
      const idx = allFunds.findIndex(x => x.id === id);
      const color = CORR_COLORS[idx % CORR_COLORS.length];
      const pct = totalAmount > 0 ? ((amt / totalAmount) * 100).toFixed(1) : '0.0';
      return `<div class="portfolio-alloc-item">
        <span class="portfolio-alloc-color" style="background:${color};"></span>
        <span class="portfolio-alloc-name" title="${f.name}">${f.name.length > 8 ? f.name.slice(0, 8) + '…' : f.name}</span>
        <div class="portfolio-alloc-input-wrap">
          <input class="portfolio-alloc-input" type="number" min="0" step="10" value="${amt}"
            data-pf-id="${id}" />
          <span style="font-size:12px;color:var(--text3);">万</span>
        </div>
        <span class="portfolio-alloc-pct">${pct}%</span>
        <button class="portfolio-alloc-remove" data-pf-remove="${id}" title="移除">✕</button>
      </div>`;
    }).join('');

    // Weight change handlers
    allocDiv.querySelectorAll('.portfolio-alloc-input').forEach(inp => {
      inp.addEventListener('input', () => {
        const val = parseFloat(inp.value) || 0;
        portfolioAlloc[inp.dataset.pfId] = Math.max(0, val);
        renderPortfolioSim();
      });
    });
    // Remove handlers
    allocDiv.querySelectorAll('.portfolio-alloc-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        delete portfolioAlloc[btn.dataset.pfRemove];
        renderPortfolioSim();
      });
    });
  }

  // 空态处理：隐藏 canvas + 插入独立提示节点。
  // 绝不替换父容器 innerHTML —— 那会把 <canvas> 从 DOM 里删掉，导致二次进入时 new Chart(null) 崩溃。
  const showPfEmpty = (msg) => {
    const c = document.getElementById('portfolio-chart');
    if (!c || !c.parentElement) return;
    c.style.display = 'none';
    let tip = c.parentElement.querySelector('.pf-empty-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'pf-empty-tip';
      tip.style.cssText = 'text-align:center;padding:60px;color:var(--text3);';
      c.parentElement.appendChild(tip);
    }
    tip.textContent = msg;
    tip.style.display = '';
  };
  const hidePfEmpty = () => {
    const c = document.getElementById('portfolio-chart');
    if (!c || !c.parentElement) return;
    c.style.display = '';
    const tip = c.parentElement.querySelector('.pf-empty-tip');
    if (tip) tip.style.display = 'none';
  };

  // Compute portfolio NAV series
  const activeAlloc = Object.entries(portfolioAlloc).filter(([, a]) => a > 0);
  if (activeAlloc.length === 0) {
    showPfEmpty('先在左侧加入基金配置，或点「导入当前持仓」');
    document.getElementById('portfolio-summary').innerHTML = '';
    document.getElementById('portfolio-stats').innerHTML = '';
    if (portfolioChart) { portfolioChart.destroy(); portfolioChart = null; }
    return;
  }

  const allocFunds = activeAlloc.map(([id]) => allFunds.find(f => f.id === id)).filter(Boolean);
  const totalAmt = activeAlloc.reduce((s, [, a]) => s + a, 0);
  const weights = allocFunds.map(f => (portfolioAlloc[f.id] || 0) / totalAmt);

  // Build NAV maps (use cumulative NAV for accurate return calculation)
  const navMaps = {};
  allocFunds.forEach(f => {
    navMaps[f.id] = {};
    (f.navHistory || []).forEach(n => { navMaps[f.id][n.date] = Number(n.cumNav != null ? n.cumNav : n.nav); });
  });

  // 取各基金数据区间的交集：最晚起始日 → 最早结束日
  let maxStart = null, minEnd = null;
  allocFunds.forEach(f => {
    const dates = Object.keys(navMaps[f.id]).sort();
    if (dates.length === 0) return;
    if (!maxStart || dates[0] > maxStart) maxStart = dates[0];
    if (!minEnd || dates[dates.length - 1] < minEnd) minEnd = dates[dates.length - 1];
  });

  if (!maxStart || !minEnd || maxStart >= minEnd) {
    showPfEmpty('所选基金净值数据日期区间无交集，无法计算组合走势');
    document.getElementById('portfolio-summary').innerHTML = '';
    document.getElementById('portfolio-stats').innerHTML = '';
    if (portfolioChart) { portfolioChart.destroy(); portfolioChart = null; }
    return;
  }

  // 在交集区间内生成所有日期，缺失净值用前值填充
  const commonDates = [];
  const cur = new Date(maxStart);
  const end = new Date(minEnd);
  while (cur <= end) {
    commonDates.push(cur.toISOString().slice(0, 10));
    cur.setDate(cur.getDate() + 1);
  }

  // 每只基金在交集区间内归一化到 1.0（起点对齐），缺失值前向填充
  const normNavMaps = {};
  allocFunds.forEach(f => {
    const base = navMaps[f.id][maxStart];
    normNavMaps[f.id] = {};
    let lastNav = base;
    commonDates.forEach(d => {
      if (navMaps[f.id][d] !== undefined) lastNav = navMaps[f.id][d];
      normNavMaps[f.id][d] = lastNav / base;
    });
  });

  // Compute weighted portfolio NAV at each date
  // 不再平衡（买入持有）：units 固定 = 目标权重；
  // 月度/季度再平衡：每期末把各基金市值恢复为目标权重（units 重新计算）
  const portfolioSeries = [];
  const fundSeriesMap = {};
  allocFunds.forEach(f => { fundSeriesMap[f.id] = []; });
  const units = weights.slice();
  let rebCount = 0;

  for (let di = 0; di < commonDates.length; di++) {
    const d = commonDates[di];
    let combo = 0;
    allocFunds.forEach((f, i) => {
      const nav = normNavMaps[f.id][d];
      fundSeriesMap[f.id].push({ date: d, nav });
      combo += units[i] * nav;
    });
    portfolioSeries.push({ date: d, nav: combo });
    if (portfolioRebalance !== 'none' && combo > 0 && isRebalanceDate(commonDates, di, portfolioRebalance)) {
      for (let i = 0; i < allocFunds.length; i++) {
        const nav = normNavMaps[allocFunds[i].id][d];
        if (nav > 0) units[i] = combo * weights[i] / nav;
      }
      rebCount++;
    }
  }

  // 组合已归一化到 1.0
  const normPortfolio = portfolioSeries;

  // Summary cards
  const finalNav = normPortfolio.length > 0 ? normPortfolio[normPortfolio.length - 1].nav : 1;
  const totalReturn = finalNav - 1;
  const firstDate = normPortfolio.length > 0 ? normPortfolio[0].date : '-';
  const lastDate = normPortfolio.length > 0 ? normPortfolio[normPortfolio.length - 1].date : '-';

  // Compute max drawdown
  let peak = 1, maxDD = 0;
  normPortfolio.forEach(p => { if (p.nav > peak) peak = p.nav; const dd = (peak - p.nav) / peak; if (dd > maxDD) maxDD = dd; });

  // Annualized return: CAGR（供风险指标）+ 单利（供UI展示）
  const days = normPortfolio.length > 1
    ? Math.max(1, (new Date(normPortfolio[normPortfolio.length - 1].date) - new Date(normPortfolio[0].date)) / 86400000)
    : 1;
  const years = days / 365;
  const annualizedCAGR = years > 0 ? Math.pow(1 + totalReturn, 1 / years) - 1 : 0;
  const annualizedSimple = years > 0 ? totalReturn / years : 0;

  document.getElementById('portfolio-summary').innerHTML = `
    <div class="stat-card">
      <div class="stat-label">区间收益率</div>
      <div class="stat-value" style="color:${totalReturn >= 0 ? 'var(--red)' : 'var(--green)'};">${totalReturn >= 0 ? '+' : ''}${(totalReturn * 100).toFixed(1)}%</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">复利年化（CAGR）</div>
      <div class="stat-value" style="color:${annualizedCAGR >= 0 ? 'var(--red)' : 'var(--green)'};">${annualizedCAGR >= 0 ? '+' : ''}${(annualizedCAGR * 100).toFixed(1)}%</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">单利年化</div>
      <div class="stat-value" style="color:${annualizedSimple >= 0 ? 'var(--red)' : 'var(--green)'};">${annualizedSimple >= 0 ? '+' : ''}${(annualizedSimple * 100).toFixed(1)}%</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">最大回撤</div>
      <div class="stat-value" style="color:var(--red);">-${(maxDD * 100).toFixed(1)}%</div>
    </div>
    <div style="grid-column:1/-1;text-align:center;font-size:12px;color:var(--text3);padding-top:2px;">
      计算区间：${firstDate} 至 ${lastDate}（共 ${days.toFixed(0)} 天）· ${portfolioRebalance === 'none' ? '买入持有（不再平衡）' : portfolioRebalance === 'month' ? '每月末再平衡' : '每季末再平衡'}${rebCount ? ` · 已再平衡 ${rebCount} 次` : ''}
    </div>
  `;

  // 风险贡献占比（共同交易日日收益协方差）
  const rcs = calcRiskContrib(allocFunds, weights, commonDates[0], commonDates[commonDates.length - 1]);

  // Stats table
  const fmtRet = v => `<span style="color:${v >= 0 ? 'var(--red)' : 'var(--green)'};font-weight:600;">${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%</span>`;
  document.getElementById('portfolio-stats').innerHTML = `
    <table>
      <thead><tr><th>基金</th><th>配置（万）</th><th>权重</th><th>区间收益</th><th>复利年化</th><th>单利年化</th><th>最大回撤</th><th title="风险贡献占比 = 该基金对组合总波动的贡献份额，加总 100%">风险贡献</th></tr></thead>
      <tbody>
        ${allocFunds.map((f, i) => {
          const amt = portfolioAlloc[f.id] || 0;
          const w = totalAmt > 0 ? ((amt / totalAmt) * 100).toFixed(1) : '0.0';
          const fBase = navMaps[f.id][commonDates[0]];
          const fNorm = commonDates.map(d => ({ date: d, nav: navMaps[f.id][d] / fBase }));
          const fFinal = fNorm.length > 0 ? fNorm[fNorm.length - 1].nav : 1;
          const fRet = fFinal - 1;
          const fDays = commonDates.length > 1 ? Math.max(1, (new Date(commonDates[commonDates.length - 1]) - new Date(commonDates[0])) / 86400000) : 1;
          const fYears = fDays / 365;
          const fAnnCAGR = fYears > 0 ? Math.pow(1 + fRet, 1 / fYears) - 1 : 0;
          const fAnnSimple = fYears > 0 ? fRet / fYears : 0;
          let fPeak = 1, fDD = 0;
          fNorm.forEach(p => { if (p.nav > fPeak) fPeak = p.nav; const dd = (fPeak - p.nav) / fPeak; if (dd > fDD) fDD = dd; });
          const color = CORR_COLORS[allFunds.findIndex(x => x.id === f.id) % CORR_COLORS.length];
          const rc = rcs ? rcs[i] : null;
          return `<tr>
            <td><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};margin-right:5px;"></span>${f.name}</td>
            <td>${amt.toFixed(0)}</td>
            <td>${w}%</td>
            <td>${fmtRet(fRet)}</td>
            <td>${fmtRet(fAnnCAGR)}</td>
            <td>${fmtRet(fAnnSimple)}</td>
            <td style="color:var(--red);">-${(fDD * 100).toFixed(1)}%</td>
            <td>${rc == null ? '--' : (rc * 100).toFixed(1) + '%'}</td>
          </tr>`;
        }).join('')}
        <tr style="background:var(--bg3);font-weight:700;">
          <td><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--accent);margin-right:5px;"></span>组合净值</td>
          <td>${totalAmt.toFixed(0)}</td>
          <td>100%</td>
          <td>${fmtRet(totalReturn)}</td>
          <td>${fmtRet(annualizedCAGR)}</td>
          <td>${fmtRet(annualizedSimple)}</td>
          <td style="color:var(--red);">-${(maxDD * 100).toFixed(1)}%</td>
          <td>${rcs ? '100%' : '--'}</td>
        </tr>
      </tbody>
    </table>
  `;

  // 描述
  const descEl = document.getElementById('portfolio-chart-desc');
  if (descEl) {
    descEl.textContent = `组合净值以各基金按配置权重加权计算，起点归一化至 1.0 · ${portfolioRebalance === 'none' ? '买入持有（不再平衡）' : portfolioRebalance === 'month' ? '每月末再平衡' : '每季末再平衡'}${rebCount ? ` · 已再平衡 ${rebCount} 次` : ''}`;
  }

  // Destroy old chart
  if (portfolioChart) { portfolioChart.destroy(); portfolioChart = null; }

  // Build datasets: individual funds (light) + portfolio (bold)
  const datasets = [
    // Individual funds as background（已归一化到1.0起点）
    ...allocFunds.map((f, i) => {
      const fSeries = fundSeriesMap[f.id];
      const color = CORR_COLORS[allFunds.findIndex(x => x.id === f.id) % CORR_COLORS.length];
      return {
        label: f.name + '（单只）',
        data: fSeries.map(p => ({ x: p.date, y: p.nav })),
        borderColor: color + '55',
        backgroundColor: 'transparent',
        tension: 0.2, pointRadius: 0, borderWidth: 1,
        borderDash: [3, 3],
        spanGaps: true,
      };
    }),
    // Portfolio NAV (bold)
    {
      label: '组合净值',
      data: normPortfolio.map(p => ({ x: p.date, y: p.nav })),
      borderColor: cv('--accent'),
      backgroundColor: cv('--accent') + '22',
      tension: 0.2, pointRadius: 0, pointHoverRadius: 3, borderWidth: 2,
      fill: true, spanGaps: true,
    },
  ];

  hidePfEmpty();
  portfolioChart = new Chart(document.getElementById('portfolio-chart'), {
    type: 'line',
    data: { datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { color: cv('--text3'), font: { size: 11 }, boxWidth: 12 } },
        tooltip: {
          ...chartBase().tooltip,
          callbacks: {
            label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y.toFixed(4)}`,
          }
        }
      },
      scales: {
        x: {
          type: 'time',
          time: { tooltipFormat: 'yyyy-MM-dd', displayFormats: { day: 'MM-dd', week: 'MM-dd', month: 'yyyy-MM' } },
          ticks: { color: cv('--text3'), maxTicksLimit: 10, font: { size: 11 }, maxRotation: 0 },
          grid: { color: cv('--border') },
        },
        y: {
          ticks: { color: cv('--text3'), callback: v => v.toFixed(2), font: { size: 11 } },
          grid: { color: cv('--border') },
          title: { display: true, text: '净值（起点=1）', color: cv('--text3'), font: { size: 11 } },
        }
      }
    }
  });
}

function getNavFitFunds() {
  return getActiveFunds().filter(f => {
    const navs = f.navHistory || [];
    return navs.length >= 5;
  });
}

// ===== 净值拟合：默认选择 / 记忆 / 快捷区间 / 回撤高亮 =====
const NAVFIT_SEL_KEY = 'attr_navfit_sel';
let navFitSelLoaded = false;
let navFitQuick = 'all';

function navFitLoadSel() {
  try {
    const raw = localStorage.getItem(NAVFIT_SEL_KEY);
    if (raw == null) return null;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : null;
  } catch { return null; }
}
function navFitSaveSel() {
  try { localStorage.setItem(NAVFIT_SEL_KEY, JSON.stringify([...selectedNavFitFunds].map(String))); } catch {}
}
function navFitDefaultSelect(pool) {
  // 首次进入：按持仓市值最大的前 5 只；都没有市值时按净值点数
  const sizeOf = f => { const c = calcFund(f, currentCustomerId); return (c.totalCost + c.totalFloating) || 0; };
  pool.map(f => ({ f, s: sizeOf(f), n: (f.navHistory || []).length }))
    .sort((a, b) => (b.s - a.s) || (b.n - a.n))
    .slice(0, 5)
    .forEach(x => selectedNavFitFunds.add(String(x.f.id)));
}
function applyNavFitQuickRange(range, pool) {
  const startInput = document.getElementById('navfit-start-date');
  const endInput = document.getElementById('navfit-end-date');
  if (range === 'all' || !range) {
    navFitStartDate = null;
    navFitEndDate = null;
    if (startInput) startInput.value = '';
    if (endInput) endInput.value = '';
    return;
  }
  const months = { '1m': 1, '3m': 3, '6m': 6, '1y': 12 }[range] || null;
  if (!months) return;
  let maxD = null;
  pool.forEach(f => (f.navHistory || []).forEach(n => { if (!maxD || n.date > maxD) maxD = n.date; }));
  if (!maxD) return;
  const d = new Date(maxD + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() - months);
  navFitStartDate = d.toISOString().slice(0, 10);
  navFitEndDate = maxD;
  if (startInput) startInput.value = navFitStartDate;
  if (endInput) endInput.value = navFitEndDate;
}

const navFitDDPlugin = {
  id: 'navFitDD',
  beforeDatasetsDraw(chart, args, opts) {
    if (!opts || !opts.start || !opts.end) return;
    const xs = chart.scales.x;
    if (!xs) return;
    const x0 = xs.getPixelForValue(new Date(opts.start + 'T00:00:00Z').getTime());
    const x1 = xs.getPixelForValue(new Date(opts.end + 'T00:00:00Z').getTime());
    const area = chart.chartArea;
    const ctx = chart.ctx;
    ctx.save();
    ctx.fillStyle = cv('--red') + '14';
    ctx.fillRect(Math.min(x0, x1), area.top, Math.max(2, Math.abs(x1 - x0)), area.bottom - area.top);
    ctx.restore();
  }
};

function renderNavFit() {
  const allNavFitFunds = getNavFitFunds();
  navFitCompareMode = document.getElementById('navfit-compare-mode').checked;

  if (allNavFitFunds.length === 0) {
    const chartWrap = document.getElementById('navfit-chart').parentElement;
    document.getElementById('navfit-chart').style.display = 'none';
    let emptyMsg = chartWrap.querySelector('#navfit-empty-msg');
    if (!emptyMsg) {
      emptyMsg = document.createElement('div');
      emptyMsg.id = 'navfit-empty-msg';
      emptyMsg.style.cssText = 'text-align:center;padding:60px;color:var(--text3);';
      emptyMsg.textContent = '暂无净值数据，请先为基金录入净值历史';
      chartWrap.appendChild(emptyMsg);
    }
    document.getElementById('navfit-summary').innerHTML = '';
    document.getElementById('navfit-stats-table').innerHTML = '';
    return;
  }

  // 选择集：首次进入按持仓规模默认选前 5 只；之后沿用 localStorage 里上次选择
  if (!navFitSelLoaded) {
    navFitSelLoaded = true;
    const stored = navFitLoadSel();
    if (stored) { selectedNavFitFunds.clear(); stored.forEach(id => selectedNavFitFunds.add(String(id))); }
    else navFitDefaultSelect(allNavFitFunds);
  }
  // 切客户 / 删除基金后剔除不在池里的 id
  const navfitPoolIds = new Set(allNavFitFunds.map(f => String(f.id)));
  [...selectedNavFitFunds].forEach(id => { if (!navfitPoolIds.has(String(id))) selectedNavFitFunds.delete(String(id)); });
  const selNoteEl = document.getElementById('navfit-sel-note');
  if (selNoteEl) selNoteEl.textContent = `已选 ${selectedNavFitFunds.size} / ${allNavFitFunds.length} 只`;

  // Selector chips
  const selDiv = document.getElementById('navfit-fund-selector');
  selDiv.innerHTML = allNavFitFunds.map((f, i) => {
    const sel = selectedNavFitFunds.has(String(f.id)) ? 'selected' : '';
    const color = CORR_COLORS[i % CORR_COLORS.length];
    return `<span class="navfit-chip ${sel}" data-navfit-id="${f.id}" style="${sel ? `color:${color};border-color:${color};background:color-mix(in srgb,${color} 12%,transparent);` : ''}">
      <span class="chip-dot" style="background:${color}"></span>${f.name.length > 8 ? f.name.slice(0, 8) + '…' : f.name}
    </span>`;
  }).join('');

  selDiv.querySelectorAll('.navfit-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const id = String(chip.dataset.navfitId);
      const idx = allNavFitFunds.findIndex(f => String(f.id) === id);
      const color = CORR_COLORS[idx % CORR_COLORS.length];
      if (selectedNavFitFunds.has(id)) {
        selectedNavFitFunds.delete(id);
        chip.classList.remove('selected');
        chip.style.color = '';
        chip.style.borderColor = '';
        chip.style.background = '';
      } else {
        selectedNavFitFunds.add(id);
        chip.classList.add('selected');
        chip.style.color = color;
        chip.style.borderColor = color;
        chip.style.background = `color-mix(in srgb, ${color} 12%, transparent)`;
      }
      navFitSaveSel();
      renderNavFit();
    });
  });

  document.getElementById('navfit-select-all').onclick = () => {
    allNavFitFunds.forEach(f => selectedNavFitFunds.add(String(f.id)));
    navFitSaveSel();
    renderNavFit();
  };
  document.getElementById('navfit-select-clear').onclick = () => {
    selectedNavFitFunds.clear();
    navFitSaveSel();
    renderNavFit();
  };
  document.getElementById('navfit-compare-mode').onchange = () => renderNavFit();

  // 区间快捷按钮
  const quickWrap = document.getElementById('navfit-quick-range');
  if (quickWrap) {
    quickWrap.querySelectorAll('button').forEach(b => {
      b.classList.toggle('active', b.dataset.range === navFitQuick);
      b.onclick = () => {
        navFitQuick = b.dataset.range;
        applyNavFitQuickRange(navFitQuick, allNavFitFunds);
        renderNavFit();
      };
    });
  }

  // 日期范围选择器
  const startDateInput = document.getElementById('navfit-start-date');
  const endDateInput = document.getElementById('navfit-end-date');
  if (startDateInput && endDateInput) {
    startDateInput.value = navFitStartDate || '';
    endDateInput.value = navFitEndDate || '';
    startDateInput.onchange = () => { navFitStartDate = startDateInput.value || null; navFitQuick = ''; renderNavFit(); };
    endDateInput.onchange = () => { navFitEndDate = endDateInput.value || null; navFitQuick = ''; renderNavFit(); };
    document.getElementById('navfit-date-clear').onclick = () => {
      startDateInput.value = '';
      endDateInput.value = '';
      navFitStartDate = null;
      navFitEndDate = null;
      navFitQuick = 'all';
      renderNavFit();
    };
  }

  // 基准下拉框：分「指数」与「基金」两组，值用 idx:/fund: 前缀区分
  const benchSel = document.getElementById('navfit-benchmark');
  if (benchSel) {
    // 只选中一只基金时，下拉值直接读该基金已持久化的绑定，
    // 这样详情页设的基准在这里能看到，反之亦然
    const _selNow = allNavFitFunds.filter(f => selectedNavFitFunds.has(String(f.id)));
    const currentVal = benchSel.value || (_selNow.length === 1 ? getFundBenchKey(_selNow[0].id) : '');
    let optHtml = '<option value="">-- 不设基准 --</option>';
    const idxList = loadBenchIndexes();
    if (idxList.length) {
      optHtml += '<optgroup label="指数基准">';
      idxList.forEach(b => {
        const sel = currentVal === 'idx:' + b.id ? ' selected' : '';
        optHtml += `<option value="idx:${b.id}"${sel}>${b.name}（${b.points.length}点）</option>`;
      });
      optHtml += '</optgroup>';
    }
    if (allNavFitFunds.length) {
      optHtml += '<optgroup label="基金基准">';
      allNavFitFunds.forEach(f => {
        const sel = currentVal === 'fund:' + f.id ? ' selected' : '';
        optHtml += `<option value="fund:${f.id}"${sel}>${f.name}</option>`;
      });
      optHtml += '</optgroup>';
    }
    benchSel.innerHTML = optHtml;
    benchSel.onchange = () => {
      // 单基金选中时，把选择结果落盘，供详情页计算超额类指标
      if (_selNow.length === 1) setFundBenchKey(_selNow[0].id, benchSel.value);
      renderNavFit();
    };
  }


  const selFunds = allNavFitFunds.filter(f => selectedNavFitFunds.has(String(f.id)));

  // 如果勾了横向对比且没选区间起点，计算共同起点（所有基金中最晚的第一个日期）
  let commonStartDate = null;
  if (navFitCompareMode && !navFitStartDate) {
    selFunds.forEach(f => {
      let navs = (f.navHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
      if (navFitEndDate) navs = navs.filter(n => n.date <= navFitEndDate);
      if (navs.length > 0) {
        if (!commonStartDate || navs[0].date > commonStartDate) {
          commonStartDate = navs[0].date;
        }
      }
    });
  }

  // ========================================
  // 统计表格 & 汇总卡片：始终显示全部基金
  // ========================================
  const fmtRet = v => `<span style="color:${v >= 0 ? 'var(--red)' : 'var(--green)'};font-weight:600;">${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%</span>`;
  const fmtVal = (v, decimals) => (v == null || isNaN(v)) ? '--' : v.toFixed(decimals);
  const fmtPerf = p => {
    if (!p) {
      return `<td></td>`.repeat(18);
    }
    const fmtRecovery = d => (d == null) ? '--' : `${d}天`;
    const fmtWinLose = (w, l) => (w == null && l == null) ? '--' : `${Math.round(w || 0)}天/${Math.round(l || 0)}天`;
    return `
    <td>${fmtRet(p.totalReturn)}</td>
    <td>${fmtRet(p.annualizedReturn)}</td>
    <td style="font-size:13px;color:var(--text3);">${p.annualizedReturnSimple != null ? fmtRet(p.annualizedReturnSimple) : '--'}</td>
    <td>${p.annualizedVol != null ? fmtVal(p.annualizedVol * 100, 1) + '%' : '--'}</td>
    <td style="color:${p.maxDrawdown >= 0 ? 'var(--red)' : 'var(--green)'};font-weight:600;">${fmtVal(p.maxDrawdown * 100, 1)}%</td>
    <td style="color:var(--text2);font-weight:600;">${p.dd5Count != null ? p.dd5Count + '次' : '--'}</td>
    <td style="color:${p.sharpe == null ? 'var(--text3)' : (p.sharpe >= 0 ? 'var(--red)' : 'var(--green)')};font-weight:600;">${fmtVal(p.sharpe, 2)}</td>
    <td style="color:${p.calmar >= 0 ? 'var(--red)' : 'var(--green)'};font-weight:600;">${fmtVal(p.calmar, 2)}</td>
    <td style="color:${p.infoRatio == null ? 'var(--text3)' : (p.infoRatio >= 0 ? 'var(--red)' : 'var(--green)')};font-weight:600;">${fmtVal(p.infoRatio, 2)}</td>
    <td>${p.excessTotalReturn != null ? fmtRet(p.excessTotalReturn) : '--'}</td>
    <td style="color:var(--text2);font-weight:600;">${p.trackingError != null ? fmtVal(p.trackingError * 100, 1) + '%' : '--'}</td>
    <td style="color:var(--text2);font-weight:600;">${fmtVal(p.positiveRate * 100, 0)}%</td>
    <td style="color:${p.sortino == null ? 'var(--text3)' : (p.sortino >= 0 ? 'var(--red)' : 'var(--green)')};font-weight:600;">${fmtVal(p.sortino, 2)}</td>
    <td style="color:${p.profitLossRatio == null ? 'var(--text3)' : (Math.round(p.profitLossRatio * 100) / 100 >= 1 ? 'var(--red)' : 'var(--green)')};font-weight:600;">${p.profitLossRatio != null ? fmtVal(p.profitLossRatio, 2) : '--'}</td>
    <td style="color:var(--text2);font-weight:600;">${fmtRecovery(p.ddRecoveryDays)}</td>
    <td style="color:var(--text2);font-weight:600;">${fmtWinLose(p.maxWinDays, p.maxLoseDays)}</td>
    <td style="color:${p.var95 == null ? 'var(--text3)' : (p.var95 >= 0 ? 'var(--red)' : 'var(--green)')};font-weight:600;">${p.var95 != null ? fmtVal(p.var95 * 100, 1) + '%' : '--'}</td>
    <td style="color:${p.omegaRatio == null ? 'var(--text3)' : (p.omegaRatio >= 1 ? 'var(--red)' : 'var(--green)')};font-weight:600;">${p.omegaRatio != null ? fmtVal(p.omegaRatio, 2) : '--'}</td>
  `;
  };

  // 只计算选中基金的绩效数据（支持日期范围）
  const selFundStats = selFunds.map((f, i) => {
    const allIdx = allNavFitFunds.findIndex(x => String(x.id) === String(f.id));
    const color = CORR_COLORS[allIdx % CORR_COLORS.length];
    // 获取基准数据（指数或基金）
    let benchNavs = null;
    const bRaw = document.getElementById('navfit-benchmark')?.value || '';
    if (bRaw.startsWith('idx:')) {
      const bi = getBenchIndex(bRaw.slice(4));
      if (bi) benchNavs = benchToNavArray(bi);
    } else if (bRaw) {
      const bfid = bRaw.startsWith('fund:') ? bRaw.slice(5) : bRaw;
      const benchFund = allNavFitFunds.find(f => String(f.id) === bfid);
      if (benchFund) benchNavs = benchFund.navHistory || [];
    }
    const effectiveStartDate = navFitStartDate || commonStartDate;
    const perf = calcPerformance(f, effectiveStartDate, navFitEndDate, benchNavs);
    return { f, color, perf, hasPerf: perf != null };
  });

  // Summary cards — 基于选中的基金
  const validPerfs = selFundStats.filter(s => s.hasPerf);
  let maxReturnPerf = null, minReturnPerf = null, bestMaxDD = 0, hasValid = false;
  if (validPerfs.length > 0) {
    hasValid = true;
    maxReturnPerf = validPerfs.reduce((best, s) => (s.perf.annualizedReturn > (best?.perf.annualizedReturn ?? -Infinity)) ? s : best, null);
    minReturnPerf = validPerfs.reduce((worst, s) => (s.perf.annualizedReturn < (worst?.perf.annualizedReturn ?? Infinity)) ? s : worst, null);
    bestMaxDD = Math.max(...validPerfs.map(s => s.perf.maxDrawdown));
  }
  const fmtSign = (v, simple) => {
    if (v == null) return '--';
    const cagrStr = v >= 0 ? `+${(v * 100).toFixed(1)}%` : `${(v * 100).toFixed(1)}%`;
    if (simple != null) {
      const simStr = simple >= 0 ? `+${(simple * 100).toFixed(1)}%` : `${(simple * 100).toFixed(1)}%`;
      return `${cagrStr}<br><span style="font-size:11px;color:var(--text3);">单利:${simStr}</span>`;
    }
    return cagrStr;
  };
  document.getElementById('navfit-summary').innerHTML = `
    <div class="card" style="text-align:center;padding:14px;">
      <div style="font-size:12px;color:var(--text3);margin-bottom:6px;">最优年化收益</div>
      <div style="font-size:18px;font-weight:700;color:${hasValid ? (maxReturnPerf.perf.annualizedReturn >= 0 ? 'var(--red)' : 'var(--green)') : 'var(--text3)'};">${hasValid ? fmtSign(maxReturnPerf.perf.annualizedReturn, maxReturnPerf.perf.annualizedReturnSimple) : '--'}</div>
    </div>
    <div class="card" style="text-align:center;padding:14px;">
      <div style="font-size:12px;color:var(--text3);margin-bottom:6px;">最差年化收益</div>
      <div style="font-size:18px;font-weight:700;color:${hasValid ? (minReturnPerf.perf.annualizedReturn >= 0 ? 'var(--red)' : 'var(--green)') : 'var(--text3)'};">${hasValid ? fmtSign(minReturnPerf.perf.annualizedReturn, minReturnPerf.perf.annualizedReturnSimple) : '--'}</div>
    </div>
    <div class="card" style="text-align:center;padding:14px;">
      <div style="font-size:12px;color:var(--text3);margin-bottom:6px;">最大回撤控制最优</div>
      <div style="font-size:18px;font-weight:700;color:var(--red);">${hasValid ? fmtSign(bestMaxDD) : '--'}</div>
    </div>
  `;

  // 深度分析报告
  const benchRaw = document.getElementById('navfit-benchmark')?.value || '';
  let benchObj = null;
  if (benchRaw.startsWith('idx:')) {
    const bi = getBenchIndex(benchRaw.slice(4));
    if (bi) benchObj = { name: bi.name, navHistory: benchToNavArray(bi), isIndex: true };
  } else if (benchRaw) {
    const bfid = benchRaw.startsWith('fund:') ? benchRaw.slice(5) : benchRaw;
    benchObj = allNavFitFunds.find(f => String(f.id) === bfid) || null;
  }
  const analysisHtml = generateNavFitAnalysis(selFundStats, benchObj);
  document.getElementById('navfit-analysis').innerHTML = analysisHtml || '';

  // Stats table — 只显示选中的基金
  if (selFundStats.length === 0) {
    document.getElementById('navfit-stats-table').innerHTML =
      '<div style="text-align:center;padding:40px;color:var(--text3);font-size:13px;">请在上方选择至少1只基金以查看拟合统计</div>';
  } else {
    document.getElementById('navfit-stats-table').innerHTML = `
      <div style="overflow-x:auto;">
      <table style="min-width:1080px;">
        <thead><tr>
          <th>基金</th><th>净值<br>点数</th><th>区间<br>收益率</th><th>复利<br>年化</th><th>单利<br>年化</th><th>年化<br>波动率</th><th>最大<br>回撤</th><th>回撤≥5%<br>次数</th><th>夏普<br>比率</th><th>卡玛<br>比率</th><th>信息<br>比率</th><th>超额<br>收益</th><th>跟踪<br>误差</th><th>正收益<br>占比</th><th>索提诺<br>比率</th><th>盈亏比</th><th>回撤<br>修复</th><th>连盈/连亏<br>(天数)</th><th>95%<br>VaR</th><th>Omega<br>比率</th><th>状态</th>
        </tr></thead>
        <tbody>
          ${selFundStats.map(s => `<tr>
            <td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${s.color};margin-right:6px;"></span>${s.f.name}</td>
            <td>${(s.f.navHistory || []).length}</td>
            ${fmtPerf(s.perf)}
            <td><span class="tag-sm" style="background:${getCustomerStatus(s.f) === 'holding' ? 'var(--accent-soft)' : getCustomerStatus(s.f) === 'tracking' ? 'var(--yellow-bg)' : 'var(--green-bg)'};color:${getCustomerStatus(s.f) === 'holding' ? 'var(--accent)' : getCustomerStatus(s.f) === 'tracking' ? 'var(--yellow)' : 'var(--green)'}">${getCustomerStatus(s.f) === 'holding' ? '持仓' : getCustomerStatus(s.f) === 'tracking' ? '跟踪' : '退出'}</span></td>
          </tr>`).join('')}
        </tbody>
      </table>
      </div>
      <div style="font-size:11px;color:var(--text3);margin-top:8px;line-height:1.6;">
        * 绩效基于累计净值计算（含分红再投资）${navFitStartDate || navFitEndDate ? `，区间：${navFitStartDate || '最早'} ~ ${navFitEndDate || '最新'}` : ''}。夏普比率假设无风险利率为 ${((parseFloat(localStorage.getItem('perf_rf_rate')) || 0.03) * 100).toFixed(1)}%。
        <br>
        <b>指标释义：</b><br>
        <b>区间收益率</b>=整体涨跌幅；<b>复利年化(CAGR)</b>=复利折算到一年的收益率（供夏普/卡玛等风险指标使用）；<b>单利年化</b>=总收益/持有年数，与Excel计算一致；<b>年化波动率</b>=收益波动程度；<br>
        <b>最大回撤</b>=从峰值到谷底的最大亏损；<b>回撤修复</b>=从底部涨回原高点的天数；<br>
        <b>夏普比率</b>=(年化收益-无风险利率)/波动率，越大越好；<b>索提诺比率</b>=夏普的变种，只看下行波动；<br>
        <b>卡玛比率</b>=年化收益/最大回撤绝对值；<b>信息比率</b>=超额收益相对于基准的信息效率；<br>
        <b>正收益占比</b>=正收益段数/总段数；<b>盈亏比</b>=平均正收益/平均负收益绝对值，>1 赚多亏少；<br>
        <b>连盈/连亏</b>=连续盈利/亏损的最长天数；<b>95% VaR</b>=95%置信度下的最大可能单日损失；<br>
        <b>信息比率</b>=需选择基准基金，(年化收益-基准收益)/跟踪误差，越大越好；<b>Omega 比率</b>=上行收益总和/下行损失总和(绝对值)，>1 说明上行多于下行。
      </div>
    `;
  }

  // ========================================
  // 净值曲线图：仅显示勾选的基金
  // ========================================
  if (selFunds.length === 0) {
    const chartWrap = document.getElementById('navfit-chart').parentElement;
    document.getElementById('navfit-chart').style.display = 'none';
    let emptyMsg = chartWrap.querySelector('#navfit-empty-msg');
    if (!emptyMsg) {
      emptyMsg = document.createElement('div');
      emptyMsg.id = 'navfit-empty-msg';
      emptyMsg.style.cssText = 'text-align:center;padding:60px;color:var(--text3);';
      emptyMsg.textContent = '请选择至少1只基金以显示净值曲线';
      chartWrap.appendChild(emptyMsg);
    }
    return;
  }

  // Collect all dates（支持日期范围过滤）
  const allDates = new Set();
  selFunds.forEach(f => {
    (f.navHistory || []).forEach(n => {
      if (navFitStartDate && n.date < navFitStartDate) return;
      if (navFitEndDate && n.date > navFitEndDate) return;
      allDates.add(n.date);
    });
  });
  const sortedDates = [...allDates].sort();

  // Build NAV maps: unit NAV or cumulative NAV (with dividends reinvested)
  const navMaps = {};
  selFunds.forEach(f => {
    navMaps[f.id] = {};
    let navs = (f.navHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    // 日期范围过滤
    if (navFitStartDate) navs = navs.filter(n => n.date >= navFitStartDate);
    if (navFitEndDate) navs = navs.filter(n => n.date <= navFitEndDate);
    const allDividends = f.dividends || [];
    if (navFitNavMode === 'cum') {
      // Compute cumulative NAV for each date
      navs.forEach(n => {
        let cumNav = Number(n.nav);
        if (n.cumNav != null) {
          cumNav = n.cumNav;
        } else if (n.type === 'cumulative') {
          cumNav = n.nav;
        } else {
          allDividends.forEach(d => {
            if (d.date <= n.date) cumNav += Number(d.perShare);
          });
        }
        navMaps[f.id][n.date] = cumNav;
      });
    } else {
      // Unit NAV
      navs.forEach(n => { navMaps[f.id][n.date] = Number(n.nav); });
    }
  });

  // Update chart description
  const descEl = document.getElementById('navfit-chart-desc');
  const modeText = navFitNavMode === 'cum' ? '（累计净值，分红复权）' : '（单位净值）';
  const rangeText = navFitStartDate || navFitEndDate
    ? `【${navFitStartDate || '最早'} ~ ${navFitEndDate || '最新'}】`
    : '';
  if (descEl) {
    const effectiveCompare = navFitCompareMode && !navFitStartDate;
    descEl.textContent = (effectiveCompare
      ? '以所有基金中最晚的开始日期为共同起点进行归一化，适合比较"从买入时点起"的相对表现'
      : '以区间起点（或各基金最早可用日期）归一化至 1.0，曲线起点与区间一致') + rangeText + modeText;
  }

  // Compute normalized series
  // 默认模式：每只基金用自己最早的净值归一化到1.0（各自起点=1.0，观察相对走势）
  // 横向对比模式：找所有基金中最晚的开始日期作为共同起点，只取共同起点之后的日期进行归一化
  const normalizedSeries = {};

  // commonStartDate 已在 selFundStats 之前计算（如果勾了横向对比且没选区间起点）
  const effectiveCompareMode = navFitCompareMode && !navFitStartDate;

  selFunds.forEach(f => {
    const navMap = navMaps[f.id];
    // 默认：全部日期；横向对比（且无区间起点）：只取共同起点及之后的日期
    const allSeries = [];
    for (const d of sortedDates) {
      if (navMap[d]) {
        if (!effectiveCompareMode || d >= commonStartDate) {
          allSeries.push({ date: d, nav: navMap[d] });
        }
      }
    }
    if (allSeries.length >= 2) {
      let baseNav;
      if (effectiveCompareMode && commonStartDate) {
        // 横向对比（无区间起点）：用共同起点日期的净值作为base
        baseNav = allSeries[0].nav;
      } else {
        // 默认 或 选了区间起点：以各基金在区间内第一个可用日期归一化
        baseNav = allSeries[0].nav;
      }
      // nav 是归一化值（起点=1），raw 保留原始净值。
      // tooltip 必须两个都给：只看归一化值时，用户会把它当成实际净值 ——
      // 实测「日出16号」起点 1.0930、12-04 实际 0.8966，归一化 0.8203，
      // 卡片写 0.8966 而图里写 0.8203，看起来就像数据算错了。
      normalizedSeries[f.id] = allSeries.map(p => ({ date: p.date, nav: p.nav / baseNav, raw: p.nav }));
    }
  });

  // 第一只选中基金的最大回撤区间（图上浅红带高亮）
  let ddSpan = null;
  if (selFunds.length) {
    const s0 = normalizedSeries[selFunds[0].id] || [];
    let peak = -Infinity, peakIdx = 0, best = 0, bi = 0, bj = 0;
    s0.forEach((p, idx) => {
      if (p.nav > peak) { peak = p.nav; peakIdx = idx; }
      const dd = (peak - p.nav) / peak;
      if (dd > best) { best = dd; bi = peakIdx; bj = idx; }
    });
    if (best > 0) ddSpan = { name: selFunds[0].name, start: s0[bi].date, end: s0[bj].date, dd: best };
  }
  if (ddSpan && descEl) {
    descEl.textContent += `；浅红带 = ${ddSpan.name} 最大回撤区间（-${(ddSpan.dd * 100).toFixed(1)}%，${ddSpan.start} ~ ${ddSpan.end}）`;
  }

  // Build chart datasets — 仅基于勾选的基金
  const chartDatasets = selFunds.map((f, i) => {
    const series = normalizedSeries[f.id] || [];
    const color = CORR_COLORS[i % CORR_COLORS.length];
    return {
      label: f.name,
      data: series.map(p => ({ x: new Date(p.date + 'T00:00:00Z').getTime(), y: p.nav, raw: p.raw })),
      borderColor: color,
      backgroundColor: color + '22',
      tension: 0.2,
      pointRadius: 0,
      pointHoverRadius: 4,
      borderWidth: 1.5,
      spanGaps: true,
      fill: false,
    };
  });

  // 基准曲线（归一化、虚线）
  if (benchObj && (benchObj.navHistory || []).length >= 2) {
    let bnavs = benchObj.navHistory.slice().sort((a, b) => a.date.localeCompare(b.date));
    if (navFitStartDate) bnavs = bnavs.filter(n => n.date >= navFitStartDate);
    if (navFitEndDate) bnavs = bnavs.filter(n => n.date <= navFitEndDate);
    if (effectiveCompareMode && commonStartDate) bnavs = bnavs.filter(n => n.date >= commonStartDate);
    if (bnavs.length >= 2) {
      const bval = n => Number(n.cumNav != null ? n.cumNav : (n.nav != null ? n.nav : 0));
      const base = bval(bnavs[0]);
      if (base > 0) {
        chartDatasets.push({
          label: '基准：' + benchObj.name,
          data: bnavs.map(n => ({ x: new Date(n.date + 'T00:00:00Z').getTime(), y: bval(n) / base, raw: bval(n) })),
          borderColor: cv('--text3'),
          borderDash: [6, 4],
          backgroundColor: 'transparent',
          tension: 0.2, pointRadius: 0, pointHoverRadius: 3, borderWidth: 1.4,
          spanGaps: true, fill: false,
        });
      }
    }
  }

  // 确保 canvas 可见并移除空消息
  const chartCanvas = document.getElementById('navfit-chart');
  if (chartCanvas) {
    chartCanvas.style.display = '';
    const emptyMsg = chartCanvas.parentElement.querySelector('#navfit-empty-msg');
    if (emptyMsg) emptyMsg.remove();
  }

  // Destroy old chart
  if (navFitChart) { navFitChart.destroy(); navFitChart = null; }

  navFitChart = new Chart(document.getElementById('navfit-chart'), {
    type: 'line',
    data: { datasets: chartDatasets },
    plugins: [navFitDDPlugin],
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { color: cv('--text3'), font: { size: 12 }, boxWidth: 16 } },
        navFitDD: ddSpan || {},
        tooltip: {
          ...chartBase().tooltip,
          callbacks: {
            title: items => {
              if (!items.length) return '';
              return new Date(items[0].parsed.x).toLocaleDateString('zh-CN');
            },
            label: ctx => {
              // 同时给实际净值和归一化值。只给归一化值时，图上 0.8203 与卡片
              // 「最新净值 0.8966」对不上，会被当成算错（实际 0.8966/1.0930=0.8203）。
              const norm = ctx.parsed.y.toFixed(4);
              const raw = ctx.raw && ctx.raw.raw;
              const navLabel = navFitNavMode === 'cum' ? '累计净值' : '净值';
              return raw != null
                ? ` ${ctx.dataset.label}: ${navLabel} ${raw.toFixed(4)}（相对起点 ${norm}）`
                : ` ${ctx.dataset.label}: ${navLabel} ${norm}（相对起点）`;
            },
          }
        }
      },
      scales: {
        x: {
          type: 'time',
          time: { tooltipFormat: 'yyyy-MM-dd', displayFormats: { day: 'MM-dd', week: 'MM-dd', month: 'yyyy-MM', year: 'yyyy' } },
          ticks: { color: cv('--text3'), maxTicksLimit: 12, font: { size: 11 }, maxRotation: 0 },
          grid: { color: cv('--border') },
          title: { display: true, text: '日期', color: cv('--text3'), font: { size: 11 } },
        },
        y: {
          ticks: { color: cv('--text3'), callback: v => v.toFixed(2), font: { size: 11 } },
          grid: { color: cv('--border') },
          title: { display: true, text: '净值（起点=1）', color: cv('--text3'), font: { size: 11 } },
        }
      }
    }
  });
}

// ============================================================
// PERIOD ANALYSIS — 按年度/自定义周期计算基金收益
// ============================================================

function setPeriodMode(mode) {
  periodMode = mode;
  ['all', 'year', 'quarter', 'month', 'custom'].forEach(m => {
    const b = document.getElementById('period-mode-' + m);
    if (b) b.classList.toggle('active', m === mode);
  });
  const customRange = document.getElementById('period-custom-range');
  if (customRange) customRange.style.display = mode === 'custom' ? 'flex' : 'none';
  renderPeriodAnalysis();
}

function renderPeriodAnalysis() {
  // 显示所有基金（含已退出），与总览页保持一致
  const allFunds = getActiveFunds();
  // 有净值数据的基金（用于计算周期列表）
  const fundsWithNav = allFunds.filter(f => (f.navHistory || []).length > 0);

  // 模式按钮高亮（.attr-seg 的 .active）
  ['all', 'year', 'quarter', 'month', 'custom'].forEach(m => {
    const b = document.getElementById('period-mode-' + m);
    if (b) b.classList.toggle('active', m === periodMode);
  });
  const customRangeEl = document.getElementById('period-custom-range');
  if (customRangeEl) customRangeEl.style.display = periodMode === 'custom' ? 'flex' : 'none';

  if (fundsWithNav.length === 0) {
    document.getElementById('period-summary').innerHTML = '';
    document.getElementById('period-table-wrap').innerHTML =
      '<div style="text-align:center;padding:30px;color:var(--text3);font-size:12px;">暂无符合条件的基金数据</div>';
    if (periodChart) { periodChart.destroy(); periodChart = null; }
    return;
  }

  // 确定要分析的区间列表（基于有净值数据的基金）
  let periods = [];
  const uniqSort = arr => [...new Set(arr)].sort();
  if (periodMode === 'all') {
    periods = ['__ALL__'];
  } else if (periodMode === 'year') {
    const yearSet = [];
    fundsWithNav.forEach(f => (f.navHistory || []).forEach(n => yearSet.push(n.date.substring(0, 4))));
    periods = uniqSort(yearSet);
  } else if (periodMode === 'quarter') {
    const qSet = [];
    fundsWithNav.forEach(f => (f.navHistory || []).forEach(n => {
      const y = n.date.slice(0, 4), m = Number(n.date.slice(5, 7));
      qSet.push(`${y}-Q${Math.ceil(m / 3)}`);
    }));
    periods = uniqSort(qSet).slice(-8); // 只取最近 8 个季度，避免表格过长
  } else if (periodMode === 'month') {
    const mSet = [];
    fundsWithNav.forEach(f => (f.navHistory || []).forEach(n => mSet.push(n.date.slice(0, 7))));
    periods = uniqSort(mSet).slice(-12); // 只取最近 12 个月
  } else {
    const startVal = document.getElementById('period-start').value;
    const endVal = document.getElementById('period-end').value;
    if (startVal && endVal) {
      periods = [startVal + '|' + endVal];
    } else {
      const yearSet = [];
      fundsWithNav.forEach(f => (f.navHistory || []).forEach(n => yearSet.push(n.date.substring(0, 4))));
      periods = uniqSort(yearSet);
    }
  }

  const periodLabels = periods.map(p =>
    periodMode === 'year' ? p + '年'
      : periodMode === 'all' ? '全部历史'
      : periodMode === 'custom' ? p.replace('|', ' ~ ')
      : p);
  document.getElementById('period-chart-desc').textContent =
    periodMode === 'all' ? '全部历史收益：按基金降序排列，灰色条为组合加权（相当当前持仓视角）'
      : periodMode === 'year' ? `按年度查看每只基金收益，共 ${periods.length} 个年度`
      : periodMode === 'quarter' ? `按季度查看最近 ${periods.length} 个季度`
      : periodMode === 'month' ? `按月度查看最近 ${periods.length} 个月`
      : '自定义区间内的基金收益对比';

  // 辅助函数：计算某个基金在某个周期的收益数据（与 calcFund 逻辑一致）
  function calcFundPeriod(rawF, period) {
    // 批次与业绩报酬按当前客户账套取。getActiveFunds() 给的是原始对象，
    // 删除 _saved* 镜像后它的 batches 是顶层字段（旧结构残留），不能直接用来算份额。
    const f = getFundView(rawF);
    let startDate, endDate, label;
    // 'all' 模式：直接使用 calcFund 的结果，保证与总览口径完全一致
    if (period === '__ALL__') {
      // 数据来源与 calcFund 同源，保证「全部」口径 = 总览口径
      const c = calcFund(f, currentCustomerId);
      const batches = f.batches || [];
      // 全部批次的原始申购金额（含已退出批次）
      const newInvest = batches.reduce((a, b) => a + Number(b.amount), 0);
      // 收益率分母：优先用当前未退出批次成本；若已全部退出（成本为 0），退回原始投入，
      // 否则会出现「除以 1 万元」这类被放大几百倍的假收益率
      const baseCost = c.totalCost > 0 ? c.totalCost : (newInvest || 1);
      // 三列收益率均不扣业绩报酬，与「按年/自定义」行口径一致，三列之和 = 总收益率
      const navReturn = c.totalFloating / baseCost;
      const divReturn = c.totalDivGain / baseCost;
      const exitReturn = (c.totalRealized - c.totalDivGain) / baseCost;
      return {
        label: '全部历史',
        period: '__ALL__',
        navReturn,
        divReturn,
        exitReturn,
        totalReturn: navReturn + divReturn + exitReturn,
        // 全部历史各行跨度不一，且「含分红+退出利得」的复合收益率没有统一年化口径，
        // 故年化留空（显示 --），不虚构一个 0
        annualized: null,
        annualizedCAGR: null,
        annualizedSimple: null,
        days: 0,
        activeCost: c.totalCost,
        newInvest,
        pnlAmount: c.netGain,
        navPnlAmount: c.totalFloating,
        divPnlAmount: c.totalDivGain,
        exitPnlAmount: c.totalRealized - c.totalDivGain,
        // 与周期行同口径：金额列计提前，减此项 = pnlAmount(netGain)
        perfFeeAmount: c.totalPerfFee
      };
    }
    if (periodMode === 'year') {
      startDate = period + '-01-01';
      endDate = period + '-12-31';
      label = period + '年';
    } else if (periodMode === 'quarter') {
      const [y, q] = period.split('-Q');
      const qn = Number(q);
      const sm = String((qn - 1) * 3 + 1).padStart(2, '0');
      const em = String(qn * 3).padStart(2, '0');
      startDate = `${y}-${sm}-01`;
      endDate = `${y}-${em}-${(qn === 2 || qn === 3) ? '30' : '31'}`;
      label = period;
    } else if (periodMode === 'month') {
      const [y, m] = period.split('-');
      const lastDay = new Date(Number(y), Number(m), 0).getDate();
      startDate = `${period}-01`;
      endDate = `${period}-${String(lastDay).padStart(2, '0')}`;
      label = period;
    } else {
      const parts = period.split('|');
      startDate = parts[0];
      endDate = parts[1];
      label = startDate + ' 至 ' + endDate;
    }
    const navs = (f.navHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    const dividends = f.dividends || [];
    const batches = f.batches || [];
    const perfFeeRate = (Number(f.perfFee) || 0) / 100;
    // 找周期内的净值数据点（用于获取期初期末时间戳）
    const yearNavs = navs.filter(n => n.date >= startDate && n.date <= endDate);
    if (yearNavs.length === 0) return null;
    // 期初净值和期末净值对象
    const startNavObj = yearNavs[0];
    const endNavObj = yearNavs[yearNavs.length - 1];
    // 累计本金（未退出批次 = 剩余份额 × 成本净值，与 calcBatch 口径一致：用 exitNav 判断）
    const totalPrincipal = batches.reduce((a, b) => {
      const isExited = b.exitNav != null && b.exitNav !== '';
      if (isExited) return a;
      const costNav = Number(b.costNav) || 1;
      const origShares = Number(b.amount) / costNav;
      const exitShares = Number(b.exitShares) || 0;
      const remainingShares = Math.max(0, origShares - exitShares);
      return a + remainingShares * costNav;
    }, 0);
    // 当年新增投入（原始申购金额，只要申购日在周期内就计入）
    const newInvest = batches.reduce((a, b) => {
      const bDate = b.date || '';
      return (bDate >= startDate && bDate <= endDate) ? a + Number(b.amount) : a;
    }, 0);
    // 计算周期内收益
    // 浮动盈亏 = (期末单位净值 - 期初单位净值) × 剩余份额（不含分红，避免重复）
    // 分红收益 = 期内收到的所有分红 × 剩余份额
    let periodNavPnl = 0, periodDivGain = 0, periodExitPnl = 0, periodPerfFee = 0;
    const startUnitNav = Number(startNavObj.nav) || 0;
    const endUnitNav = Number(endNavObj.nav) || 0;
    batches.forEach(b => {
      const costNav = Number(b.costNav) || 1;
      const origShares = Number(b.amount) / costNav;
      const exitShares = Number(b.exitShares) || 0;
      const isExited = b.exitNav != null && b.exitNav !== '';
      const remainingShares = isExited ? 0 : Math.max(0, origShares - exitShares);
      const batchDate = b.date || '';
      if (remainingShares > 0) {
        // 未退出批次：净值变动 × 剩余份额（不含分红，因为分红单独计算）
        const navChange = endUnitNav - startUnitNav;
        periodNavPnl += navChange * remainingShares;
        // 业绩报酬（按浮动正收益计提）
        const perfFee = Math.max(0, navChange * remainingShares) * perfFeeRate;
        periodPerfFee += perfFee;
        // 分红收益（期内收到的所有分红）
        dividends.forEach(d => {
          if (d.date >= batchDate && d.date >= startDate && d.date <= endDate) {
            periodDivGain += Number(d.perShare) * remainingShares;
          }
        });
      } else if (isExited && b.exitDate && b.exitDate >= startDate && b.exitDate <= endDate) {
        // 本周期内退出：资本利得 - 业绩报酬
        const exitNavVal = Number(b.exitNav) || costNav;
        const exitPnl = (exitNavVal - costNav) * origShares;
        const perfFee2 = Math.max(0, exitPnl) * perfFeeRate;
        periodExitPnl += exitPnl - perfFee2;
        periodPerfFee += perfFee2;
        // 分红（退出前收到的所有分红）
        dividends.forEach(d => {
          if (d.date >= batchDate && d.date <= b.exitDate) {
            periodDivGain += Number(d.perShare) * origShares;
          }
        });
      }
    });
    // 收益率
    const navReturnRate = totalPrincipal > 0 ? periodNavPnl / totalPrincipal : 0;
    const divReturn = totalPrincipal > 0 ? periodDivGain / totalPrincipal : 0;
    const exitReturn = totalPrincipal > 0 ? periodExitPnl / totalPrincipal : 0;
    const perfFeeReturn = totalPrincipal > 0 ? periodPerfFee / totalPrincipal : 0;
    const totalReturn = navReturnRate + divReturn + exitReturn;
    const pnlAmount = periodNavPnl + periodDivGain + periodExitPnl - periodPerfFee;
    const days = Math.max(1, (new Date(endNavObj.date) - new Date(startNavObj.date)) / 86400000);
    const years = days / 365;
    const annualizedCAGR = years > 0 ? Math.pow(1 + totalReturn, 1 / years) - 1 : 0;
    const annualizedSimple = years > 0 ? totalReturn / years : 0;
    // perfFeeAmount 单独暴露：金额列（净值+分红+退出）均为计提前，减去业绩报酬才等于 pnlAmount，
    // 表格里单列一列，读者能自己核对加总关系
    return { label, period, navReturn: navReturnRate, divReturn, exitReturn, totalReturn, annualized: annualizedCAGR, annualizedCAGR, annualizedSimple, days, activeCost: totalPrincipal, newInvest, pnlAmount, navPnlAmount: periodNavPnl, divPnlAmount: periodDivGain, exitPnlAmount: periodExitPnl, perfFeeAmount: periodPerfFee };
  }

  // 每只基金用 Map<period, result> 存储，避免索引错位
  // 基于 allFunds（所有持有基金），无数据的周期 resultMap 为空
  const fundPeriodData = allFunds.map((f, fi) => {
    const _sc = periodSeriesColors();
    const color = _sc[fi % _sc.length];
    const resultMap = new Map();
    periods.forEach(period => {
      const r = calcFundPeriod(f, period);
      if (r) resultMap.set(period, r);
    });
    return { fund: f, color, resultMap };
  });

  // ---- 组合级汇总卡片 ----
  // 基金资产（持仓市值 = 本金+浮动盈亏，仅持有中基金，与总览页完全一致）
  // 状态按当前客户账套判断：顶层 status 是「任一客户持仓」的聚合位，
  // 客户视图下直接用它会把这位客户未持仓的基金也算进资产
  const fundAssets = allFunds.filter(f => getCustomerStatus(f) === 'holding').reduce((s, f) => {
    const r = calcFund(f, currentCustomerId);
    return s + r.totalCost + r.totalFloating;
  }, 0);
  // 综合收益（净盈亏，与总览页完全一致）
  const netGainAll = allFunds.reduce((s, f) => {
    const r = calcFund(f, currentCustomerId);
    return s + r.netGain;
  }, 0);

  // 找最优/最差年度收益率
  let bestYearReturn = null, worstYearReturn = null;
  fundPeriodData.forEach(fd => {
    fd.resultMap.forEach(r => {
      if (bestYearReturn === null || r.totalReturn > bestYearReturn) bestYearReturn = r.totalReturn;
      if (worstYearReturn === null || r.totalReturn < worstYearReturn) worstYearReturn = r.totalReturn;
    });
  });

  const fmtSign = v => v >= 0 ? `+${(v * 100).toFixed(2)}%` : `${(v * 100).toFixed(2)}%`;
  const fmtAmt = v => {
    if (v == null || isNaN(v)) return '--';
    return `${v >= 0 ? '+' : ''}${Number(v).toFixed(2)}万`;
  };

  document.getElementById('period-summary').innerHTML = `
    <div class="card" style="text-align:center;padding:14px;">
      <div style="font-size:12px;color:var(--text3);margin-bottom:6px;">分析基金数</div>
      <div style="font-size:18px;font-weight:700;color:var(--accent);">${allFunds.length}</div>
      <div style="font-size:11px;color:var(--text3);margin-top:4px;">共 ${allFunds.length} 只基金</div>
    </div>
    <div class="card" style="text-align:center;padding:14px;">
      <div style="font-size:12px;color:var(--text3);margin-bottom:6px;">基金资产</div>
      <div style="font-size:18px;font-weight:700;color:var(--text);">${fmtWan(fundAssets)}<span style="font-size:12px;font-weight:400;"> 万</span></div>
    </div>
    <div class="card" style="text-align:center;padding:14px;">
      <div style="font-size:12px;color:var(--text3);margin-bottom:6px;">综合收益</div>
      <div style="font-size:18px;font-weight:700;color:${netGainAll >= 0 ? 'var(--red)' : 'var(--green)'};">${(netGainAll >= 0 ? '+' : '') + fmtWan(netGainAll)}<span style="font-size:12px;font-weight:400;"> 万</span></div>
    </div>
    <div class="card" style="text-align:center;padding:14px;">
      <div style="font-size:12px;color:var(--text3);margin-bottom:6px;">${periodMode === 'all' ? '最优基金收益' : '最优年度收益'}</div>
      <div style="font-size:18px;font-weight:700;color:${bestYearReturn == null ? 'var(--text3)' : (bestYearReturn >= 0 ? 'var(--red)' : 'var(--green)')};">${bestYearReturn != null ? fmtSign(bestYearReturn) : '--'}</div>
    </div>
  `;

  // ---- 计算组合年度汇总数据（图表和表格都需要）----
  // 统一的收益率单元格渲染：任何缺失/非有限值一律显示 --，绝不渲染出 NaN%
  const fmtRet2 = v => {
    if (v == null || !isFinite(v)) return '<span style="color:var(--text3);">--</span>';
    return `<span style="color:${v >= 0 ? 'var(--red)' : 'var(--green)'};font-weight:500;">${v >= 0 ? '+' : ''}${(v * 100).toFixed(2)}%</span>`;
  };
  const fmtMoney = v => {
    if (v == null || isNaN(v)) return '<span style="color:var(--text3);">--</span>';
    return `<span style="color:${v >= 0 ? 'var(--red)' : 'var(--green)'};font-weight:500;">${fmtAmt(v)}</span>`;
  };

  const comboRows = periods.map((period, pi) => {
    // 这里原本解析 startDate / endDate，但后续从未使用；
    // 「全部」模式下 period 是 '__ALL__'，split('|')[1] 得到 undefined，
    // 于是标签被拼成「__ALL__ 至 undefined」。只保留标签即可。
    const label = period === '__ALL__' ? '全部历史'
      : (periodMode === 'year' ? period + '年'
        : (periodMode === 'custom' ? period.replace('|', ' 至 ') : period));

    let totalCost = 0, totalPnl = 0, totalDiv = 0, totalExit = 0, totalNavPnl = 0, totalNewInvest = 0, totalFee = 0;
    fundPeriodData.forEach(fd => {
      const r = fd.resultMap.get(period);
      if (!r) return;
      totalCost += r.activeCost;
      totalPnl += r.pnlAmount;
      totalDiv += r.divPnlAmount;
      totalExit += r.exitPnlAmount;
      totalNavPnl += r.navPnlAmount;
      totalNewInvest += r.newInvest;
      totalFee += (r.perfFeeAmount || 0);
    });
    // 全部基金都已退出时成本为 0，此时组合加权收益率无定义，
    // 返回 null 让表格显示「--」，不再渲染成 +0.00% 这种假数值
    const weightedReturn = totalCost > 0 ? totalPnl / totalCost : null;

    return { label, totalCost, totalPnl, totalDiv, totalExit, totalNavPnl, totalNewInvest, totalFee, weightedReturn };
  });

  // ---- 渲染柱状图 ----
  if (periodChart) { periodChart.destroy(); periodChart = null; }
  const singlePeriod = periods.length === 1;
  if (singlePeriod) {
    // 单周期（全部 / 单个年度 / 单个自定义区间）：横向条形，每只基金 1 条，按收益率降序
    const rows = fundPeriodData.map(fd => {
      const r = fd.resultMap.get(periods[0]);
      return r && r.totalReturn != null && isFinite(r.totalReturn)
        ? { name: fd.fund.name, v: r.totalReturn * 100, isCombo: false }
        : null;
    }).filter(Boolean).sort((a, b) => b.v - a.v);
    const combo = comboRows[0];
    if (combo && combo.weightedReturn != null) rows.push({ name: '组合加权', v: combo.weightedReturn * 100, isCombo: true });
    periodChart = new Chart(document.getElementById('period-chart'), {
      type: 'bar',
      data: {
        labels: rows.map(r => (r.name.length > 12 ? r.name.slice(0, 12) + '…' : r.name)),
        datasets: [{
          data: rows.map(r => r.v),
          backgroundColor: rows.map(r => r.isCombo ? cv('--text2') : (r.v >= 0 ? cv('--red') : cv('--green'))),
          borderRadius: 4,
          barThickness: rows.length > 12 ? 14 : 22,
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        indexAxis: 'y',
        layout: { padding: { right: 12 } },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...chartBase().tooltip,
            callbacks: { label: ctx => ` ${ctx.parsed.x >= 0 ? '+' : ''}${ctx.parsed.x.toFixed(2)}%` }
          }
        },
        scales: {
          x: { ticks: { color: cv('--text3'), font: { size: 11 }, callback: v => v.toFixed(0) + '%' }, grid: { color: cv('--border') } },
          y: { ticks: { color: cv('--text3'), font: { size: 12 } }, grid: { display: false } }
        }
      }
    });
  } else {
    // 多周期：分组柱（组合加权 + 各基金）+ 基金平均折线
    const datasets = [
      {
        label: '组合加权',
        data: periodLabels.map((_, pi) => {
          const cr = comboRows[pi];
          return cr && cr.totalCost > 0 ? cr.weightedReturn * 100 : null;
        }),
        backgroundColor: cv('--text2') + 'D9',
        maxBarThickness: 76,
        borderColor: cv('--text2'),
        borderWidth: 1,
        borderRadius: 3,
      },
      ...fundPeriodData
        .filter(fd => fd.resultMap.size > 0)
        .map(fd => ({
          label: fd.fund.name,
          data: periods.map(period => {
            const r = fd.resultMap.get(period);
            return r ? r.totalReturn * 100 : null;
          }),
          backgroundColor: fd.color + 'D9',
          maxBarThickness: 76,
          borderColor: fd.color,
          borderWidth: 1,
          borderRadius: 3,
        })),
      {
        // 基准线：该期「各基金收益率的简单平均」（有数据的基金）
        type: 'line',
        label: '基金平均',
        data: periods.map(period => {
          const vals = fundPeriodData
            .map(fd => fd.resultMap.get(period))
            .filter(r => r && r.totalReturn != null && isFinite(r.totalReturn))
            .map(r => r.totalReturn * 100);
          return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
        }),
        borderColor: cv('--accent'),
        backgroundColor: cv('--accent'),
        borderWidth: 2,
        borderDash: [5, 4],
        pointRadius: 3,
        pointHoverRadius: 5,
        tension: 0.2,
        order: -1,
      }
    ];
    periodChart = new Chart(document.getElementById('period-chart'), {
      type: 'bar',
      data: { labels: periodLabels, datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: {
            display: datasets.length <= 8, // 基金太多时不显示图例（悬停看名称），避免图例占满三行
            position: 'bottom',
            labels: { color: cv('--text3'), font: { size: 12 }, boxWidth: 14 },
          },
          tooltip: {
            ...chartBase().tooltip,
            callbacks: {
              label: ctx => {
                const v = ctx.parsed.y;
                return v != null ? ` ${ctx.dataset.label}: ${v >= 0 ? '+' : ''}${v.toFixed(2)}%` : '';
              }
            }
          }
        },
        scales: {
          x: { ticks: { color: cv('--text3'), font: { size: 12 } }, grid: { display: false } },
          y: {
            ticks: { color: cv('--text3'), font: { size: 11 }, callback: v => v.toFixed(0) + '%' },
            grid: { color: cv('--border') },
            title: { display: true, text: '总收益率', color: cv('--text3'), font: { size: 11 } },
          }
        }
      }
    });
  }

  // ---- 渲染组合年度汇总表 ----
  let comboHtml = `<div style="padding:12px 0 4px;font-size:12px;font-weight:600;color:var(--text2);">${periodMode === 'all' ? '组合累计汇总' : '组合年度汇总'}</div>`;
  comboHtml += `<table style="width:100%;font-size:13px;border-collapse:collapse;">
    <thead><tr style="border-bottom:2px solid var(--border);">
      <th style="text-align:left;padding:6px 8px;">年度</th>
      <th style="text-align:right;padding:6px 8px;">累计本金</th>
      <th style="text-align:right;padding:6px 8px;">${periodMode === 'all' ? '累计投入' : '当年新增'}</th>
      <th style="text-align:right;padding:6px 8px;">净值盈亏</th>
      <th style="text-align:right;padding:6px 8px;">分红收益</th>
      <th style="text-align:right;padding:6px 8px;">退出利得</th>
      <th style="text-align:right;padding:6px 8px;">业绩报酬</th>
      <th style="text-align:right;padding:6px 8px;">总盈亏</th>
      <th style="text-align:right;padding:6px 8px;">累计收益率</th>
    </tr></thead><tbody>`;
  comboRows.forEach((row, ri) => {
    comboHtml += `<tr style="${ri % 2 === 0 ? '' : 'background:var(--row-stripe);'};font-weight:${ri === comboRows.length - 1 ? '700' : '400'};">
      <td style="padding:6px 8px;white-space:nowrap;">${row.label}</td>
      <td style="padding:6px 8px;text-align:right;color:var(--text2);">${row.totalCost.toFixed(2)}</td>
      <td style="padding:6px 8px;text-align:right;color:var(--accent);">${row.totalNewInvest > 0 ? '+' + row.totalNewInvest.toFixed(2) : '--'}</td>
      <td style="padding:6px 8px;text-align:right;">${fmtMoney(row.totalNavPnl)}</td>
      <td style="padding:6px 8px;text-align:right;">${fmtMoney(row.totalDiv)}</td>
      <td style="padding:6px 8px;text-align:right;">${fmtMoney(row.totalExit)}</td>
      <td style="padding:6px 8px;text-align:right;">${row.totalFee > 0 ? fmtMoney(-row.totalFee) : '<span style="color:var(--text3);">--</span>'}</td>
      <td style="padding:6px 8px;text-align:right;font-weight:600;">${fmtMoney(row.totalPnl)}</td>
      <td style="padding:6px 8px;text-align:right;">${fmtRet2(row.weightedReturn)}</td>
    </tr>`;
  });
  comboHtml += '</tbody></table>';
  document.getElementById('period-combo-summary').innerHTML = comboHtml;

  // ---- 渲染各基金明细表格 ----
  let tableHtml = `<div style="padding-top:8px;font-size:13px;font-weight:600;color:var(--text2);">各基金明细</div>`;
  tableHtml += `<div style="overflow-x:auto;"><table style="min-width:1030px;font-size:13px;">
    <thead><tr>
      <th>基金</th><th>周期</th><th style="text-align:right;">累计本金</th><th style="text-align:right;">${periodMode === 'all' ? '累计投入' : '当年新增'}</th><th>净值收益</th><th>分红收益</th><th>退出利得</th><th>业绩报酬</th><th>总收益率</th><th style="text-align:right;">盈亏金额</th><th>复利年化</th><th>单利年化</th>
    </tr></thead><tbody>`;
  fundPeriodData.forEach(fd => {
    const fundPeriods = periods.filter(p => fd.resultMap.has(p));
    fundPeriods.forEach((period, ri) => {
      const r = fd.resultMap.get(period);
      tableHtml += `<tr style="${ri % 2 === 0 ? '' : 'background:var(--border);'}">
        ${ri === 0 ? `<td rowspan="${fundPeriods.length}" style="font-weight:500;vertical-align:middle;max-width:140px;">
          <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${fd.color};margin-right:4px;"></span>${fd.fund.name}
        </td>` : ''}
        <td style="white-space:nowrap;">${r.label}</td>
        <td style="text-align:right;color:var(--text2);">${r.activeCost.toFixed(2)}</td>
        <td style="text-align:right;color:var(--accent);">${r.newInvest > 0 ? '+' + r.newInvest.toFixed(2) : '--'}</td>
        <td>${fmtRet2(r.navReturn)}</td>
        <td>${fmtRet2(r.divReturn)}</td>
        <td>${fmtRet2(r.exitReturn)}</td>
        <td>${r.perfFeeAmount > 0 ? fmtMoney(-r.perfFeeAmount) : '<span style="color:var(--text3);">--</span>'}</td>
        <td style="font-weight:600;">${fmtRet2(r.totalReturn)}</td>
        <td style="text-align:right;font-weight:600;">${fmtMoney(r.pnlAmount)}</td>
        <td>${fmtRet2(r.annualizedCAGR)}</td>
        <td>${fmtRet2(r.annualizedSimple)}</td>
      </tr>`;
    });
  });
  tableHtml += '</tbody></table></div>';
  tableHtml += '<div style="font-size:11px;color:var(--text3);margin-top:6px;line-height:1.7;">* 累计本金=截止该周期所有未退出批次的总投入；当年新增=该周期内建仓的批次投入（「全部历史」模式下该列为累计投入，即全部批次原始申购金额）；净值收益基于单位净值涨跌；分红收益按持仓份额计算；退出利得为期间退出批次的资本利得。<br>* 三列收益率均<b>不扣业绩报酬</b>，三者之和即「总收益率」。金额的核对关系：<b>净值盈亏 + 分红收益 + 退出利得 − 业绩报酬 = 总盈亏</b>（总盈亏与总览页一致，为计提后净额）。<br>* 「全部历史」模式的收益率分母为当前未退出批次成本（若已全部退出则退回原始投入），该模式不计算年化（跨期不一、且含分红与退出利得的复合收益率无统一年化口径）。</div>';
  document.getElementById('period-table-wrap').innerHTML = tableHtml;
}

// ============================================================
// PORTFOLIO SUB-TAB SWITCHING
// ============================================================
function switchPortfolioSubTab(tab) {
  currentPortfolioSubTab = tab;
  document.querySelectorAll('.portfolio-sub-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.portfolioSubtab === tab);
  });
  document.getElementById('portfolio-subtab-build').style.display = tab === 'build' ? '' : 'none';
  document.getElementById('portfolio-subtab-contrib').style.display = tab === 'contrib' ? '' : 'none';
  if (tab === 'build') renderPortfolioSim();
  if (tab === 'contrib') { renderContributionTab(); renderContribution(); }
}

