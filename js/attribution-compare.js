// ============================================================
// 基金横向对比（归因分析 → ⚖️ 基金对比）
// ------------------------------------------------------------
// 一屏并列多只基金的全部绩效指标，支持点列头排序、同列最优值高亮。
// 数据来源：calcPerformance，不新增任何计算口径。
// 基准可选「指数」或「基金」，用于得出信息比率；不选则信息比率显示 --。
// ============================================================
let cmpSelected = null;        // Set<fundId>；null 表示默认全选
let cmpSortKey = 'annualizedReturn';
let cmpSortDesc = true;
let cmpBenchId = '';
let cmpPerfCache = new Map();  // key: fundId|benchId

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
  { key: 'navCount',             label: '净值点数',   group: '样本',       dir: null,  num: 0 },
  { key: 'startDate',            label: '区间起',     group: '样本',       dir: null, date: true },
  { key: 'endDate',              label: '区间止',     group: '样本',       dir: null, date: true },
];

function cmpFundPool() {
  // 按当前客户账套过滤：与相关性/净值拟合/组合一致（那三处用的都是 getActiveFunds）。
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
  if (col.pct && ['totalReturn', 'annualizedReturn', 'annualizedReturnSimple', 'divYieldAnnual'].includes(col.key)) {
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
  cmpSelected = on ? new Set(pool.map(f => f.id)) : new Set();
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

function renderFundCompare() {
  const host = document.getElementById('compare-body');
  if (!host) return;

  const pool = cmpFundPool();
  if (pool.length === 0) {
    host.innerHTML = `<div class="alert-box">还没有可对比的基金。请先在「基金」页录入基金并添加至少 2 条净值记录。</div>`;
    return;
  }
  if (cmpSelected === null) cmpSelected = new Set(pool.map(f => f.id));

  // 切换客户账套后，原先选的基准基金可能已不在当前范围：清空，否则下拉里看不见它、信息比率却仍按它计算
  if (cmpBenchId.startsWith('fund:') && !pool.some(f => String(f.id) === cmpBenchId.slice(5))) cmpBenchId = '';

  // 基准下拉：指数 + 其他基金
  const idxList = loadBenchIndexes();
  const idxOpts = idxList.map(b => `<option value="idx:${b.id}" ${cmpBenchId === 'idx:' + b.id ? 'selected' : ''}>指数 · ${b.name}</option>`).join('');
  const fundOpts = pool.map(f => `<option value="fund:${f.id}" ${cmpBenchId === 'fund:' + f.id ? 'selected' : ''}>基金 · ${f.name}</option>`).join('');

  // 选中基金 + 计算
  const rows = pool.filter(f => cmpSelected.has(f.id)).map(f => {
    const perf = cmpPerfOf(f);
    return { fund: f, perf };
  });

  const withPerf = rows.filter(r => r.perf);
  const noPerf = rows.filter(r => !r.perf);

  // 排序
  const col = CMP_COLS.find(c => c.key === cmpSortKey);
  if (col && col.dir) {
    withPerf.sort((a, b) => {
      const av = a.perf[cmpSortKey], bv = b.perf[cmpSortKey];
      const an = (av == null || !isFinite(av)) ? null : av;
      const bn = (bv == null || !isFinite(bv)) ? null : bv;
      if (an === null && bn === null) return 0;
      if (an === null) return 1;   // 缺失值永远排最后
      if (bn === null) return -1;
      return cmpSortDesc ? bn - an : an - bn;
    });
  }

  // 同列最优值（用于高亮）
  const bestMap = {};
  CMP_COLS.forEach(c => {
    if (!c.dir) return;
    const vals = withPerf.map(r => r.perf[c.key]).filter(v => v != null && isFinite(v) && Math.abs(v) < 999);
    if (!vals.length) return;
    bestMap[c.key] = c.dir === 'high' ? Math.max(...vals) : Math.min(...vals);
  });

  // 两行表头：分组行 + 列名行
  let groupRow = '<tr>';
  const seen = {};
  CMP_COLS.forEach(c => { seen[c.group] = (seen[c.group] || 0) + 1; });
  Object.keys(seen).forEach(g => {
    groupRow += `<th colspan="${seen[g]}" style="padding:7px 8px;border-bottom:1px solid var(--border);font-size:11px;font-weight:600;letter-spacing:0.10em;color:var(--accent);text-align:center;background:var(--bg3);">${g}</th>`;
  });
  groupRow += '</tr>';

  let headRow = '<tr>';
  CMP_COLS.forEach(c => {
    const active = cmpSortKey === c.key;
    const arrow = active ? (cmpSortDesc ? ' ↓' : ' ↑') : '';
    const cursor = c.dir ? 'cursor:pointer;' : '';
    const bg = active ? 'background:var(--accent-soft);' : '';
    headRow += `<th onclick="${c.dir ? `cmpSetSort('${c.key}')` : ''}"
      style="padding:8px;border-bottom:1px solid var(--border);font-size:12px;font-weight:600;color:${active ? 'var(--accent)' : 'var(--text2)'};white-space:nowrap;text-align:right;${cursor}${bg}">${c.label}${arrow}</th>`;
  });
  headRow += '</tr>';

  const bodyRows = withPerf.map(r => {
    const cells = CMP_COLS.map(c => {
      const v = r.perf[c.key];
      const isBest = bestMap[c.key] != null && v != null && v === bestMap[c.key];
      const cls = cmpValueClass(c, v);
      const style = `padding:9px 10px;border-bottom:1px solid var(--border);font-size:12px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;`
        + (isBest ? 'font-weight:600;color:var(--accent);background:var(--accent-soft);box-shadow:inset 2px 0 0 var(--accent);' : '');
      return `<td class="${cls}" style="${style}">${cmpFormat(c, v, r.perf)}</td>`;
    }).join('');
    return `<tr>
      <td style="padding:8px;border-bottom:1px solid var(--border);font-size:12px;white-space:nowrap;max-width:180px;overflow:hidden;text-overflow:ellipsis;" title="${r.fund.name}">
        <span style="cursor:pointer;color:var(--accent);" onclick="openDetail('${r.fund.id}')">${r.fund.name}</span>${r.perf.navBasis === 'mixed' ? `<span title="该基金部分净值点缺少累计净值，两种口径混在一条序列里，交界处可能出现假涨跌；补充分红或累计净值后指标才可信" style="color:var(--yellow);cursor:help;margin-left:3px;">⚠</span>` : ''}
      </td>${cells}</tr>`;
  }).join('');

  const chips = pool.map(f => {
    const on = cmpSelected.has(f.id);
    return `<label style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:14px;font-size:12px;cursor:pointer;
      border:1px solid ${on ? 'var(--accent)' : 'var(--border)'};background:${on ? 'var(--accent-soft)' : 'transparent'};
      color:${on ? 'var(--accent)' : 'var(--text2)'};margin:0 6px 6px 0;">
      <input type="checkbox" ${on ? 'checked' : ''} onchange="cmpToggleFund('${f.id}', this.checked)" style="margin:0;" />
      ${f.name.length > 10 ? f.name.slice(0, 10) + '…' : f.name}
    </label>`;
  }).join('');

  const benchLen = (cmpBenchNavs() || []).length;

  host.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <div style="padding:12px;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
          <span style="font-size:12px;color:var(--text3);">选择基金：</span>
          <button class="btn btn-sm btn-secondary" onclick="cmpSelectAll(true)">全选</button>
          <button class="btn btn-sm btn-secondary" onclick="cmpSelectAll(false)">清空</button>
          <span style="font-size:12px;color:var(--text3);margin-left:12px;">基准：</span>
          <select class="form-input" style="padding:4px 8px;font-size:12px;min-width:170px;" onchange="cmpOnBenchChange(this.value)">
            <option value="" ${cmpBenchId === '' ? 'selected' : ''}>-- 不设基准 --</option>
            ${idxOpts}${fundOpts}
          </select>
          <button class="btn btn-sm btn-secondary" onclick="openBenchManager()">管理基准指数</button>
          <span style="font-size:12px;color:${benchLen ? 'var(--text3)' : 'var(--yellow)'};">
            ${cmpBenchId ? (benchLen ? `基准 ${benchLen} 个数据点` : '基准无数据，信息比率将为空') : '未设基准时信息比率不计算'}
          </span>
        </div>
        <div>${chips}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">指标横向对比（${withPerf.length} 只）</div>
        <div style="font-size:12px;color:var(--text3);">点列名排序 · 高亮为同列最优 · 缺失值排最后</div>
      </div>
      <div style="overflow-x:auto;padding:0 12px 12px;">
        ${withPerf.length ? `<table style="width:100%;border-collapse:collapse;">
          <thead>${groupRow}${headRow}</thead>
          <tbody>${bodyRows}</tbody>
        </table>` : '<div class="alert-box">没有选中任何基金</div>'}
      </div>
      ${noPerf.length ? `<div style="padding:0 12px 12px;font-size:12px;color:var(--text3);">
        另有 ${noPerf.length} 只基金净值点不足，无法计算指标：${noPerf.map(r => r.fund.name).join('、')}
      </div>` : ''}
      <div style="padding:0 12px 12px;font-size:11px;color:var(--text3);line-height:1.7;">
        * 年化复利=按 365/持有天数 复利外推；年化单利=区间收益 ÷ 年数，不做复利放大。<br>
        * 最大回撤为负值，越接近 0 越好；回撤修复天数为空表示尚未修复到前高。<br>
        * 信息比率依赖基准，且基准频率与基金不同时会按日期就近配对（非索引对齐）。<br>
        ${withPerf.some(r => r.perf.navBasis === 'mixed') ? '* 名称后的 ⚠ 表示该基金部分净值点缺少累计净值（两种口径混用），波动率与回撤可能偏高，补分红或累计净值后才可信。' : ''}
      </div>
    </div>`;
}
