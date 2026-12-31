// ============================================================
// 基金横向对比（归因分析 → 基金对比）
// ------------------------------------------------------------
// 一屏并列多只基金的全部绩效指标，支持点列头排序、同列最优值高亮、列显示开关、
// 基金搜索、基准列（基准年化/超额收益/跟踪误差）、收益-回撤散点与 CSV 导出。
// 数据来源：calcPerformance，不新增任何计算口径。
// 基准可选「指数」或「基金」，用于得出信息比率/超额指标；不选则相关列显示 --。
// ============================================================
let cmpSelected = null;        // Set<fundId>；null 表示默认全选
let cmpSortKey = 'annualizedReturn';
let cmpSortDesc = true;
let cmpBenchId = '';
let cmpPerfCache = new Map();  // key: fundId|benchId
let cmpSearch = '';
let cmpScatterChart = null;
let cmpPanelOpen = false;
let cmpIgnoreOutside = false;

const CMP_COLS = [
  { key: 'totalReturn',          label: '区间收益',   group: '收益能力',   dir: 'high', pct: true },
  { key: 'annualizedReturn',     label: '年化复利',   group: '收益能力',   dir: 'high', pct: true },
  { key: 'annualizedReturnSimple', label: '年化单利', group: '收益能力',   dir: 'high', pct: true },
  { key: 'positiveRate',         label: '正收益占比', group: '收益能力',   dir: 'high', pct: 'unsigned' },
  { key: 'divYieldAnnual',       label: '年化分红',   group: '收益能力',   dir: 'high', pct: true },
  { key: 'sharpe', ratio: true,               label: '夏普',       group: '投资性价比', dir: 'high', num: 2 },
  { key: 'sortino', ratio: true,              label: '索提诺',     group: '投资性价比', dir: 'high', num: 2 },
  { key: 'calmar', ratio: true,               label: '卡玛',       group: '投资性价比', dir: 'high', num: 2 },
  { key: 'omegaRatio', ratio: true,           label: 'Omega',      group: '投资性价比', dir: 'high', num: 2 },
  { key: 'profitLossRatio', ratio: true,      label: '盈亏比',     group: '投资性价比', dir: 'high', num: 2 },
  { key: 'annualizedVol',        label: '年化波动',   group: '抗风险能力', dir: 'low',  pct: 'unsigned' },
  { key: 'maxDrawdown',          label: '最大回撤',   group: '抗风险能力', dir: 'high', pct: true },
  { key: 'ddRecoveryDays',       label: '回撤修复(天)', group: '抗风险能力', dir: 'low', num: 0, nullText: '未修复' },
  { key: 'dd5Count',             label: '回撤≥5%次数', group: '抗风险能力', dir: 'low', num: 0 },
  { key: 'var95',                label: '95% VaR',    group: '抗风险能力', dir: 'high', pct: true },
  { key: 'infoRatio', ratio: true,            label: '信息比率',   group: '超额能力',   dir: 'high', num: 2, needBench: true },
  { key: 'excessTotalReturn',    label: '超额收益',   group: '超额能力',   dir: 'high', pct: true, needBench: true },
  { key: 'benchAnnRet',          label: '基准年化',   group: '超额能力',   dir: null,   pct: true, needBench: true },
  { key: 'trackingError',        label: '跟踪误差',   group: '超额能力',   dir: 'low',  pct: 'unsigned', needBench: true },
  { key: 'navCount',             label: '净值点数',   group: '样本',       dir: null,  num: 0 },
  { key: 'startDate',            label: '区间起',     group: '样本',       dir: null,  date: true },
  { key: 'endDate',              label: '区间止',     group: '样本',       dir: null,  date: true },
];

const CMP_HIDDEN_KEY = 'attr_cmp_hidden';
let cmpColsHidden = (() => {
  try {
    const raw = localStorage.getItem(CMP_HIDDEN_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.filter(k => CMP_COLS.some(c => c.key === k)) : []);
  } catch (e) { return new Set(); }
})();

const cmpEsc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function cmpShort(name) {
  return name.length > 10 ? name.slice(0, 10) + '…' : name;
}

