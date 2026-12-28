// ============================================================
// NAVIGATION
// ============================================================
// icon 为 UI_ICONS 的键，由 setPageIcon 渲染成 SVG
const pageConfig = {
  'overview':    { icon: 'grid',     title: '总览',      sub: '投资数据一站式总览' },
  'pe-fund':     { icon: 'landmark', title: '基金',      sub: '全生命周期管理' },
  'stock':       { icon: 'trending', title: '股票',      sub: '股票池 / 持仓 / 卖出复盘' },
  'futures':     { icon: 'box',      title: '期货',      sub: '品种 / 持仓 / 平仓复盘' },
  'news':        { icon: 'newspaper',title: '研报资讯',  sub: '研报与公众号资讯收集分析' },
  'attribution': { icon: 'target',   title: '归因分析',  sub: '多维度收益归因' },
  'calendar':    { icon: 'calendar', title: '投资日历',  sub: '重要事件提醒' },
  'vote':        { icon: 'users',    title: '大师投票席',sub: '基于真实投资框架的决策模拟' },
  'knowledge':   { icon: 'book',     title: '个人知识库',sub: '个人投资知识管理体系' },
};

let currentPage = 'overview';
let currentPETab = 'holding';

function switchPage(pageId) {
  // 未知 pageId 直接返回：原来会在 querySelector/getElementById 返回 null 后 .classList 崩掉
  if (!pageConfig[pageId]) { console.warn('[switchPage] 未知页面：' + pageId); return; }
  // 切换页面时关闭所有弹窗
  document.querySelectorAll('.modal-overlay.open').forEach(el => el.classList.remove('open'));

  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  const navEl = document.querySelector(`.nav-item[data-page="${pageId}"]`);
  if (navEl) navEl.classList.add('active');
  document.querySelectorAll('.page').forEach(el => el.classList.remove('active'));
  const pageEl = document.getElementById('page-' + pageId);
  if (!pageEl) { console.warn('[switchPage] 缺少容器 page-' + pageId); return; }
  pageEl.classList.add('active');
  const cfg = pageConfig[pageId];
  setPageIcon(cfg.icon, 17);
  document.getElementById('page-title').textContent = cfg.title;
  document.getElementById('page-sub').textContent = cfg.sub;
  currentPage = pageId;

  // 控制「新增」按钮显示
  const addBtn = document.getElementById('btn-add-main');
  if (pageId === 'pe-fund' || pageId === 'stock' || pageId === 'futures') {
    addBtn.style.display = '';
    addBtn.textContent = '＋ 新增';
  } else if (pageId === 'news') {
    addBtn.style.display = '';
    addBtn.textContent = '＋ 录入文章';
  } else if (pageId === 'knowledge') {
    addBtn.style.display = '';
    addBtn.textContent = '＋ 新增知识';
  } else {
    addBtn.style.display = 'none';
  }

  // 控制「批量录入净值」按钮显示
  const batchNavBtn = document.getElementById('btn-batch-nav');
  if (batchNavBtn) batchNavBtn.style.display = pageId === 'pe-fund' ? '' : 'none';

  if (pageId === 'overview') renderDashboard();
  if (pageId === 'pe-fund') renderPEFund();
  if (pageId === 'stock') renderStockList();
  if (pageId === 'futures') renderFuturesList();
  if (pageId === 'news') initNewsPage();
  if (pageId === 'attribution') renderAttribution();
  if (pageId === 'calendar') renderCalendar();
  if (pageId === 'vote') { renderVoteCardsPending(); }
  if (pageId === 'knowledge') { initKnowledgePage(); renderKnowledgePage(); }
}

// ============================================================
// OVERVIEW DASHBOARD
// ============================================================

// ===== 净值走势区间切换 + 区间收益（金额 + Modified Dietz 资金加权收益率）=====
const DASH_NAV_RANGES = [
  { key: 'ytd', label: '今年以来' },
  { key: '1m',  label: '近1月' },
  { key: '3m',  label: '近3月' },
  { key: '6m',  label: '近6月' },
  { key: '1y',  label: '近1年' },
  { key: 'all', label: '全部' },
];
let dashNavRange = 'ytd';
// 区间收益率的算法：dietz = Modified Dietz 资金加权（默认）｜simple = 不加权（收益 ÷ 期初资产）
const DASH_NAV_WEIGHT_KEY = 'dash_nav_weight';
let dashNavWeight = 'dietz';
try {
  const savedW = localStorage.getItem(DASH_NAV_WEIGHT_KEY);
  if (savedW === 'dietz' || savedW === 'simple') dashNavWeight = savedW;
} catch (e) { /* localStorage 不可用时用默认值 */ }

function localDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 区间起止都用本地日期（toISOString 取的是 UTC，北京时间 0~8 点会掉一天）
function dashRangeBounds(key) {
  const now = new Date();
  const end = localDateStr(now);
  let start;
  if (key === 'ytd') {
    start = `${now.getFullYear()}-01-01`;
  } else if (key === 'all') {
    let min = null;
    getActiveFunds().forEach(f => (f.navHistory || []).forEach(p => {
      if (p.date && (!min || p.date < min)) min = p.date;
    }));
    start = min || end;
  } else {
    const months = { '1m': 1, '3m': 3, '6m': 6, '1y': 12 }[key] || 12;
    // 先落到目标月 1 号再取当月最后一天，避免 3-31 减 1 个月溢出成 3-03
    const d = new Date(now.getFullYear(), now.getMonth() - months, 1);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(now.getDate(), lastDay));
    start = localDateStr(d);
  }
  return { start, end };
}

function setDashNavRange(key) {
  if (!DASH_NAV_RANGES.some(r => r.key === key)) return;
  dashNavRange = key;
  renderDashboard();
}

function setDashNavWeight(w) {
  dashNavWeight = w === 'simple' ? 'simple' : 'dietz';
  try { localStorage.setItem(DASH_NAV_WEIGHT_KEY, dashNavWeight); } catch (e) { /* 忽略 */ }
  renderDashboard();
}

// ===== 首页「市场快照」条 + 组合 vs 沪深300 =====
// 数据来自随应用打包的快照（window.BENCH_PRESET_DATA，bench-index.js 空闲时预取）：
// items = A 股宽基（也是基准库的数据源）、market = 黄金/原油/纳指；strip 决定首页展示哪 5 个、什么顺序。
// 是「截至某日的日线收盘」，不是实时行情；各品种最新收盘日本来就不同（A 股 vs 美股/期货），
// 所以每格自己标注日期，界面也必须写明「非实时」。
let _mktSnapCache = null;
function mktSnapshot() {
  const data = window.BENCH_PRESET_DATA;
  if (!data) return null;
  if (_mktSnapCache && _mktSnapCache.data === data) return _mktSnapCache.snap;
  const all = [].concat(Array.isArray(data.items) ? data.items : [], Array.isArray(data.market) ? data.market : []);
  const byId = new Map();
  all.forEach(it => {
    const points = String(it.points || '').split('|').map(seg => {
      const i = seg.indexOf(',');
      if (i < 0) return null;
      const nav = Number(seg.slice(i + 1));
      return isFinite(nav) && nav > 0 ? { date: seg.slice(0, i), nav } : null;
    }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
    if (points.length >= 2) byId.set(it.id, { id: it.id, name: it.name, code: it.code || '', unit: it.unit || '', note: it.note || '', points });
  });
  // 没写 strip 的老快照：退回展示全部 items（即原来 4 个宽基）
  const order = Array.isArray(data.strip) && data.strip.length ? data.strip : all.map(x => x.id);
  const items = order.map(id => byId.get(id)).filter(Boolean);
  const snap = { asOf: data.updated || '', items, byId };
  _mktSnapCache = { data, snap };
  return snap;
}

// 快照没就绪时拉一次，就绪后重渲染首页（只在概览页重渲染；失败不重试、不循环）
let _mktLoading = false;
function ensureMktSnapshot() {
  if (window.BENCH_PRESET_DATA || _mktLoading || typeof loadPresetBenchScript !== 'function') return;
  _mktLoading = true;
  loadPresetBenchScript()
    .then(() => { _mktLoading = false; if (window.BENCH_PRESET_DATA && currentPage === 'overview') renderDashboard(); })
    .catch(() => { _mktLoading = false; });
}

// 区间涨跌（两端都取 ≤ 指定日的最近收盘；起止同一天说明没有可用数据，返回 null）
function benchRangeChange(points, from, to) {
  let a = null, b = null;
  for (const p of points) {
    if (p.date <= from) a = p;
    if (p.date <= to) b = p;
  }
  if (!a || !b || a.date === b.date) return null;
  return { rate: b.nav / a.nav - 1, from: a.date, to: b.date };
}

function fmtSignedPct(rate) {
  if (rate == null || !isFinite(rate)) return '--';
  return (rate >= 0 ? '+' : '') + (rate * 100).toFixed(2) + '%';
}
// 涨红跌绿（A 股惯例），平盘/缺值走中性色
function pctColor(rate) {
  if (rate == null || !isFinite(rate) || rate === 0) return 'var(--text3)';
  return rate > 0 ? 'var(--red)' : 'var(--green)';
}

// 日期字符串往前/后推 N 个月；目标月没有该日（如 3-31 减 1 月）就落到当月最后一天
function shiftMonths(dateStr, months) {
  const parts = String(dateStr).split('-').map(Number);
  const d = new Date(parts[0], parts[1] - 1 + months, 1);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(parts[2], lastDay));
  return localDateStr(d);
}

