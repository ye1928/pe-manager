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
          <span class="dash-card-title">净值走势 <span class="dash-card-hint" style="font-weight:400;margin-left:4px;">累计净值（含分红）· 区间首点=1</span></span>
          <div class="view-switch" id="dash-nav-range">
            ${DASH_NAV_RANGES.map(r => `<button class="${r.key === dashNavRange ? 'active' : ''}" data-nav-range="${r.key}" onclick="setDashNavRange('${r.key}')">${r.label}</button>`).join('')}
          </div>
        </div>
        ${dashNavSummaryHtml(periodReturn, navRangeLabel)}
        ${dashNavBenchHtml(periodReturn)}
        <div class="dash-nav-legend" id="dash-nav-legend" role="group" aria-label="净值走势图例"></div>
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

// ---- 净值走势图：多序列色板 / 悬停高亮 ----
// 主题色板 8 色里 4 个都是深蓝/紫，11 只基金轮完一片蓝；另配 12 色、冷暖交替，亮/暗各一套
function navSeriesColors() {
  const dark = (typeof getTheme === 'function' ? getTheme() : 'light') === 'dark';
  return dark
    ? ['#60A5FA', '#FBBF24', '#34D399', '#F87171', '#A78BFA', '#22D3EE', '#F472B6', '#EAB308', '#94A3B8', '#A3E635', '#2DD4BF', '#FB923C']
    : ['#2563EB', '#D97706', '#059669', '#DC2626', '#7C3AED', '#0891B2', '#DB2777', '#A16207', '#475569', '#65A30D', '#0F766E', '#EA580C'];
}
function hexToRgba(hex, alpha) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return hex;
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
// 悬停某条线（或图例项）时突出它、其余淡出；只换颜色和线宽，不改 hidden
function setNavChartFocus(chart, idx) {
  if (!chart || chart.__navFocus === idx) return;
  chart.__navFocus = idx;
  chart.data.datasets.forEach((ds, i) => {
    const base = ds.__baseColor || ds.borderColor;
    const dim = idx != null && i !== idx;
    ds.borderColor = dim ? hexToRgba(base, 0.16) : base;
    ds.borderWidth = idx === i ? 2.8 : 1.7;
  });
  // chart.update() 会把最后一次 mousemove 重放给 onHover（Chart.js 内部 _lastEvent 机制），
  // 鼠标移出时刚清掉的高亮会被重放又打回来；用标记让 onHover 忽略这次重放
  chart.__syncingFocus = true;
  try { chart.update('none'); } finally { chart.__syncingFocus = false; }
}
// 图例点隐藏的基金（按基金名记，切区间/切权重重绘后仍保持隐藏）
const _dashNavHiddenLabels = new Set();
// 持仓基金多的时候线多就糊成一团：默认只画持仓市值前 N 只，其余折叠在「显示其余」按钮后面
const DASH_NAV_TOP_N = 6;
let _dashNavShowAll = false;
let _dashNavLastArgs = null;