function cmpVisibleCols() {
  return CMP_COLS.filter(c => !cmpColsHidden.has(c.key));
}

function cmpFundPool() {
  // 按当前客户账套过滤：与相关性/净值拟合/组合一致（那几处用的都是 getActiveFunds）。
  // 原样读全局 funds 时，客户视图下对比表会列出别的客户的基金。
  const src = (typeof getActiveFunds === 'function')
    ? getActiveFunds()
    : (typeof funds !== 'undefined' ? funds : []);
  return src.filter(f => (f.navHistory || []).length >= 2);
}

function cmpBenchNavs() {
  if (!cmpBenchId) return null;
  if (cmpBenchId.startsWith('idx:')) {
    const b = getBenchIndex(cmpBenchId.slice(4));
    return b ? benchToNavArray(b) : null;
  }
  if (cmpBenchId.startsWith('fund:')) {
    // 用同一份（已按客户过滤的）池子取基准净值，否则下拉里没有这只基金、信息比率却仍在按它算
    const f = cmpFundPool().find(x => String(x.id) === cmpBenchId.slice(5));
    return f ? (f.navHistory || []) : null;
  }
  return null;
}

function cmpPerfOf(fund) {
  const key = fund.id + '|' + cmpBenchId;
  if (cmpPerfCache.has(key)) return cmpPerfCache.get(key);
  const p = calcPerformance(fund, null, null, cmpBenchNavs());
  cmpPerfCache.set(key, p);
  return p;
}

function cmpFormat(col, v, perf) {
  if (v == null || (typeof v === 'number' && !isFinite(v))) return col.nullText || '--';
  if (col.date) return v;
  if (col.pct === 'unsigned') return fmtPctU(v);
  if (col.pct) return fmtPct(v);
  // 卡玛 = 年化 ÷ |最大回撤|，没有回撤时该比值无意义
  if (col.key === 'calmar' && perf && Math.abs(perf.maxDrawdown) < 1e-12) return '无回撤';
  if (col.ratio) return fmtRatio(v, col.num == null ? 2 : col.num);
  return fmt(v, col.num == null ? 2 : col.num);
}

function cmpValueClass(col, v) {
  if (col.date || col.dir == null) return '';
  if (col.key === 'maxDrawdown') return 'text-red';
  if (col.pct && ['totalReturn', 'annualizedReturn', 'annualizedReturnSimple', 'divYieldAnnual', 'excessTotalReturn'].includes(col.key)) {
    return v >= 0 ? 'text-red' : 'text-green';
  }
  return '';
}

function cmpToggleFund(id, checked) {
  const pool = cmpFundPool();
  if (cmpSelected === null) cmpSelected = new Set(pool.map(f => f.id));
  if (checked) cmpSelected.add(id); else cmpSelected.delete(id);
  renderFundCompare();
}

function cmpSelectAll(on) {
  const pool = cmpFundPool();
  if (on && cmpSearch.trim()) {
    // 有搜索词时「全选」= 选中当前筛选出来的基金（而不是看不见的全部）
    if (cmpSelected === null) cmpSelected = new Set();
    const q = cmpSearch.trim().toLowerCase();
    pool.filter(f => (f.name || '').toLowerCase().includes(q)).forEach(f => cmpSelected.add(f.id));
  } else {
    cmpSelected = on ? new Set(pool.map(f => f.id)) : new Set();
  }
  renderFundCompare();
}

function cmpSetSort(key) {
  if (cmpSortKey === key) cmpSortDesc = !cmpSortDesc;
  else { cmpSortKey = key; cmpSortDesc = true; }
  renderFundCompare();
}

function cmpOnBenchChange(val) {
  cmpBenchId = val;
  cmpPerfCache.clear();
  renderFundCompare();
}

// 搜索：只就地切换行/筹码显示，不重绘整块（避免输入框失焦）
function cmpOnSearch(val) {
  cmpSearch = val || '';
  cmpApplyFilter();
}