function mktStripHtml() {
  const snap = mktSnapshot();
  if (!snap) {
    ensureMktSnapshot();
    return `<div class="mkt-strip mkt-strip-empty" id="mkt-strip"><span class="mkt-strip-meta">市场快照加载中…（日线收盘，非实时）</span></div>`;
  }
  const cells = snap.items.map(it => {
    const pts = it.points;
    const last = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    const day = prev.nav > 0 ? last.nav / prev.nav - 1 : null;
    // 区间锚在「该品种自己的最新收盘日」而不是今天：美股/期货最新收盘日比 A 股早，
    // 用今天当锚会把窗口整体后移、算出和快照日不匹配的区间
    const m1From = shiftMonths(last.date, -1);
    const ytdFrom = `${Number(last.date.slice(0, 4)) - 1}-12-31`;
    const m1 = benchRangeChange(pts, m1From, last.date);
    const ytd = benchRangeChange(pts, ytdFrom, last.date);
    const px = last.nav.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const tip = `${it.name}${it.code ? ' ' + it.code : ''}\n最新 ${last.date} 收盘 ${px}${it.unit ? ' ' + it.unit : ''}（前一交易日 ${prev.date}）\n`
      + (it.note ? `${it.note}\n` : '')
      + `近1月：自 ${m1 ? m1.from : m1From} 收盘起算\n今年以来：自 ${ytd ? ytd.from : ytdFrom} 收盘起算\n`
      + `日线收盘快照，非实时行情`;
    return `<div class="mkt-item" title="${tip}">
      <div class="mkt-item-top"><span class="mkt-item-name">${it.name}</span><span class="mkt-item-code">${it.code ? it.code + ' · ' : ''}${last.date.slice(5)}</span></div>
      <div class="mkt-item-main">
        <span class="mkt-item-px">${px}</span>${it.unit ? `<span class="mkt-item-unit">${it.unit}</span>` : ''}
        <span class="mkt-item-chg" style="color:${pctColor(day)};">${fmtSignedPct(day)}</span>
      </div>
      <div class="mkt-item-sub">
        <span>近1月 <b style="color:${pctColor(m1 && m1.rate)};">${m1 ? fmtSignedPct(m1.rate) : '--'}</b></span>
        <span>今年以来 <b style="color:${pctColor(ytd && ytd.rate)};">${ytd ? fmtSignedPct(ytd.rate) : '--'}</b></span>
      </div>
    </div>`;
  }).join('');
  return `<div class="mkt-strip" id="mkt-strip">
    <div class="mkt-strip-head">
      <span class="mkt-strip-title">市场快照</span>
      <span class="mkt-strip-meta">快照日 ${snap.asOf} · 格内为各品种最新收盘日 · 非实时</span>
    </div>
    <div class="mkt-strip-items">${cells}</div>
  </div>`;
}

// 对比用的沪深300：本地基准库里若有（用户可能自己更新过），和内置快照比，取末端日期更新的那个
function dashBench300() {
  let local = null;
  try { if (typeof getBenchIndex === 'function') local = getBenchIndex('idx_1_000300'); } catch (e) { local = null; }
  const snap = mktSnapshot();
  const preset = snap ? (snap.byId.get('idx_1_000300') || [...snap.byId.values()].find(x => x.code === '000300')) : null;
  const lPts = local && Array.isArray(local.points) ? local.points : null;
  if (lPts && lPts.length >= 2) {
    const lLast = String(lPts[lPts.length - 1].date || '');
    const pLast = preset ? preset.points[preset.points.length - 1].date : '';
    if (!preset || lLast >= pLast) return { name: local.name || '沪深300', points: lPts };
  }
  return preset ? { name: preset.name, points: preset.points } : null;
}

function dashNavBenchHtml(r) {
  const live = r.beginAssets > 0 || r.endAssets > 0 || r.inflow > 0 || r.outflow > 0;
  if (!live) return '';
  const bench = dashBench300();
  if (!bench) {
    ensureMktSnapshot();
    return `<div class="dash-nav-bench" id="dash-nav-bench"><span class="dash-nav-bench-meta">同期基准加载中…</span></div>`;
  }
  // 基准末日对齐组合「净值末日」（各基金停更日不同，取最晚的那天），
  // 否则市场多走的几周会把同期涨跌算进来、把超额抬高
  const to = r.asOfMax || r.end;
  const chg = benchRangeChange(bench.points, r.start, to);
  if (!chg) {
    return `<div class="dash-nav-bench" id="dash-nav-bench"><span class="dash-nav-bench-meta">${bench.name} 快照在该区间内无可用收盘（数据自 ${bench.points[0].date} 起）</span></div>`;
  }
  const weighted = dashNavWeight !== 'simple';
  const denom = weighted ? r.denom : r.beginAssets;
  const portRate = denom > 0 ? r.gain / denom : null;
  const excess = portRate == null ? null : portRate - chg.rate;
  const tip = `组合收益率按上方当前口径（${weighted ? '资金加权 Modified Dietz' : '不加权'}），仅基金\n`
    + `${bench.name}：价格指数，取 ≤ 区间起点（${r.start}）与 ≤ ${chg.to} 的最近收盘，即 ${chg.from} → ${chg.to}\n`
    + `基准末日对齐组合净值末日 ${to}（有基金停更时，最近净值只到更早的日期）\n`
    + `超额 = 组合收益率 − ${bench.name} 同期涨幅（百分点）`;
  return `<div class="dash-nav-bench" id="dash-nav-bench" title="${tip}">
    <span class="dash-nav-bench-label">同期${bench.name}</span>
    <span class="dash-nav-bench-val" style="color:${pctColor(chg.rate)};">${fmtSignedPct(chg.rate)}</span>
    <span class="dash-nav-bench-ex">超额 <b style="color:${pctColor(excess)};">${excess == null ? '--' : fmtSignedPct(excess)}</b></span>
    <span class="dash-nav-bench-meta">${chg.from} → ${chg.to} · 价格指数</span>
  </div>`;
}

