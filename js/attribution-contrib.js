// ==========================================================
// CONTRIBUTION ANALYSIS (组合贡献分析)
// ----------------------------------------------------------
// 以「持仓基金」为组合基准（等权、共同日期归一化），把 1–3 只候选基金逐一加入，
// 对比加入前后的平均相关性 / 夏普 / 卡玛 / 最大回撤 / 年化，并给出纳入建议。
// 口径与「组合构建」「相关性分析」一致：都用 calcCorrelationMatrix 与累计净值。
// ==========================================================
let contribHeld = new Set();     // 持仓基金（组合基准）id 集合，统一存 String
let contribCandidates = [];      // 候选基金 id 数组（最多 3 只），统一存 String
let contribInitKey = null;       // 默认持仓的初始化标记（客户/池子变化时重置）
let contribCharts = [];          // 本次结果里创建的图表，重算前销毁
const CONTRIB_MAX_CANDIDATES = 3;
const CONTRIB_DEFAULT_CANDIDATES = 3;

function contribPool() {
  const src = (typeof getActiveFunds === 'function')
    ? getActiveFunds()
    : (typeof funds !== 'undefined' && Array.isArray(funds) ? funds : []);
  return src.filter(f => (f.navHistory || []).length >= 10);
}

function contribFindFund(id) {
  const pool = contribPool();
  return pool.find(f => String(f.id) === String(id)) || null;
}

function contribShortName(name, n = 8) {
  return name.length > n ? name.slice(0, n) + '…' : name;
}

// 默认持仓 = 当前客户状态为「持仓中」且市值 > 0 的基金；若少于 2 只则退化为按规模取前 2 只
function contribDefaultHeld(pool) {
  const held = [];
  if (typeof getCustomerStatus === 'function' && typeof calcFund === 'function') {
    pool.forEach(f => {
      if (getCustomerStatus(f) !== 'holding') return;
      const c = calcFund(f, typeof currentCustomerId !== 'undefined' ? currentCustomerId : undefined);
      if (c && (c.totalCost + c.totalFloating) > 0) held.push({ id: String(f.id), mv: c.totalCost + c.totalFloating });
    });
  }
  if (held.length >= 2) return new Set(held.map(x => x.id));
  const bySize = pool.map(f => {
    const c = (typeof calcFund === 'function')
      ? calcFund(f, typeof currentCustomerId !== 'undefined' ? currentCustomerId : undefined)
      : null;
    const mv = c ? (c.totalCost + c.totalFloating) : (f.navHistory || []).length;
    return { id: String(f.id), mv };
  }).sort((a, b) => b.mv - a.mv);
  return new Set(bySize.slice(0, Math.min(2, bySize.length)).map(x => x.id));
}