function cmpApplyFilter() {
  const q = cmpSearch.trim().toLowerCase();
  const hit = name => !q || String(name || '').toLowerCase().includes(q);
  document.querySelectorAll('#compare-body [data-cmp-name]').forEach(el => {
    el.style.display = hit(el.dataset.cmpName) ? '' : 'none';
  });
  const label = document.getElementById('cmp-count-label');
  if (label) {
    const total = Number(label.dataset.total || 0);
    const shown = [...document.querySelectorAll('#compare-body tr[data-cmp-name]')].filter(tr => tr.style.display !== 'none').length;
    label.textContent = q ? `指标横向对比（${shown} / ${total} 只，筛选「${cmpSearch.trim()}」）` : `指标横向对比（${total} 只）`;
  }
}

// 列显示开关
function cmpToggleColPanel(ev) {
  if (ev) ev.stopPropagation();
  cmpPanelOpen = !cmpPanelOpen;
  const p = document.getElementById('cmp-col-panel');
  if (p) p.classList.toggle('open', cmpPanelOpen);
  if (cmpPanelOpen) cmpBindOutsideClose();
}

function cmpBindOutsideClose() {
  if (cmpBindOutsideClose._bound) return;
  cmpBindOutsideClose._bound = true;
  document.addEventListener('click', (e) => {
    if (!cmpPanelOpen) return;
    if (cmpIgnoreOutside) { cmpIgnoreOutside = false; return; }
    if (e.target && e.target.closest && e.target.closest('.cmp-col-menu')) return;
    cmpPanelOpen = false;
    const p = document.getElementById('cmp-col-panel');
    if (p) p.classList.remove('open');
  });
}

function cmpToggleCol(key, on) {
  if (on) cmpColsHidden.delete(key); else cmpColsHidden.add(key);
  try { localStorage.setItem(CMP_HIDDEN_KEY, JSON.stringify([...cmpColsHidden])); } catch (e) { /* ignore */ }
  cmpPanelOpen = true;
  cmpIgnoreOutside = true;
  renderFundCompare();
}

function cmpResetCols() {
  cmpColsHidden = new Set();
  try { localStorage.removeItem(CMP_HIDDEN_KEY); } catch (e) { /* ignore */ }
  cmpPanelOpen = true;
  cmpIgnoreOutside = true;
  renderFundCompare();
}

// 计算当前可见表格数据（渲染与导出共用）
function cmpCompute() {
  const pool = cmpFundPool();
  if (cmpSelected === null) cmpSelected = new Set(pool.map(f => f.id));

  // 切换客户账套后，已选基金/基准基金可能已不在当前范围：剔除
  const inPool = new Set(pool.map(f => f.id));
  [...cmpSelected].forEach(id => { if (!inPool.has(id)) cmpSelected.delete(id); });
  if (cmpBenchId.startsWith('fund:') && !pool.some(f => String(f.id) === cmpBenchId.slice(5))) cmpBenchId = '';

  const q = cmpSearch.trim().toLowerCase();
  const rows = pool.filter(f => cmpSelected.has(f.id)).map(f => ({ fund: f, perf: cmpPerfOf(f) }));
  const withPerfAll = rows.filter(r => r.perf);
  const noPerf = rows.filter(r => !r.perf);

  // 排序
  const col = CMP_COLS.find(c => c.key === cmpSortKey);
  if (col) {
    withPerfAll.sort((a, b) => {
      const av = a.perf[cmpSortKey], bv = b.perf[cmpSortKey];
      const an = (av == null || !isFinite(av)) ? null : av;
      const bn = (bv == null || !isFinite(bv)) ? null : bv;
      if (an === null && bn === null) return 0;
      if (an === null) return 1;   // 缺失值永远排最后
      if (bn === null) return -1;
      if (col.date) return cmpSortDesc ? String(bv).localeCompare(String(av)) : String(av).localeCompare(String(bv));
      return cmpSortDesc ? bn - an : an - bn;
    });
  }
  const match = r => !q || (r.fund.name || '').toLowerCase().includes(q);
  const withPerf = withPerfAll.filter(match);
  return { pool, rows, withPerfAll, withPerf, noPerf, q };
}