// 走势图取「累计净值」口径（含分红），不是单位净值——否则分红日单位净值会假跌一截。
//   ① 点上有 cumNav → 用它（与全站 cumNavValue 一致）
//   ② type=cumulative 的点，nav 本身就是累计值
//   ③ 点上没有 cumNav：优先 nav + 最近一个已知 cumNav 点的 (cumNav − nav) 偏移，
//      这样「润州正行7号」这类早期批量导入缺 cumNav、但累计值另有 0.52 历史差的基金
//      不会在口径交界那天凭空跳 30%+；整条序列都没有 cumNav 时才退回 cumNavValue（nav + 已派股息）
function dashNavSeries(fund, rows, inRange) {
  const sorted = (rows || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const known = [];
  sorted.forEach(p => {
    if (p.cumNav != null && p.type !== 'cumulative') {
      const off = Number(p.cumNav) - Number(p.nav);
      if (isFinite(off)) known.push({ t: Date.parse(p.date), off });
    }
  });
  const offAt = date => {
    if (!known.length) return null;
    const t = Date.parse(date);
    let best = known[0], bestD = Math.abs(best.t - t);
    for (const k of known) {
      const d = Math.abs(k.t - t);
      if (d < bestD) { bestD = d; best = k; }
    }
    return best.off;
  };
  const out = [];
  sorted.forEach(p => {
    if (!inRange(p)) return;
    let v;
    if (p.cumNav != null) v = Number(p.cumNav);
    else if (p.type === 'cumulative') v = Number(p.nav);
    else {
      const off = offAt(p.date);
      v = off != null ? Number(p.nav) + off : Number(cumNavValue(fund, p));
    }
    if (isFinite(v) && v > 0) out.push({ date: p.date, value: v });
  });
  return out;
}

function renderDashNavChart(stats, holdingFunds, rangeStart) {
  const canvas = document.getElementById('dash-nav-chart');
  const legendEl = document.getElementById('dash-nav-legend');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const destroyChart = () => {
    if (window._dashNavChart) window._dashNavChart.destroy();
    window._dashNavChart = null;
    if (legendEl) legendEl.innerHTML = '';
  };

  // 只取区间内的净值点（rangeStart 为空 = 全区间）
  const inRange = p => !rangeStart || p.date >= rangeStart;

  // 收集有净值历史的基金；区间内一个点都没有的不算（否则会占掉「前 6」的名额却画不出线）
  const validFunds = holdingFunds.filter(f => f.navHistory && f.navHistory.length > 1 && f.navHistory.some(inRange));
  if (validFunds.length === 0) { destroyChart(); return; }
  _dashNavLastArgs = { stats, holdingFunds, rangeStart };

  const colors = navSeriesColors();

  // 持仓多的日子线多就糊成一团：按持仓市值从大到小排，默认只画前 DASH_NAV_TOP_N 只，
  // 其余的折叠在「显示其余 N 只」按钮后面（展开后仍可在图例里单独隐藏）
  const mvOf = f => {
    try {
      const r = calcFund(f, currentCustomerId);
      return (Number(r.totalCost) || 0) + (Number(r.totalFloating) || 0);
    } catch (e) { return 0; }
  };
  const all = validFunds.map(f => ({ f, mv: Math.max(0, mvOf(f)) }))
    .sort((a, b) => (b.mv - a.mv) || String(a.f.name || '').localeCompare(String(b.f.name || ''), 'zh-CN', { numeric: true }));
  const totalMv = all.reduce((s, x) => s + x.mv, 0);
  const shown = _dashNavShowAll ? all : all.slice(0, DASH_NAV_TOP_N);

  // 获取所有日期（去重排序）；轴范围只按实际画出来的基金算，别被折叠掉的基金把横轴拉长
  const allDatesSet = new Set();
  shown.forEach(({ f }) => {
    f.navHistory.forEach(p => { if (inRange(p)) allDatesSet.add(p.date); });
  });
  const allDates = Array.from(allDatesSet).sort();
  // 横轴按真实日期定距（线性轴，值为 UTC 毫秒）：各基金净值日不同、日期并集疏密不均，
  // 用分类轴（等宽索引）会把「13 天」和「3 个月」画成一样宽，时间比例失真。
  const toMs = d => { const p = String(d).split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); };
  const msToDate = ms => new Date(ms).toISOString().slice(0, 10);

  // 为每个基金构建与 allDates 对齐的数据；区间内首点归一化为 1.0，多只基金才可比
  // （累计净值口径，见 dashNavSeries —— 原先取 p.nav 是单位净值，分红日会假跌）
  const datasets = [];
  shown.forEach(({ f, mv }, idx) => {
    const navMap = new Map();
    let base = null;
    dashNavSeries(f, f.navHistory, inRange).forEach(p => {
      if (base == null) base = p.value;
      navMap.set(p.date, p.value / base);
    });
    if (!navMap.size) return;
    const label = f.name || '基金';
    const data = allDates.map(date => ({ x: toMs(date), y: navMap.has(date) ? navMap.get(date) : null }));
    // 颜色按「市值排序后的固定位次」给，折叠/展开时同一只基金的线不会换色
    const color = colors[idx % colors.length];
    datasets.push({
      label,
      data,
      borderColor: color,
      backgroundColor: 'transparent',
      borderWidth: 1.7,
      tension: 0.25,
      pointRadius: allDates.length <= 2 ? 3 : 0,
      pointHoverRadius: 4,
      pointHoverBorderWidth: 0,
      pointHoverBackgroundColor: color,
      spanGaps: true,
      hidden: _dashNavHiddenLabels.has(label),
      __baseColor: color,
      __weight: totalMv > 0 && mv > 0 ? Math.round(mv / totalMv * 100) : null,
    });
  });

  destroyChart();
  if (!datasets.length || !allDates.length) return;

  const spanDays = (new Date(allDates[allDates.length - 1]) - new Date(allDates[0])) / 86400000;
  const fmtTick = spanDays > 400 ? d => d.slice(0, 7) : d => d.slice(5);

  // y = 1.00（区间起点）参考线：归一化后的共同起点，方便读涨跌
  const startLinePlugin = {
    id: 'dashNavStartLine',
    beforeDatasetsDraw(chart) {
      const y = chart.scales.y;
      if (!y || y.min > 1 || y.max < 1) return;
      const py = y.getPixelForValue(1);
      const g = chart.ctx;
      g.save();
      g.setLineDash([4, 4]);
      g.lineWidth = 1;
      g.globalAlpha = 0.6;
      g.strokeStyle = cv('--text3') || '#98A2B3';
      g.beginPath();
      g.moveTo(chart.chartArea.left, py);
      g.lineTo(chart.chartArea.right, py);
      g.stroke();
      g.restore();
    },
  };

  const chart = new Chart(ctx, {
    type: 'line',
    data: { datasets },
    plugins: [startLinePlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      onHover(e, active, ch) {
        if (ch.__syncingFocus) return; // 自己 update 触发的重放，忽略
        // 鼠标移出画布时 Chart.js 也可能以 mouseout 回调 onHover（事件坐标仍落在图内），必须显式清掉
        if (e && e.type === 'mouseout') { setNavChartFocus(ch, null); return; }
        const hit = ch.getElementsAtEventForMode(e, 'nearest', { intersect: false }, true);
        setNavChartFocus(ch, hit.length ? hit[0].datasetIndex : null);
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          // 必须走 chartBase().tooltip：原先只设了 backgroundColor=bg3，没设 titleColor/bodyColor，
          // 于是继承 Chart.js 默认的 #fff。亮色主题 --bg3 是 #F6F7F9（近白），等于白底白字，
          // 悬停时只看得到一块空白框（用户反馈「字体显示有问题」就是这个）。
          ...chartBase().tooltip,
          titleFont: { size: 11 },
          bodyFont: { size: 11 },
          // 同一天 11 条线，按归一化值从高到低排，读起来有顺序
          itemSort: (a, b) => (b.parsed?.y ?? 0) - (a.parsed?.y ?? 0),
          callbacks: {
            title: items => (items && items.length ? msToDate(items[0].parsed.x) : ''),
            // 色块用曲线本色填实（默认取 borderColor + 透明背景，会画成空心框）
            labelColor: c => {
              const col = c.dataset.__baseColor || c.dataset.borderColor;
              return { borderColor: col, backgroundColor: col };
            },
            label: c => {
              const v = c.parsed.y;
              if (v == null) return null;
              const pct = (v - 1) * 100;
              return `${c.dataset.label}: ${v.toFixed(4)}（${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%）`;
            }
          }
        }
      },
      scales: {
        x: {
          type: 'linear',
          min: toMs(allDates[0]),
          max: toMs(allDates[allDates.length - 1]),
          grid: { color: cv('--border'), drawBorder: false },
          ticks: {
            font: { size: 10 },
            color: cv('--text3'),
            autoSkip: false,
            padding: 4,
            callback: v => fmtTick(msToDate(v)),
          },
          afterBuildTicks(axis) {
            // 按时间等距取 7 个刻度（含首尾），跨年显示 YYYY-MM、短区间显示 MM-DD
            const min = axis.min, max = axis.max;
            if (!isFinite(min) || !isFinite(max) || max <= min) { axis.ticks = []; return; }
            const want = 7;
            const seen = new Set();
            const ticks = [];
            for (let k = 0; k < want; k++) {
              const ms = min + (max - min) * k / (want - 1);
              const day = msToDate(ms);
              if (seen.has(day)) continue;
              seen.add(day);
              ticks.push({ value: ms });
            }
            axis.ticks = ticks;
          }
        },
        y: {
          display: true,
          grace: '6%',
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
  window._dashNavChart = chart;
  chart.__navFocus = null;
  // Chart.js 4 没有图表级 onLeave 回调（mouseout 不走 onHover），鼠标离开画布时自己清掉高亮
  canvas.addEventListener('mouseleave', () => {
    if (window._dashNavChart === chart) setNavChartFocus(chart, null);
  });

  // HTML 图例：可换行、可点隐藏该基金、悬停高亮对应曲线
  // （内置 legend 画在 canvas 顶部，11 只基金要占 50 多像素还会折行；挪到 DOM 里更好控）
  if (legendEl) {
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    legendEl.innerHTML = datasets.map((d, i) => {
      const on = !d.hidden;
      const w = d.__weight != null ? ` · 占基金资产 ${d.__weight}%` : '';
      return `<button type="button" class="nav-lg-item${on ? '' : ' off'}" data-nav-idx="${i}" aria-pressed="${on ? 'true' : 'false'}" title="${esc(d.label)}${w} · 累计净值（含分红），区间首点=1 · 点击隐藏/显示，悬停高亮">`
        + `<span class="nav-lg-dot" style="background:${d.borderColor};"></span><span class="nav-lg-name">${esc(d.label)}</span></button>`;
    }).join('');

    legendEl.querySelectorAll('.nav-lg-item').forEach(btn => {
      const idx = Number(btn.dataset.navIdx);
      const label = datasets[idx].label;
      btn.addEventListener('mouseenter', () => setNavChartFocus(chart, idx));
      btn.addEventListener('mouseleave', () => setNavChartFocus(chart, null));
      btn.addEventListener('click', () => {
        const vis = chart.isDatasetVisible(idx);
        chart.setDatasetVisibility(idx, !vis);
        btn.classList.toggle('off', vis);
        btn.setAttribute('aria-pressed', vis ? 'false' : 'true');
        if (vis) _dashNavHiddenLabels.add(label); else _dashNavHiddenLabels.delete(label);
        if (vis && chart.__navFocus === idx) setNavChartFocus(chart, null);
        chart.update('none');
      });
    });

    // 折叠入口：持仓超过 N 只时展示「显示其余 N 只」/「收起」，避免一屏 10 多条线
    if (all.length > DASH_NAV_TOP_N) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'nav-lg-more';
      more.id = 'dash-nav-more';
      more.textContent = _dashNavShowAll
        ? `收起，只看前 ${DASH_NAV_TOP_N} 只`
        : `显示其余 ${all.length - DASH_NAV_TOP_N} 只（共 ${all.length} 只）`;
      more.title = _dashNavShowAll
        ? `按持仓市值从大到小，只看前 ${DASH_NAV_TOP_N} 只`
        : '按持仓市值从大到小展开全部，展开后仍可点图例单独隐藏';
      more.addEventListener('click', () => {
        _dashNavShowAll = !_dashNavShowAll;
        if (_dashNavLastArgs) renderDashNavChart(_dashNavLastArgs.stats, _dashNavLastArgs.holdingFunds, _dashNavLastArgs.rangeStart);
      });
      legendEl.appendChild(more);
    }
  }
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