/**
 * 区间收益（仅基金）：金额口径 + Modified Dietz 资金加权收益率
 *   收益   = 期末市值 − 期初市值 + 期间出金 − 期间入金 + 期间分红
 *   收益率 = 收益 ÷ [期初资产 + Σ(每笔现金流 × 剩余天数 / 总天数)]
 * - 市值按「份额 × 单位净值」；分红是现金落袋、净值已除权，所以要单独加回。
 * - 股票/期货没有历史价格序列，算不出期初市值，不参与。
 * - 未计业绩报酬（与 calcFund 的「净收益」差这一项）。
 */
function calcFundPeriodReturn(start, end) {
  const endD = new Date(end);
  const totalDays = Math.max(1, Math.round((endD - new Date(start)) / 86400000));
  // Modified Dietz 权重：现金流发生日距期末的剩余天数占比（越早流入/越晚流出，权重越大）
  const weight = (date) => {
    const daysLeft = (endD - new Date(date)) / 86400000;
    if (!isFinite(daysLeft)) return 0;
    return Math.min(1, Math.max(0, daysLeft / totalDays));
  };

  let eq0 = 0, eq1 = 0, inflow = 0, outflow = 0, div = 0, wflow = 0;
  let asOfMin = null, asOfMax = null;

  getActiveFunds().forEach(fund => {
    const navs = (fund.navHistory || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (!navs.length) return;
    const navAt = (date) => { let hit = null; for (const p of navs) { if (p.date <= date) hit = p; else break; } return hit; };
    const n1 = navAt(end);
    if (!n1) return; // 净值序列还没覆盖到区间末，无法估值
    const n0 = navAt(start);

    // 与 calcFund 同口径：按账套逐个展开（全部客户视图下合并各客户账套；新结构基金顶层 batches 为空）
    const hasAccounts = !!(fund.customers && Object.keys(fund.customers).length > 0);
    let ledgers;
    if (currentCustomerId) {
      ledgers = [fund.customers?.[currentCustomerId] || (hasAccounts ? { batches: [] } : fund)];
    } else {
      ledgers = hasAccounts ? Object.values(fund.customers) : [fund];
    }
    const dividends = fund.dividends || [];
    let fundEq0 = 0, fundEq1 = 0, sharesAtEnd = 0;

    ledgers.forEach(cd => {
      const batches = cd.batches || [];
      const origQty = b => (Number(b.amount) || 0) / (Number(b.costNav) || 1);
      const isExitedBatch = b => b.exitNav != null && b.exitNav !== '';
      // 已退出份额：部分退出写 exitShares；整笔退出（有 exitNav 但没写 exitShares）就是全部原始份额
      const exitQty = b => (Number(b.exitShares) || 0) || (isExitedBatch(b) ? origQty(b) : 0);

      let s0 = 0, s1 = 0;
      batches.forEach(b => {
        const orig = origQty(b);
        const exitDate = b.exitDate || '';
        const exited = isExitedBatch(b);
        // 期初/期末份额：只算在对应时点前已申购、且尚未退出的份额
        if (b.date <= start) s0 += Math.max(0, orig - (exited && exitDate && exitDate <= start ? exitQty(b) : 0));
        if (b.date <= end)   s1 += Math.max(0, orig - (exited && exitDate && exitDate <= end ? exitQty(b) : 0));

        // 入金：区间内的新申购（申购日恰为期初日算「期初已持有」，不算流入）
        if (b.date > start && b.date <= end) {
          const amt = Number(b.amount) || 0;
          inflow += amt;
          wflow += amt * weight(b.date);
        }
        // 出金：区间内的退出 = 退出份额 × 退出净值
        if (exited && exitDate > start && exitDate <= end) {
          const out = exitQty(b) * Number(b.exitNav);
          outflow += out;
          wflow -= out * weight(exitDate);
        }
      });
      fundEq0 += s0 * Number((n0 || navs[0]).nav);
      fundEq1 += s1 * Number(n1.nav);
      sharesAtEnd += s1;

      // 分红：区间内发生，按分红日仍持有的份额计（归属区间与 calcBatch 一致）
      dividends.forEach(dv => {
        if (!(dv.date > start && dv.date <= end)) return;
        let shares = 0;
        batches.forEach(b => {
          if (!(dv.date >= b.date)) return;
          if (b.exitDate && dv.date > b.exitDate) return;
          const exited = isExitedBatch(b);
          shares += Math.max(0, origQty(b) - (exited ? (Number(b.exitShares) || 0) : 0));
        });
        div += (Number(dv.perShare) || 0) * shares;
      });
    });

    eq0 += fundEq0;
    eq1 += fundEq1;
    // 期末估值用的是各基金「≤ 期末日的最近一个净值日」；持仓里有停更的，就注明净值日区间
    if (sharesAtEnd > 0) {
      if (!asOfMin || n1.date < asOfMin) asOfMin = n1.date;
      if (!asOfMax || n1.date > asOfMax) asOfMax = n1.date;
    }
  });

  const denom = eq0 + wflow;
  const gain = eq1 - eq0 + outflow - inflow + div;
  const rate = denom > 0 ? gain / denom : null;
  return { gain, rate, beginAssets: eq0, endAssets: eq1, inflow, outflow, dividend: div, denom, asOf: asOfMin, asOfMax, start, end };
}

function dashNavSummaryHtml(r, label) {
  const hasData = r.beginAssets > 0 || r.endAssets > 0 || r.inflow > 0 || r.outflow > 0;
  if (!hasData) {
    return `<div class="dash-nav-sum"><span class="dash-nav-sum-label">${label}收益</span><span class="dash-nav-sum-meta">暂无基金持仓数据</span></div>`;
  }
  const color = r.gain >= 0 ? 'var(--red)' : 'var(--green)';
  const amt = (r.gain >= 0 ? '+' : '') + fmtWan(r.gain);
  const weighted = dashNavWeight !== 'simple';
  // 金额口径不变，只有收益率分母随开关切换
  const denom = weighted ? r.denom : r.beginAssets;
  const rate = denom > 0 ? r.gain / denom : null;
  const pct = rate == null ? '--' : (rate >= 0 ? '+' : '') + (rate * 100).toFixed(2) + '%';
  const tip = '收益 = 期末市值 − 期初市值 + 期间出金 − 期间入金 + 期间分红（市值按单位净值×份额）\n'
    + '当前：' + (weighted
      ? '资金加权（Modified Dietz）= 收益 ÷ [期初资产 + Σ(现金流 × 剩余天数 / 总天数)]'
      : '不加权 = 收益 ÷ 期初资产（期间现金流不调整分母，见右上角可切换）') + '\n'
    + '仅统计基金；未计业绩报酬；期初无净值点（净值序列晚于区间起点）时按首个可得净值估值\n'
    + '期末按各基金最近净值估值，停更基金取更早的净值日';
  const navSpan = r.asOf ? (r.asOf === r.asOfMax ? `截至 ${r.asOf}` : `净值 ${r.asOf} ~ ${r.asOfMax}`) : '';
  return `<div class="dash-nav-sum" title="${tip}">
    <span class="dash-nav-sum-label">${label}收益</span>
    <span class="dash-nav-sum-amt" style="color:${color};">${amt}</span>
    <span class="dash-nav-sum-pct" style="color:${color};">${pct}</span>
    <span class="dash-nav-sum-meta">${navSpan ? `${navSpan} · ` : ''}仅基金</span>
    <span class="view-switch dash-nav-weight" id="dash-nav-weight">
      <button class="${weighted ? 'active' : ''}" data-nav-weight="dietz" onclick="setDashNavWeight('dietz')">资金加权</button>
      <button class="${!weighted ? 'active' : ''}" data-nav-weight="simple" onclick="setDashNavWeight('simple')">不加权</button>
    </span>
  </div>`;
}

function renderDashboard() {
  const el = document.getElementById('dashboard-content');
  if (!el) return;

  const fundStats = getPEStats();
  // 必须按当前客户取；直接用全局 funds 会让新客户看到上一个客户的持仓和曲线
  const allFunds = getActiveFunds();
  const holdingFunds = allFunds.filter(f => getCustomerStatus(f) === 'holding');
  // 股票/期货同样按当前客户取；全部客户视图下 view 里已经是合并后的状态
  const stockList = getActiveStockViews();
  const holdingStocks = stockList.filter(s => s.status === 'holding');
  const futuresList = getActiveFuturesViews();
  const holdingFutures = futuresList.filter(f => f.status === 'holding');
  const newsList = articles || [];
  const recentNews = [...newsList].slice(0, 6);
  const totalInvested = fundStats.totalCost || 0;
  const fundFloating = fundStats.totalFloating || 0;
  const fundRealized = fundStats.totalRealized || 0;
  const totalPerfFee = fundStats.totalPerfFee || 0;

  // 综合收益要覆盖三类资产：上方「持仓市值」已经是三资产合计，
  // 若收益只算基金，就会出现「市值含股票期货、收益不含」的自相矛盾。
  // 股票/期货内部按「元」，这里折成万元与基金账本同口径。
  const stockViews = getActiveStockViews();
  const futuresViews = getActiveFuturesViews();
  const stockFloating = stockViews.reduce((s, x) => s + (calcStockView(x).floatingGain || 0), 0) / 10000;
  const stockRealized = stockViews.reduce((s, x) => s + (calcStockView(x).realizedGain || 0), 0) / 10000;
  const futuresFloating = futuresViews.reduce((s, x) => s + (calcFuturesView(x).floatGain || 0), 0) / 10000;
  const futuresRealized = futuresViews.reduce((s, x) => s + (calcFuturesView(x).realizedGain || 0), 0) / 10000;

  const totalFloating = fundFloating + stockFloating + futuresFloating;
  const totalRealized = fundRealized + stockRealized + futuresRealized;
  const netGain = totalFloating + totalRealized - totalPerfFee;

  // 资产配置
  const fundAssets = holdingFunds.reduce((s, f) => {
    const r = calcFund(f, currentCustomerId);
    return s + (r.totalCost + r.totalFloating); // 市值 = 本金 + 浮动盈亏
  }, 0);
  // 股票/期货内部按「元」计算，这里折成万元，与基金账本（万元）同口径后才能相加
  const stockAssets = holdingStocks.reduce((s, st) => s + (calcStockView(st).currentValue || 0), 0) / 10000;
  const futuresAssets = holdingFutures.reduce((s, f) => s + (calcFuturesView(f).margin || 0), 0) / 10000;
  const totalAssets = fundAssets + stockAssets + futuresAssets;

  // 股票快照
  const topStocks = holdingStocks.slice(0, 8).map(s => {
    const c = calcStockView(s);
    const priceChange = s.currentPrice && s.costPrice ? ((s.currentPrice - s.costPrice) / s.costPrice * 100) : 0;
    return { ...s, ...c, priceChange };
  });

  // 大师投票 - 最新一条
  const latestVote = voteHistory && voteHistory.length > 0 ? voteHistory[voteHistory.length - 1] : null;

  // 知识库计数
  const knowledgeCount = (typeof knowledgeBase !== 'undefined' ? knowledgeBase.length : 0);
  // 研报归档数（已有 newsList）
  const reportCount = newsList.length;

  // ===== 标签颜色映射 =====
  const tagColors = {
    '价值投资': { bg: 'var(--accent-soft)', color: 'var(--accent)' },
    '成长投资': { bg: 'var(--purple-bg)', color: 'var(--purple)' },
    '宏观': { bg: 'var(--yellow-bg)', color: 'var(--yellow)' },
    '行业': { bg: 'var(--cyan-bg)', color: 'var(--cyan)' },
    '技术分析': { bg: 'var(--pink-bg)', color: 'var(--pink)' },
    '基本面': { bg: 'var(--green-bg)', color: 'var(--green)' },
    '其他': { bg: 'var(--gray-bg)', color: 'var(--text2)' },
  };
  function getTagStyle(tag) {
    const t = tagColors[tag] || tagColors['其他'];
    return `background:${t.bg};color:${t.color};`;
  }
  function getTag(tag) {
    return `<span style="display:inline-block;padding:1px 6px;border-radius:3px;font-size:9px;font-weight:600;${getTagStyle(tag)}">${tag}</span>`;
  }

  // 区间收益：与下方净值走势同一区间（金额 + 资金加权收益率）
  const navRangeLabel = (DASH_NAV_RANGES.find(r => r.key === dashNavRange) || DASH_NAV_RANGES[0]).label;
  const navBounds = dashRangeBounds(dashNavRange);
  const periodReturn = calcFundPeriodReturn(navBounds.start, navBounds.end);

  el.innerHTML = `
    ${typeof alertBarHtml === 'function' ? alertBarHtml() : ''}
    ${mktStripHtml()}
    <!-- ===== 顶部 6 卡片 (第一行: 核心指标) ===== -->
    <div class="dash-stat-row">
      <!-- ① 持仓市值 -->
      <div class="dash-stat-card accent" style="cursor:pointer;" onclick="switchPage('attribution')">
        <div class="dash-stat-inner">
          <div class="dash-stat-label">持仓市值</div>
          <div class="dash-stat-value">¥${fmtWan(totalAssets)}</div>
          <div class="dash-stat-sub">
            基金 ${fmtWan(fundAssets)}<br>股票 ${fmtWan(stockAssets)}<br>期货 ${fmtWan(futuresAssets)}
          </div>
          <div style="font-size:12px;color:var(--text3);margin-top:8px;">点击查看资产配置 →</div>
        </div>
      </div>

      <!-- ② 综合收益 -->
      <div class="dash-stat-card red" style="cursor:pointer;" onclick="switchPage('attribution')">
        <div class="dash-stat-inner">
          <div class="dash-stat-label">综合收益</div>
          <div class="dash-stat-value" style="${netGain >= 0 ? 'color:var(--red)' : 'color:var(--green)'}">
            ${netGain >= 0 ? '+' : ''}${fmtWan(netGain)}
          </div>
          <div class="dash-stat-sub">浮动 ${fmtWan(totalFloating)}<br>已实现 ${fmtWan(totalRealized)}</div>
          <div style="font-size:12px;color:var(--text3);margin-top:8px;">点击查看收益归因 →</div>
        </div>
      </div>

      <!-- ③ 基金资产 -->
      <div class="dash-stat-card cyan" style="cursor:pointer;" onclick="switchPage('pe-fund')">
        <div class="dash-stat-inner">
          <div class="dash-stat-label">基金资产</div>
          <div class="dash-stat-value">¥${fmtWan(fundAssets)}</div>
          <div class="dash-stat-sub">持仓 ${holdingFunds.length} 只基金<br>总投入 ${fmtWan(totalInvested)}</div>
          <div style="font-size:12px;color:var(--text3);margin-top:8px;">点击查看已投基金 →</div>
        </div>
      </div>
    </div>

    <!-- ===== 顶部 6 卡片 (第二行: 股票/期货/知识库) ===== -->
    <div class="dash-stat-row">
      <!-- ④ 股票资产 -->
      <div class="dash-stat-card yellow" style="cursor:pointer;" onclick="switchPage('stock')">
        <div class="dash-stat-inner">
          <div class="dash-stat-label">股票资产</div>
          <div class="dash-stat-value">¥${fmtWan(stockAssets)}</div>
          <div class="dash-stat-sub">持仓 ${holdingStocks.length} 只股票</div>
          <div style="font-size:12px;color:var(--text3);margin-top:8px;">点击查看股票池 →</div>
        </div>
      </div>

      <!-- ⑤ 期货资产 -->
      <div class="dash-stat-card purple" style="cursor:pointer;" onclick="switchPage('futures')">
        <div class="dash-stat-inner">
          <div class="dash-stat-label">期货资产</div>
          <div class="dash-stat-value">¥${fmtWan(futuresAssets)}</div>
          <div class="dash-stat-sub">持仓 ${holdingFutures.length} 个品种</div>
          <div style="font-size:12px;color:var(--text3);margin-top:8px;">点击查看期货持仓 →</div>
        </div>
      </div>

      <!-- ⑥ 投资知识库 -->
      <div class="dash-stat-card" style="cursor:pointer;" onclick="switchPage('knowledge')">
        <div class="dash-stat-inner">
          <div class="dash-stat-label">投资知识库</div>
          <div class="dash-stat-value">${knowledgeCount}<span class="dash-stat-unit"> 条</span></div>
          <div class="dash-stat-sub">投资理念 · 交易策略</div>
          <div style="font-size:12px;color:var(--text3);margin-top:8px;">点击查看知识库 →</div>
        </div>
      </div>
    </div>

    <!-- ===== 中间：净值走势 + 资产配置 ===== -->
    <div class="dash-mid-row">
      <!-- 净值走势 -->
      <div class="dash-card">
        <div class="dash-card-header" style="flex-wrap:wrap;gap:8px;">
          <span class="dash-card-title">净值走势</span>
          <div class="view-switch" id="dash-nav-range">
            ${DASH_NAV_RANGES.map(r => `<button class="${r.key === dashNavRange ? 'active' : ''}" data-nav-range="${r.key}" onclick="setDashNavRange('${r.key}')">${r.label}</button>`).join('')}
          </div>
        </div>
        ${dashNavSummaryHtml(periodReturn, navRangeLabel)}
        ${dashNavBenchHtml(periodReturn)}
        <div class="dash-chart-area">
          <canvas id="dash-nav-chart"></canvas>
        </div>
      </div>

      <!-- 资产配置 -->
      <div class="dash-card">
        <div class="dash-card-header">
          <span class="dash-card-title">资产配置</span>
          <span class="dash-card-hint">按持仓市值</span>
        </div>
        <div class="dash-pie-row">
          <div class="dash-pie-wrap">
            <canvas id="dash-pie-chart"></canvas>
          </div>
          <div class="dash-pie-legend">
            ${totalAssets > 0 ? `
            <div class="dash-legend-item">
              <span class="dash-legend-dot" style="background:var(--accent);"></span>
              <div class="dash-legend-info">
                <div class="dash-legend-name">基金资产</div>
                <div class="dash-legend-amount">¥${fmtWan(fundAssets)}</div>
              </div>
              <div class="dash-legend-pct">${Math.round(fundAssets/totalAssets*100)}%</div>
            </div>
            <div class="dash-legend-item">
              <span class="dash-legend-dot" style="background:var(--purple);"></span>
              <div class="dash-legend-info">
                <div class="dash-legend-name">股票资产</div>
                <div class="dash-legend-amount">¥${fmtWan(stockAssets)}</div>
              </div>
              <div class="dash-legend-pct">${Math.round(stockAssets/totalAssets*100)}%</div>
            </div>
            <div class="dash-legend-item">
              <span class="dash-legend-dot" style="background:var(--cyan);"></span>
              <div class="dash-legend-info">
                <div class="dash-legend-name">期货保证金</div>
                <div class="dash-legend-amount">¥${fmtWan(futuresAssets)}</div>
              </div>
              <div class="dash-legend-pct">${Math.round(futuresAssets/totalAssets*100)}%</div>
            </div>
            <div class="dash-legend-total">
              <span>合计</span>
              <span>¥${fmtWan(totalAssets)}</span>
            </div>
            ` : `
            <div style="font-size:12px;color:var(--text3);text-align:center;padding-top:40px;">暂无持仓数据</div>
            `}
          </div>
        </div>
      </div>
    </div>
  `;

  // 渲染净值走势图（区间起点与上方区间收益一致）
  setTimeout(() => renderDashNavChart(fundStats, holdingFunds, navBounds.start), 50);
  // 渲染资产配置饼图
  setTimeout(() => renderDashPieChart(fundAssets, stockAssets, futuresAssets), 50);
}

function renderDashNavChart(stats, holdingFunds, rangeStart) {
  const canvas = document.getElementById('dash-nav-chart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  // 收集所有有净值历史的基金
  const validFunds = holdingFunds.filter(f => f.navHistory && f.navHistory.length > 1);

  if (validFunds.length === 0) {
    if (window._dashNavChart) { window._dashNavChart.destroy(); window._dashNavChart = null; }
    return;
  }

  const _p = chartPalette();
  const colors = [_p.accent, _p.accent2, _p.purple, _p.cyan, _p.yellow, _p.green, _p.text2, _p.red];

  // 只取区间内的净值点（rangeStart 为空 = 全区间）
  const inRange = p => !rangeStart || p.date >= rangeStart;

  // 获取所有日期（去重排序）
  const allDatesSet = new Set();
  validFunds.forEach(f => {
    f.navHistory.forEach(p => { if (inRange(p)) allDatesSet.add(p.date); });
  });
  const allDates = Array.from(allDatesSet).sort();

  // 为每个基金构建与 allDates 对齐的数据；区间内首点归一化为 1.0，多只基金才可比
  const datasets = [];
  validFunds.forEach(f => {
    const navMap = new Map();
    let base = null;
    f.navHistory.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(p => {
      if (!inRange(p)) return;
      const v = Number(p.nav);
      if (!isFinite(v) || v <= 0) return;
      if (base == null) base = v;
      navMap.set(p.date, v / base);
    });
    if (!navMap.size) return;
    const data = allDates.map(date => navMap.get(date) ?? null);
    datasets.push({
      label: f.name || '基金',
      data: data,
      borderColor: colors[datasets.length % colors.length],
      backgroundColor: 'transparent',
      borderWidth: 2,
      tension: 0.3,
      pointRadius: allDates.length <= 2 ? 3 : 0,
      pointHoverRadius: 4,
      spanGaps: true,
    });
  });

  if (window._dashNavChart) window._dashNavChart.destroy();
  if (!datasets.length || !allDates.length) { window._dashNavChart = null; return; }
  window._dashNavChart = new Chart(ctx, {
    type: 'line',
    data: { labels: allDates, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: datasets.length > 1,
          position: 'top',
          labels: {
            font: { size: 11, family: '-apple-system, PingFang SC, Microsoft YaHei' },
            color: cv('--text3'),
            boxWidth: 10,
            padding: 10,
            usePointStyle: true,
            pointStyle: 'circle',
          }
        },
        tooltip: {
          // 必须走 chartBase().tooltip：原先只设了 backgroundColor=bg3，没设 titleColor/bodyColor，
          // 于是继承 Chart.js 默认的 #fff。亮色主题 --bg3 是 #F6F7F9（近白），等于白底白字，
          // 悬停时只看得到一块空白框（用户反馈「字体显示有问题」就是这个）。
          ...chartBase().tooltip,
          titleFont: { size: 11 },
          bodyFont: { size: 11 },
          callbacks: {
            label: ctx => {
              const val = ctx.raw;
              return val !== null ? `${ctx.dataset.label}: ${val.toFixed(4)}` : null;
            }
          }
        }
      },
      scales: {
        x: {
          display: true,
          grid: { color: cv('--border'), drawBorder: false },
          ticks: {
            font: { size: 10 },
            color: cv('--text3'),
            maxTicksLimit: 6,
            maxRotation: 0,
          }
        },
        y: {
          display: true,
          grid: { color: cv('--border'), drawBorder: false },
          ticks: {
            font: { size: 10 },
            color: cv('--text3'),
            maxTicksLimit: 5,
            padding: 6,
            callback: v => Number(v).toFixed(2),
          }
        }
      }
    }
  });
}

function renderDashPieChart(fundAssets, stockAssets, futuresAssets) {
  const canvas = document.getElementById('dash-pie-chart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const total = fundAssets + stockAssets + futuresAssets;
  const hasData = total > 0;
  if (window._dashPieChart) window._dashPieChart.destroy();
  window._dashPieChart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['基金', '股票资产', '期货保证金'],
      datasets: [{
        data: hasData ? [fundAssets, stockAssets, futuresAssets] : [1, 1, 1],
        backgroundColor: hasData
          ? [chartPalette().accent + 'D9', chartPalette().purple + 'D9', chartPalette().cyan + 'D9']
          : [chartPalette().border, chartPalette().border, chartPalette().border],
        borderWidth: 0,
        hoverOffset: 6,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          // 同上：不补文字色就是亮色主题下的白底白字
          ...chartBase().tooltip,
          titleFont: { size: 11 },
          bodyFont: { size: 11 },
          callbacks: {
            label: ctx => `${ctx.label}: ¥${fmtWan(ctx.raw)} (${total > 0 ? Math.round(ctx.raw/total*100) : 0}%)`
          }
        }
      },
      cutout: '76%'
    }
  });
}