function cmpExportCSV() {
  const { withPerf } = cmpCompute();
  const cols = cmpVisibleCols();
  if (!withPerf.length) { uiAlert('没有可导出的基金'); return; }
  const esc = s => {
    const v = String(s == null ? '' : s);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  const cell = (col, raw, perf) => {
    if (raw == null || (typeof raw === 'number' && !isFinite(raw))) return '';
    if (col.date) return raw;
    if (col.pct) return (raw * 100).toFixed(2);   // 百分数，不带 %
    return Number(raw).toFixed(col.num == null ? 4 : Math.max(col.num, 2));
  };
  const lines = [['基金', ...cols.map(c => c.label)].map(esc).join(',')];
  withPerf.forEach(r => {
    const cells = [r.fund.name, ...cols.map(c => cell(c, r.perf[c.key], r.perf))];
    lines.push(cells.map(esc).join(','));
  });
  const csv = '\ufeff' + lines.join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  a.href = url;
  a.download = `基金对比_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderFundCompare() {
  const host = document.getElementById('compare-body');
  if (!host) return;

  if (cmpScatterChart) { cmpScatterChart.destroy(); cmpScatterChart = null; }

  const pool = cmpFundPool();
  if (pool.length === 0) {
    host.innerHTML = `<div class="alert-box">还没有可对比的基金。请先在「基金」页录入基金并添加至少 2 条净值记录。</div>`;
    return;
  }

  const { withPerfAll, withPerf, noPerf } = cmpCompute();
  const cols = cmpVisibleCols();

  // 基准下拉：指数 + 其他基金
  const idxList = loadBenchIndexes();
  const idxOpts = idxList.map(b => `<option value="idx:${b.id}" ${cmpBenchId === 'idx:' + b.id ? 'selected' : ''}>指数 · ${cmpEsc(b.name)}</option>`).join('');
  const fundOpts = pool.map(f => `<option value="fund:${f.id}" ${cmpBenchId === 'fund:' + f.id ? 'selected' : ''}>基金 · ${cmpEsc(f.name)}</option>`).join('');

  // 同列最优值（用于高亮；只对可见列计算）
  const bestMap = {};
  cols.forEach(c => {
    if (!c.dir) return;
    const vals = withPerfAll.map(r => r.perf[c.key]).filter(v => v != null && isFinite(v) && Math.abs(v) < 999);
    if (!vals.length) return;
    bestMap[c.key] = c.dir === 'high' ? Math.max(...vals) : Math.min(...vals);
  });

  // 两行表头：分组行 + 列名行
  let groupRow = '<tr class="cmp-group-row"><th style="text-align:left;">基金</th>';
  const seen = {};
  cols.forEach(c => { seen[c.group] = (seen[c.group] || 0) + 1; });
  Object.keys(seen).forEach(g => {
    groupRow += `<th colspan="${seen[g]}">${g}</th>`;
  });
  groupRow += '</tr>';

  let headRow = '<tr class="cmp-head-row"><th style="text-align:left;">基金</th>';
  cols.forEach(c => {
    const active = cmpSortKey === c.key;
    const arrow = active ? (cmpSortDesc ? ' ↓' : ' ↑') : '';
    const cursor = c.dir ? 'cursor:pointer;' : '';
    const bg = active ? 'background:var(--accent-soft);' : '';
    const title = c.needBench ? ' title="依赖基准，未设基准时为空"' : '';
    headRow += `<th ${c.dir ? `onclick="cmpSetSort('${c.key}')"` : ''}${title}
      style="color:${active ? 'var(--accent)' : 'var(--text2)'};${cursor}${bg}">${c.label}${arrow}</th>`;
  });
  headRow += '</tr>';

  const bodyRows = withPerf.map(r => {
    const cells = cols.map(c => {
      const v = r.perf[c.key];
      const isBest = bestMap[c.key] != null && v != null && v === bestMap[c.key];
      const cls = cmpValueClass(c, v);
      const bestStyle = isBest ? 'font-weight:600;color:var(--accent);background:var(--accent-soft);box-shadow:inset 2px 0 0 var(--accent);' : '';
      return `<td class="${cls}" style="${bestStyle}">${cmpFormat(c, v, r.perf)}</td>`;
    }).join('');
    const warn = r.perf.navBasis === 'mixed'
      ? `<span title="该基金部分净值点缺少累计净值，两种口径混在一条序列里，交界处可能出现假涨跌；补充分红或累计净值后指标才可信" style="color:var(--yellow);cursor:help;margin-left:3px;">⚠</span>` : '';
    return `<tr data-cmp-name="${cmpEsc(r.fund.name)}">
      <td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;" title="${cmpEsc(r.fund.name)}">
        <span style="cursor:pointer;color:var(--accent);" onclick="openDetail('${r.fund.id}')">${cmpEsc(r.fund.name)}</span>${warn}
      </td>${cells}</tr>`;
  }).join('');

  const chips = pool.map(f => {
    const on = cmpSelected.has(f.id);
    return `<label data-cmp-name="${cmpEsc(f.name)}" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:14px;font-size:12px;cursor:pointer;margin:0;
      border:1px solid ${on ? 'var(--accent)' : 'var(--border)'};background:${on ? 'var(--accent-soft)' : 'transparent'};
      color:${on ? 'var(--accent)' : 'var(--text2)'};">
      <input type="checkbox" ${on ? 'checked' : ''} onchange="cmpToggleFund('${f.id}', this.checked)" style="margin:0;" />
      ${cmpEsc(cmpShort(f.name))}
    </label>`;
  }).join('');

  const benchLen = (cmpBenchNavs() || []).length;
  const colPanel = cols.length ? `
    <div class="cmp-col-menu">
      <button class="btn btn-sm btn-secondary" onclick="cmpToggleColPanel(event)">显示列（${cols.length}/${CMP_COLS.length}）▾</button>
      <div class="cmp-col-panel${cmpPanelOpen ? ' open' : ''}" id="cmp-col-panel">
        ${CMP_COLS.map(c => `<label><input type="checkbox" ${cmpColsHidden.has(c.key) ? '' : 'checked'} onchange="cmpToggleCol('${c.key}', this.checked)" />${c.label}<span style="color:var(--text3);margin-left:auto;font-size:11px;">${c.group}</span></label>`).join('')}
        <div style="border-top:1px solid var(--border);margin:6px 0 4px;"></div>
        <button class="btn btn-sm btn-secondary" style="width:100%;" onclick="cmpResetCols()">恢复全部列</button>
      </div>
    </div>` : '';

  host.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <div style="padding:12px;">
        <div class="cmp-toolbar" style="margin-bottom:10px;">
          <input type="search" class="form-input attr-search" id="cmp-search" style="width:190px;margin:0;" placeholder="搜索基金名称…" autocomplete="off"
            value="${cmpEsc(cmpSearch)}" oninput="cmpOnSearch(this.value)" />
          <button class="btn btn-sm btn-secondary" onclick="cmpSelectAll(true)">${cmpSearch.trim() ? '全选筛选结果' : '全选'}</button>
          <button class="btn btn-sm btn-secondary" onclick="cmpSelectAll(false)">清空</button>
          <span class="attr-tb-sep"></span>
          <span class="attr-tb-label">基准</span>
          <select class="form-input attr-select" style="min-width:180px;" onchange="cmpOnBenchChange(this.value)">
            <option value="" ${cmpBenchId === '' ? 'selected' : ''}>-- 不设基准 --</option>
            ${idxOpts}${fundOpts}
          </select>
          <button class="btn btn-sm btn-secondary" onclick="openBenchManager()">管理基准指数</button>
          <span class="attr-tb-sep"></span>
          ${colPanel}
          <button class="btn btn-sm btn-secondary" onclick="cmpExportCSV()">导出 CSV</button>
          <span class="attr-hint" style="color:${cmpBenchId ? (benchLen ? 'var(--text3)' : 'var(--yellow)') : 'var(--text3)'};">
            ${cmpBenchId ? (benchLen ? `基准 ${benchLen} 个数据点` : '基准无数据，相关列将为空') : '未设基准时 信息比率/超额/跟踪误差 不计算'}
          </span>
        </div>
        <div class="attr-chipwrap" style="max-height:96px;margin-bottom:0;row-gap:6px;">${chips}</div>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <div class="card-title" id="cmp-count-label" data-total="${withPerfAll.length}">指标横向对比</div>
        <div class="attr-hint">点列名排序 · 高亮为同列最优 · 缺失值排最后 · 横向滚动时首列固定</div>
      </div>
      ${cols.length ? `
      <div class="cmp-table-wrap">
        ${withPerfAll.length ? `<table class="cmp-table">
          <thead>${groupRow}${headRow}</thead>
          <tbody>${bodyRows}</tbody>
        </table>` : '<div class="alert-box" style="margin:8px 0;">没有选中任何基金</div>'}
      </div>` : '<div class="alert-box" style="margin:0 12px 12px;">所有列都已被隐藏，请在「显示列」里至少勾选一列。</div>'}
      ${noPerf.length ? `<div style="padding:0 12px 12px;font-size:12px;color:var(--text3);">
        另有 ${noPerf.length} 只基金净值点不足，无法计算指标：${noPerf.map(r => cmpEsc(r.fund.name)).join('、')}
      </div>` : ''}
      <div style="padding:0 12px 12px;font-size:11px;color:var(--text3);line-height:1.7;">
        * 年化复利=按 365/持有天数 复利外推；年化单利=区间收益 ÷ 年数，不做复利放大。<br>
        * 最大回撤为负值，越接近 0 越好；回撤修复天数为空表示尚未修复到前高。<br>
        * 信息比率 / 超额收益 / 跟踪误差依赖基准（超额为相对净值口径，非两者相减），基准频率与基金不同时会按日期就近配对。<br>
        ${withPerfAll.some(r => r.perf.navBasis === 'mixed') ? '* 名称后的 ⚠ 表示该基金部分净值点缺少累计净值（两种口径混用），波动率与回撤可能偏高，补分红或累计净值后才可信。' : ''}
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <div class="card-title">收益 — 回撤散点</div>
        <div class="attr-hint">横轴 = 年化复利（%），纵轴 = 最大回撤（%）；越靠右上越优（收益高、回撤浅）</div>
      </div>
      <div class="chart-container" style="height:300px;"><canvas id="cmp-scatter"></canvas></div>
    </div>`;

  // 绘制散点
  const canvas = document.getElementById('cmp-scatter');
  if (canvas) {
    const pts = withPerfAll
      .filter(r => isFinite(r.perf.annualizedReturn) && isFinite(r.perf.maxDrawdown))
      .map((r, i) => ({
        x: Number((r.perf.annualizedReturn * 100).toFixed(2)),
        y: Number((r.perf.maxDrawdown * 100).toFixed(2)),
        name: r.fund.name,
        sharpe: r.perf.sharpe,
        calmar: r.perf.calmar,
        _c: CORR_COLORS[i % CORR_COLORS.length],
      }));
    if (pts.length) {
      cmpScatterChart = new Chart(canvas, {
        type: 'scatter',
        data: {
          datasets: [{
            label: '基金',
            data: pts,
            backgroundColor: pts.map(p => p._c),
            borderColor: pts.map(p => p._c),
            pointRadius: 5,
            pointHoverRadius: 7,
          }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              ...chartBase().tooltip,
              callbacks: {
                title: items => items[0].raw.name,
                label: item => {
                  const p = item.raw;
                  return [`年化 ${p.x >= 0 ? '+' : ''}${p.x.toFixed(1)}%`, `最大回撤 ${p.y.toFixed(1)}%`,
                    `夏普 ${p.sharpe == null ? '--' : p.sharpe.toFixed(2)}`, `卡玛 ${p.calmar == null ? '--' : p.calmar.toFixed(2)}`];
                },
              },
            },
          },
          scales: {
            x: {
              title: { display: true, text: '年化复利（%）', color: cv('--text3'), font: { size: 11 } },
              ticks: { color: cv('--text3'), font: { size: 11 }, callback: v => v + '%' },
              grid: { color: cv('--border') },
            },
            y: {
              title: { display: true, text: '最大回撤（%）', color: cv('--text3'), font: { size: 11 } },
              ticks: { color: cv('--text3'), font: { size: 11 }, callback: v => v + '%' },
              grid: { color: cv('--border') },
            },
          },
        },
      });
    }
  }

  cmpApplyFilter();
}