function renderContributionTab() {
  const heldDiv = document.getElementById('contrib-held-selector');
  const candDiv = document.getElementById('contrib-candidate-selector');
  if (!heldDiv || !candDiv) return;

  if (typeof funds === 'undefined' || !Array.isArray(funds)) {
    heldDiv.innerHTML = '<span class="attr-hint">数据加载中…</span>';
    candDiv.innerHTML = '';
    return;
  }

  const pool = contribPool();
  const inScope = new Set(pool.map(f => String(f.id)));
  [...contribHeld].forEach(id => { if (!inScope.has(String(id))) contribHeld.delete(id); });
  contribCandidates = contribCandidates.filter(id => inScope.has(String(id)));

  // 首次进入（或切换客户后）默认选中当前持仓
  const initKey = String(typeof currentCustomerId !== 'undefined' ? currentCustomerId : '') + '|' + pool.length;
  if (contribInitKey !== initKey && contribHeld.size === 0) {
    contribHeld = contribDefaultHeld(pool);
    contribInitKey = initKey;
  }

  if (pool.length === 0) {
    heldDiv.innerHTML = '<span class="attr-hint">暂无净值数据 ≥10 条的基金</span>';
    candDiv.innerHTML = '';
    const cnt = document.getElementById('contrib-held-count');
    if (cnt) cnt.textContent = '';
    return;
  }

  const chipHtml = (f, i, sel, attr) => {
    const color = CORR_COLORS[i % CORR_COLORS.length];
    return `<span class="corr-chip ${sel ? 'selected' : ''}" ${attr}="${f.id}" title="${f.name}"
      style="${sel ? `background:${color};border-color:${color};color:#fff;` : ''}">${contribShortName(f.name)}</span>`;
  };

  heldDiv.innerHTML = pool.map((f, i) => chipHtml(f, i, contribHeld.has(String(f.id)), 'data-contrib-held')).join('');
  candDiv.innerHTML = pool.map((f, i) => chipHtml(f, i, contribCandidates.includes(String(f.id)), 'data-contrib-cand')).join('');

  const cnt = document.getElementById('contrib-held-count');
  if (cnt) cnt.textContent = `已选 ${contribHeld.size} / ${pool.length} 只`;

  heldDiv.querySelectorAll('.corr-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const id = String(chip.dataset.contribHeld);
      if (contribHeld.has(id)) contribHeld.delete(id); else contribHeld.add(id);
      contribInitKey = initKey; // 用户已有手动操作，不再自动重置
      contribResetResult();
      renderContributionTab();
    });
  });

  candDiv.querySelectorAll('.corr-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const id = String(chip.dataset.contribCand);
      const idx = contribCandidates.indexOf(id);
      if (idx >= 0) {
        contribCandidates.splice(idx, 1);
      } else {
        if (contribCandidates.length >= CONTRIB_MAX_CANDIDATES) {
          uiAlert(`最多选择 ${CONTRIB_MAX_CANDIDATES} 只候选基金，请先取消一只再选`);
          return;
        }
        if (contribHeld.has(id)) {
          uiAlert('该基金已在「持仓基金」基准中，不能再作为候选');
          return;
        }
        contribCandidates.push(id);
      }
      contribResetResult();
      renderContributionTab();
    });
  });
}

function contribResetResult() {
  const res = document.getElementById('contrib-result');
  const ph = document.getElementById('contrib-placeholder');
  if (res) res.style.display = 'none';
  if (ph) ph.style.display = '';
  contribDestroyCharts();
}

function contribDestroyCharts() {
  contribCharts.forEach(c => { try { c.destroy(); } catch (e) { /* ignore */ } });
  contribCharts = [];
}

// ---------- 计算辅助 ----------

// 一组基金的平均两两 |相关性|
function calcAvgCorrelation(fundIds) {
  const uniq = [...new Set(fundIds.map(String))];
  if (uniq.length < 2) return null;
  const result = calcCorrelationMatrix(new Set(uniq));
  if (!result) return null;
  const keys = Object.keys(result.corr);
  const vals = [];
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const v = result.corr[keys[i]][keys[j]];
      if (v !== null && v !== undefined) vals.push(Math.abs(v));
    }
  }
  if (vals.length === 0) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function contribNavMap(f) {
  const m = {};
  (f.navHistory || []).forEach(n => {
    const v = Number(n.cumNav != null ? n.cumNav : n.nav);
    if (isFinite(v) && v > 0) m[n.date] = v;
  });
  return m;
}

// 等权组合归一化净值序列；restrictDates 传入时只在给定日期上计算（用于「加入前」对齐到「加入后」的区间）
function calcPortfolioNAV(fundIds, restrictDates = null) {
  const fl = fundIds.map(contribFindFund).filter(Boolean);
  if (!fl.length) return [];
  const maps = fl.map(contribNavMap);
  let dates;
  if (restrictDates && restrictDates.length) {
    dates = restrictDates.filter(d => maps.every(m => m[d] !== undefined));
  } else {
    const sets = maps.map(m => new Set(Object.keys(m)));
    dates = [...sets[0]].filter(d => sets.every(s => s.has(d))).sort();
  }
  if (dates.length < 2) return [];
  const base = maps.map(m => m[dates[0]]);
  if (base.some(b => !(b > 0))) return [];
  return dates.map(d => {
    let sum = 0;
    maps.forEach((m, i) => { sum += m[d] / base[i]; });
    return { date: d, nav: sum / maps.length };
  });
}

function calcMaxDrawdown(navSeries) {
  let peak = navSeries[0] || 0;
  let maxDD = 0;
  for (const v of navSeries) {
    if (v > peak) peak = v;
    if (peak > 0) {
      const dd = (peak - v) / peak;
      if (dd > maxDD) maxDD = dd;
    }
  }
  return maxDD;
}

// 净值序列 → 绩效指标（均为百分数，回撤为正数幅度）
function contribStats(series) {
  if (!series || series.length < 2) return null;
  const first = series[0], last = series[series.length - 1];
  const total = (last.nav / first.nav - 1) * 100;
  const days = Math.max(1, (new Date(last.date) - new Date(first.date)) / 86400000);
  const ann = total > -100 ? (Math.pow(1 + total / 100, 365 / days) - 1) * 100 : null;
  const rets = [];
  for (let i = 1; i < series.length; i++) {
    const p = series[i - 1].nav;
    if (p > 0) rets.push(series[i].nav / p - 1);
  }
  let sharpe = null, vol = null;
  if (rets.length >= 2) {
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const std = Math.sqrt(rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1));
    vol = std * Math.sqrt(252) * 100;
    sharpe = std > 0 ? mean / std * Math.sqrt(252) : null;
  }
  const maxDD = calcMaxDrawdown(series.map(p => p.nav)) * 100;
  const calmar = (ann != null && maxDD > 0) ? ann / maxDD : null;
  return { total, ann, maxDD, sharpe, vol, calmar, days, start: first.date, end: last.date };
}

function contribCorrLookup(result, idA, idB) {
  if (!result || !result.corr) return null;
  const find = id => {
    const k = Object.keys(result.corr).find(x => String(x) === String(id));
    return k === undefined ? null : result.corr[k];
  };
  const row = find(idA);
  if (!row) return null;
  const k2 = Object.keys(row).find(x => String(x) === String(idB));
  return k2 === undefined ? null : row[k2];
}

// ---------- 渲染 ----------

function renderContribution() {
  const btn = document.getElementById('contrib-analyze-btn');
  if (!btn) return;
  btn.onclick = () => {
    const heldIds = [...contribHeld].map(String);
    const candIds = contribCandidates.map(String);
    if (heldIds.length < 2) { uiAlert('请至少选择 2 只持仓基金作为组合基准'); return; }
    if (candIds.length < 1) { uiAlert('请至少选择 1 只候选基金'); return; }

    const cardsHost = document.getElementById('contrib-cards');
    if (!cardsHost) return;
    contribDestroyCharts();

    // 原组合（加入前）平均相关
    const avgCorrBefore = calcAvgCorrelation(heldIds);
    const allMatrix = calcCorrelationMatrix(new Set([...heldIds, ...candIds]));

    const heldRows = heldIds.map(id => ({ id, fund: contribFindFund(id) })).filter(r => r.fund);

    // 分数配色：正相关红 / 负相关绿（与热力图一致）
    const corrColor = v => v == null ? 'var(--text3)' : (v > 0 ? 'var(--red)' : 'var(--green)');

    const cards = candIds.map((candId, ci) => {
      const candFund = contribFindFund(candId);
      const candName = candFund ? candFund.name : candId;

      // 相关性：候选与各持仓
      const corrPairs = heldRows.map(h => ({ id: h.id, name: h.fund.name, r: contribCorrLookup(allMatrix, h.id, candId) }));
      const validCorrs = corrPairs.filter(p => p.r !== null && p.r !== undefined);
      const avgWithHeld = validCorrs.length ? validCorrs.reduce((s, p) => s + p.r, 0) / validCorrs.length : null;

      // 组合区间：以「加入后」的共同日期为准，「加入前」对齐到同一区间
      const navAfter = calcPortfolioNAV([...heldIds, candId]);
      const afterDates = navAfter.map(p => p.date);
      const navBefore = calcPortfolioNAV(heldIds, afterDates);
      const navCand = calcPortfolioNAV([candId], afterDates.length ? afterDates : null);

      const sBefore = contribStats(navBefore);
      const sAfter = contribStats(navAfter);
      const sCand = contribStats(navCand.length >= 2 ? navCand : calcPortfolioNAV([candId]));

      const corrAfter = calcAvgCorrelation([...heldIds, candId]);
      const corrDelta = (avgCorrBefore != null && corrAfter != null) ? corrAfter - avgCorrBefore : null;
      const sharpeDelta = (sBefore && sAfter && sBefore.sharpe != null && sAfter.sharpe != null) ? sAfter.sharpe - sBefore.sharpe : null;
      const calmarDelta = (sBefore && sAfter && sBefore.calmar != null && sAfter.calmar != null) ? sAfter.calmar - sBefore.calmar : null;
      const ddDelta = (sBefore && sAfter) ? sAfter.maxDD - sBefore.maxDD : null; // 正=回撤加深（变差）
      const annDelta = (sBefore && sAfter && sBefore.ann != null && sAfter.ann != null) ? sAfter.ann - sBefore.ann : null;

      // 结论：数「改善 / 恶化」项
      let plus = 0, minus = 0;
      if (sharpeDelta != null) { if (sharpeDelta > 0.05) plus++; else if (sharpeDelta < -0.05) minus++; }
      if (calmarDelta != null) { if (calmarDelta > 0.05) plus++; else if (calmarDelta < -0.05) minus++; }
      if (ddDelta != null) { if (ddDelta < -0.5) plus++; else if (ddDelta > 0.5) minus++; }
      if (corrDelta != null) { if (corrDelta < -0.02) plus++; else if (corrDelta > 0.05) minus++; }
      let verdictCls = 'verdict-mid', verdict = '中性 · 需权衡';
      let verdictWhy = '加入后风险调整收益与回撤变化不明显';
      if (plus >= 2 && minus <= 0) {
        verdictCls = 'verdict-good'; verdict = '建议纳入';
        verdictWhy = '加入后风险调整收益 / 回撤 / 分散度整体改善';
      } else if (minus >= 2 || (minus >= 1 && plus === 0)) {
        verdictCls = 'verdict-bad'; verdict = '不建议纳入';
        verdictWhy = '加入后组合风险调整收益或回撤变差，且没有明显补偿';
      }

      const fmtN = (v, d = 2) => (v == null || !isFinite(v)) ? '--' : v.toFixed(d);
      const signed = (v, d = 2) => (v == null || !isFinite(v)) ? '--' : ((v >= 0 ? '+' : '') + v.toFixed(d));
      const deltaCls = (v, goodWhen) => {
        if (v == null || !isFinite(v)) return '';
        const good = goodWhen === 'up' ? v > 0 : v < 0;
        return good ? 'color:var(--green);' : (Math.abs(v) > 1e-9 ? 'color:var(--red);' : '');
      };

      const kpis = `
        <div class="contrib-kpis">
          <div class="stat-card">
            <div class="stat-label">平均相关性</div>
            <div class="stat-value" style="font-size:22px;">${fmtN(avgWithHeld, 3)}<span style="font-size:13px;color:var(--text3);font-weight:400;"> 候选 vs 持仓</span></div>
            <div class="stat-sub">组合整体：${fmtN(avgCorrBefore, 3)} → ${fmtN(corrAfter, 3)} <span style="${deltaCls(corrDelta, 'down')}">${signed(corrDelta, 3)}</span></div>
          </div>
          <div class="stat-card">
            <div class="stat-label">夏普比率</div>
            <div class="stat-value" style="font-size:22px;">${fmtN(sBefore && sBefore.sharpe)} → ${fmtN(sAfter && sAfter.sharpe)}</div>
            <div class="stat-sub">变化 <span style="${deltaCls(sharpeDelta, 'up')}">${signed(sharpeDelta)}</span></div>
          </div>
          <div class="stat-card">
            <div class="stat-label">最大回撤</div>
            <div class="stat-value" style="font-size:22px;">${fmtN(sBefore && sBefore.maxDD, 1)}% → ${fmtN(sAfter && sAfter.maxDD, 1)}%</div>
            <div class="stat-sub">变化 <span style="${deltaCls(ddDelta, 'down')}">${signed(ddDelta, 1)} pp</span>（负 = 回撤变浅）</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">年化收益</div>
            <div class="stat-value" style="font-size:22px;">${fmtN(sBefore && sBefore.ann, 1)}% → ${fmtN(sAfter && sAfter.ann, 1)}%</div>
            <div class="stat-sub">变化 <span style="${deltaCls(annDelta, 'up')}">${signed(annDelta, 1)} pp</span></div>
          </div>
        </div>`;

      const corrList = corrPairs.length ? corrPairs.map(p => {
        const v = p.r;
        const hi = v != null && Math.abs(v) > 0.7 ? '<span style="color:var(--orange);font-size:11px;margin-left:6px;">高相关</span>' : '';
        return `<div class="corr-rank-item">
          <span class="corr-rank-name" title="${p.name}">${p.name}</span>
          <span class="corr-rank-val" style="color:${corrColor(v)};">${v == null ? '--' : v.toFixed(3)}</span>${hi}
        </div>`;
      }).join('') : '<div class="attr-hint">无持仓基金</div>';

      const tr = (label, a, b, c, bCls, bGood) => `
        <tr>
          <td style="padding:6px 8px;color:var(--text2);text-align:left;">${label}</td>
          <td style="padding:6px 8px;text-align:right;">${a}</td>
          <td style="padding:6px 8px;text-align:right;font-weight:600;${bCls || ''}">${b}</td>
          <td style="padding:6px 8px;text-align:right;color:var(--text3);">${c}</td>
        </tr>`;
      const perfTable = `
        <table style="width:100%;font-size:12px;border-collapse:collapse;">
          <thead>
            <tr style="color:var(--text3);font-size:12px;border-bottom:1px solid var(--border);">
              <th style="text-align:left;padding:6px 8px;font-weight:600;">指标</th>
              <th style="text-align:right;padding:6px 8px;font-weight:600;">原组合</th>
              <th style="text-align:right;padding:6px 8px;font-weight:600;">+ 候选</th>
              <th style="text-align:right;padding:6px 8px;font-weight:600;">候选独立</th>
            </tr>
          </thead>
          <tbody>
            ${tr('区间收益', (sBefore ? sBefore.total.toFixed(1) : '--') + '%', (sAfter ? sAfter.total.toFixed(1) : '--') + '%', (sCand ? sCand.total.toFixed(1) : '--') + '%', deltaCls(annDelta, 'up'))}
            ${tr('年化收益', (sBefore && sBefore.ann != null ? sBefore.ann.toFixed(1) : '--') + '%', (sAfter && sAfter.ann != null ? sAfter.ann.toFixed(1) : '--') + '%', (sCand && sCand.ann != null ? sCand.ann.toFixed(1) : '--') + '%')}
            ${tr('夏普比率', fmtN(sBefore && sBefore.sharpe), fmtN(sAfter && sAfter.sharpe), fmtN(sCand && sCand.sharpe), deltaCls(sharpeDelta, 'up'))}
            ${tr('卡玛比率', fmtN(sBefore && sBefore.calmar), fmtN(sAfter && sAfter.calmar), fmtN(sCand && sCand.calmar), deltaCls(calmarDelta, 'up'))}
            ${tr('最大回撤', (sBefore ? sBefore.maxDD.toFixed(1) : '--') + '%', (sAfter ? sAfter.maxDD.toFixed(1) : '--') + '%', (sCand ? sCand.maxDD.toFixed(1) : '--') + '%', deltaCls(ddDelta, 'down'))}
            ${tr('年化波动', (sBefore && sBefore.vol != null ? sBefore.vol.toFixed(1) : '--') + '%', (sAfter && sAfter.vol != null ? sAfter.vol.toFixed(1) : '--') + '%', (sCand && sCand.vol != null ? sCand.vol.toFixed(1) : '--') + '%')}
          </tbody>
        </table>`;

      const warnBasis = (candFund && (candFund.navHistory || []).some(n => n.cumNav == null)) || heldRows.some(h => (h.fund.navHistory || []).some(n => n.cumNav == null))
        ? '<div class="attr-hint" style="margin-top:6px;color:var(--yellow);">提示：所选基金有部分净值点缺少累计净值，已按单位净值补齐，分红日附近可能产生假跌。</div>' : '';

      return `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-header">
          <div class="card-title" style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;">
            候选：${candName}<span class="contrib-verdict ${verdictCls}">${verdict}</span>
          </div>
          <div class="attr-hint">${verdictWhy}</div>
        </div>
        <div style="padding:0 16px 16px;">
          ${kpis}
          <div class="attr-grid-2" style="margin-bottom:14px;">
            <div>
              <div class="attr-tb-label" style="margin-bottom:2px;">与各持仓基金相关性（r）</div>
              ${corrList}
            </div>
            <div>
              <div class="attr-tb-label" style="margin-bottom:6px;">绩效对比（等权 · 同区间）</div>
              ${perfTable}
            </div>
          </div>
          <div style="font-weight:600;font-size:13px;color:var(--text2);margin-bottom:6px;">组合净值对比（起点 = 1）</div>
          <div class="chart-container" style="height:220px;"><canvas id="contrib-chart-${ci}"></canvas></div>
          <div class="attr-hint" style="margin-top:8px;">
            组合为等权、共同日期归一化；「原组合」已对齐到与「+ 候选」相同的区间，可直接比较。候选独立 = 该基金在区间内按自身净值归一化。
          </div>
          ${warnBasis}
        </div>
      </div>`;
    }).join('');

    cardsHost.innerHTML = cards;
    document.getElementById('contrib-result').style.display = '';
    document.getElementById('contrib-placeholder').style.display = 'none';

    // 画图
    candIds.forEach((candId, ci) => {
      const canvas = document.getElementById(`contrib-chart-${ci}`);
      if (!canvas) return;
      const candFund = contribFindFund(candId);
      const navAfter = calcPortfolioNAV([...heldIds, candId]);
      const dates = navAfter.map(p => p.date);
      const navBefore = calcPortfolioNAV(heldIds, dates);
      const navCand = calcPortfolioNAV([candId], dates.length ? dates : null);
      const mapSeries = (series) => {
        const m = {};
        series.forEach(p => { m[p.date] = p.nav; });
        return dates.map(d => m[d] !== undefined ? Number(m[d].toFixed(4)) : null);
      };
      const chart = new Chart(canvas, {
        type: 'line',
        data: {
          labels: dates,
          datasets: [
            {
              label: '原组合',
              data: mapSeries(navBefore),
              borderColor: cv('--accent'),
              backgroundColor: cv('--accent') + '18',
              fill: true, tension: 0.2, pointRadius: 0, pointHoverRadius: 3, borderWidth: 1.6,
            },
            {
              label: '+ 候选',
              data: navAfter.map(p => Number(p.nav.toFixed(4))),
              borderColor: cv('--red'),
              backgroundColor: 'transparent',
              fill: false, tension: 0.2, pointRadius: 0, pointHoverRadius: 3, borderWidth: 1.8,
            },
            {
              label: (candFund ? contribShortName(candFund.name, 10) : '候选') + ' 独立',
              data: mapSeries(navCand),
              borderColor: cv('--text3'),
              borderDash: [5, 4],
              backgroundColor: 'transparent',
              fill: false, tension: 0.2, pointRadius: 0, pointHoverRadius: 3, borderWidth: 1.4,
            },
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'top', align: 'end', labels: { boxWidth: 12, font: { size: 11 }, color: cv('--text2') } },
            tooltip: { ...chartBase().tooltip },
          },
          scales: {
            x: { ticks: { color: cv('--text3'), maxTicksLimit: 8, font: { size: 11 }, maxRotation: 0 }, grid: { display: false } },
            y: { ticks: { color: cv('--text3'), font: { size: 11 }, callback: v => Number(v).toFixed(3) }, grid: { color: cv('--border') } },
          }
        }
      });
      contribCharts.push(chart);
    });
  };
}
