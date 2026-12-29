// ============================================================
// PE FUND - RENDER
// ============================================================
let fundGroupCollapsed = {};
// 管理人卡片（实验）：一个管理人只占一张卡，折叠时只显示持仓最大的一只，展开列出其余。
// 只在 #pe-fund-list 带 mgr-cards 类时生效，不影响现有分组/平铺视图。
let mgrCardExpanded = {};

// 基金页视图偏好：平铺（按业绩排序）/ 分组（按管理人）。
// 默认分组 —— 用户习惯按管理人看持仓，切到平铺只是临时找一只基金。
// 键名带 v2：12-11 那版把默认改成平铺，老键里可能已躺着 'flat'，会盖掉新默认，
// 换键让它一次性回到分组；之后用户自己点平铺/分组的显式选择照常记住。
const FUND_VIEW_KEY = 'fund_view_mode_v2';
let fundViewMode = 'group';
try {
  const saved = localStorage.getItem(FUND_VIEW_KEY);
  if (saved === 'group' || saved === 'flat') fundViewMode = saved;
} catch (e) { /* localStorage 不可用时用默认值 */ }

let fundSearchKeyword = '';

function setFundSearch(v) {
  fundSearchKeyword = v || '';
  renderPEFund();
}

function clearFundSearch() {
  fundSearchKeyword = '';
  const el = document.getElementById('fund-search');
  if (el) el.value = '';
  renderPEFund();
}

function setFundView(mode) {
  fundViewMode = mode === 'group' ? 'group' : 'flat';
  try { localStorage.setItem(FUND_VIEW_KEY, fundViewMode); } catch (e) { /* 忽略 */ }
  document.querySelectorAll('#page-pe-fund .view-switch button').forEach(b => {
    b.classList.toggle('active', b.dataset.fundView === fundViewMode);
  });
  renderPEFund();
}

function toggleFundGroup(company) {
  fundGroupCollapsed[company] = !fundGroupCollapsed[company];
  // 直接操作 DOM，不整列表重绘
  const body = document.querySelector(`.fund-group-body[data-company="${company}"]`);
  const arrow = document.querySelector(`.fund-group[data-company="${company}"] .fund-group-arrow`);
  if (body) body.classList.toggle('collapsed');
  if (arrow) arrow.classList.toggle('expanded');
}

// 管理人卡片展开/收起：只改当前卡片的 class 与按钮文字，不重绘整张列表（保留滚动位置）。
function toggleMgrCard(company) {
  mgrCardExpanded[company] = !mgrCardExpanded[company];
  const open = !!mgrCardExpanded[company];
  const card = [...document.querySelectorAll('#pe-fund-list .mgr-card')]
    .find(c => c.dataset.company === company);
  if (!card) return;
  card.classList.toggle('expanded', open);
  const toggle = card.querySelector('.mgr-toggle');
  if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  const lbl = card.querySelector('.mgr-strip-label');
  if (lbl) lbl.textContent = open ? '收起' : `展开另 ${Number(card.dataset.fundCount) - 1} 只`;
}

/**
 * 单只基金的卡片 HTML。
 * 抽出来是因为「平铺」和「分组」两种视图要渲染同样的卡片，
 * 原来的写法把卡片内联在分组 map 里，平铺就复制一份，改字段时必然漏掉一边。
 * calc 可由调用方传入，避免调用方已算过又算一遍。
 */
function fundCardHtml(f, calc, opts) {
  calc = calc || calcFund(f, currentCustomerId);
  opts = opts || {};
  // 申购日：直接读 f.batches 只在旧结构数据上成立。批次账套化之后顶层数组可能为空，
  // 全部客户视图会显示成「-- 申购」，所以这里改成「所有客户账套 + 顶层」取最新的一笔。
  const batchDates = Object.values(f.customers || {})
    .flatMap(cd => (cd.batches || []).map(b => b.date))
    .concat((f.batches || []).map(b => b.date))
    .filter(Boolean);
  const lastBatchDate = batchDates.sort().pop() || null;
  const statusTag = (getCustomerStatus(f)) === 'holding'
    ? '<span class="tag tag-blue">持仓中</span>'
    : f.status === 'tracking'
    ? '<span class="tag tag-yellow">跟踪中</span>'
    : '<span class="tag tag-gray">已退出</span>';

  const strategyTags = (f.strategy || '其他').split('|').map(s => `<span style="font-size:12px;color:var(--text3);background:var(--bg3);padding:1px 6px;border-radius:4px;">${s.trim()}</span>`).join('');

  // 净值新鲜度：实际数据里常有一批基金半年没更新，卡片只写日期得让用户自己算天数。
  // 以 navDate 为准，缺失时取 navHistory 最后一条。
  const navDateStr = f.navDate
    || ((f.navHistory || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || {}).date
    || null;
  const navDays = navDateStr ? Math.max(0, Math.floor((Date.now() - new Date(navDateStr).getTime()) / 86400000)) : null;
  const navAgeCls = navDays == null ? '' : navDays > 90 ? 'nav-age-old' : navDays > 30 ? 'nav-age-warn' : '';

  return `<div class="fund-card${opts.cls ? ' ' + opts.cls : ''}" data-fund-id="${f.id}"${opts.attrs || ''}>
    ${opts.before || ''}
    <div class="fund-card-header">
      <div>
        <div class="fund-name">${f.name}</div>
        <div style="display:flex;align-items:center;gap:6px;margin-top:2px;">${strategyTags}</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">${statusTag}</div>
    </div>
    <div class="fund-card-body">
      <div class="fund-card-main">
        <div class="fund-card-main-label">总净盈亏</div>
        <div class="fund-card-main-value ${pnlClass(calc.netGain)}">
          ${calc.netGain >= 0 ? '+' : ''}${fmtWan(calc.netGain)}
        </div>
        <div class="fund-card-main-pct ${pnlClass(calc.totalGainPct)}">${fmtPct(calc.totalGainPct)}</div>
      </div>
      <div class="fund-card-sub">
        <div class="fund-card-sub-item">
          <div class="fund-card-sub-label">最新净值</div>
          <div class="fund-card-sub-value">${f.latestNav ? fmt(f.latestNav, 4) : '--'}</div>
        </div>
        ${calc.totalFloating !== 0 ? `<div class="fund-card-sub-item">
          <div class="fund-card-sub-label">浮动盈亏</div>
          <div class="fund-card-sub-value ${pnlClass(calc.totalFloating)}">
            ${calc.totalFloating >= 0 ? '+' : ''}${fmtWan(calc.totalFloating)}
          </div>
        </div>` : ''}
      </div>
    </div>
    <div class="fund-card-footer">
      ${opts.hideCompany ? '' : `<span>${f.company || '未知机构'}</span>
      <span>·</span>`}
      <span>${lastBatchDate ? lastBatchDate + ' 申购' : '-- 申购'}</span>
      ${f.latestNav ? `<span>·&nbsp;</span><span>净值 <span class="${navAgeCls}">${navDateStr || '--'}${navDays != null ? ' · ' + navDays + ' 天前' : ''}</span></span>` : ''}
      <span style="margin-left:auto;color:var(--accent);cursor:pointer;" data-action="open-detail" data-fund-id="${f.id}">详情 →</span>
    </div>
    ${opts.after || ''}
  </div>`;
}

/**
 * 管理人卡片（实验 · mgr-cards 模式）：
 * 一个管理人只占一张卡。1 只基金时就是普通基金卡片；≥2 只时卡片顶部多一条
 * 管理人条（名称 / 合计净盈亏 / 只数 / 展开另 N 只），折叠只显示持仓市值最大的一只，
 * 展开后在卡片底部列出其余基金（点行进入各自详情）。
 */
function mgrCardHtml(company, groupFunds, expanded) {
  if (groupFunds.length === 1) return fundCardHtml(groupFunds[0]);
  // 代表基金 = 持仓市值最大的一只（总投入成本 + 浮动盈亏）；其余按市值降序
  const rows = groupFunds
    .map(f => ({ f, calc: calcFund(f, currentCustomerId) }))
    .sort((a, b) => (b.calc.totalCost + b.calc.totalFloating) - (a.calc.totalCost + a.calc.totalFloating));
  const rep = rows[0];
  const others = rows.slice(1);
  const n = rows.length;
  const groupNetGain = rows.reduce((s, r) => s + r.calc.netGain, 0);
  const comp = escapeHtml(company);
  const compAttr = comp.replace(/"/g, '&quot;');
  const strip = `<button type="button" class="mgr-strip mgr-toggle" data-action="mgr-toggle" data-company="${compAttr}" aria-expanded="${expanded ? 'true' : 'false'}">
    <span class="mgr-strip-name">${comp}</span>
    <span class="mgr-strip-total">合计 <span class="mgr-strip-total-val ${pnlClass(groupNetGain)}">${groupNetGain >= 0 ? '+' : ''}${fmtWan(groupNetGain)}</span></span>
    <span class="mgr-strip-count">${n} 只</span>
    <span class="mgr-strip-more"><span class="mgr-strip-label">${expanded ? '收起' : `展开另 ${n - 1} 只`}</span><i class="mgr-caret"></i></span>
  </button>`;
  const listHtml = `<div class="mgr-list">${others.map(({ f, calc }) => `
    <div class="mgr-row" data-action="open-detail" data-fund-id="${f.id}">
      <span class="mgr-row-name">${escapeHtml(f.name)}</span>
      <span class="mgr-row-nav">净值 ${f.latestNav ? fmt(f.latestNav, 4) : '--'}</span>
      <span class="mgr-row-pnl ${pnlClass(calc.netGain)}">${calc.netGain >= 0 ? '+' : ''}${fmtWan(calc.netGain)}</span>
      <span class="mgr-row-go">详情 →</span>
    </div>`).join('')}</div>`;
  return fundCardHtml(rep.f, rep.calc, {
    cls: 'mgr-card' + (expanded ? ' expanded' : ''),
    attrs: ` data-company="${compAttr}" data-fund-count="${n}"`,
    before: strip,
    after: listHtml,
    hideCompany: true
  });
}

function renderPEFund() {
  // 视图偏好存在 localStorage，HTML 里的 active 是写死的「平铺」，
  // 每次渲染按实际偏好校正，避免刷新后按钮高亮与实际视图不一致。
  document.querySelectorAll('#page-pe-fund .view-switch button').forEach(b => {
    b.classList.toggle('active', b.dataset.fundView === fundViewMode);
  });
  const stats = getPEStats();
  const alertBar = document.getElementById('fund-alert-bar');
  if (alertBar && typeof alertBarHtml === 'function') alertBar.innerHTML = alertBarHtml();
  document.getElementById('stat-fund-count').textContent = stats.holdingCount;
  document.getElementById('stat-total-cost').textContent = fmtWan(stats.totalCost);
  document.getElementById('stat-total-pnl').innerHTML =
    `<span class="${pnlClass(stats.netGain)}">${stats.netGain >= 0 ? '+' : ''}${fmtWan(stats.netGain)}</span>`;
  document.getElementById('stat-pnl-breakdown').innerHTML =
    `浮动 <span class="${pnlClass(stats.totalFloating)}">${stats.totalFloating >= 0 ? '+' : ''}${fmtWan(stats.totalFloating)}</span>` +
    ` / 已实现 <span class="${pnlClass(stats.totalRealized)}">${stats.totalRealized >= 0 ? '+' : ''}${fmtWan(stats.totalRealized)}</span>`;

  const list = document.getElementById('pe-fund-list');
  // 客户视图：每只基金换成该客户视角的拷贝（batches/status/perfFee 取客户账套值）。
  // 不再把客户层值就地写进 fund 顶层字段 —— 那会让渲染变成有副作用的数据改写，
  // 且必须靠 _saved* 备份 + DB.save 还原才能复原，见 store.js 的 getFundView。
  const filtered = getActiveFunds()
    .map(f => getFundView(f))
    .filter(f => getCustomerStatus(f) === currentPETab);

  const kw = fundSearchKeyword.trim().toLowerCase();
  const searched = kw
    ? filtered.filter(f => [f.name, f.company, f.strategy, f.id]
        .filter(Boolean)
        .some(v => String(v).toLowerCase().includes(kw)))
    : filtered;

  if (searched.length === 0) {
    // 「搜索没命中」和「这个阶段本来就没有」要分开说，
    // 否则输入关键词后看到「暂无持仓基金」，会以为数据丢了。
    if (kw && filtered.length) {
      list.innerHTML = `<div class="empty-state">
        <div class="icon">🔍</div>
        <div class="title">没有匹配「${escapeHtml(kw)}」的基金</div>
        <div class="desc">当前阶段共 ${filtered.length} 只，试试更短的关键词</div>
        <div style="margin-top:14px;"><button class="btn btn-secondary btn-sm" onclick="clearFundSearch()">清空搜索</button></div>
      </div>`;
    } else {
      list.innerHTML = `<div class="empty-state">
        <div class="icon">${currentPETab === 'holding' ? '🏦' : currentPETab === 'tracking' ? '🔍' : '✅'}</div>
        <div class="title">${currentPETab === 'holding' ? '暂无持仓基金' : currentPETab === 'tracking' ? '暂无跟踪基金' : '暂无退出记录'}</div>
        <div class="desc">点击右上角"新增"添加基金</div>
      </div>`;
    }
    return;
  }

  // 平铺视图：不分组，按净盈亏从高到低。找一只基金时不用先想它属于哪个管理人。
  list.classList.remove('grid-groups');
  if (fundViewMode === 'flat') {
    const rows = searched
      .map(f => ({ f, calc: calcFund(f, currentCustomerId) }))
      .sort((a, b) => b.calc.netGain - a.calc.netGain);
    list.innerHTML = `<div class="fund-group-body">${rows.map(r => fundCardHtml(r.f, r.calc)).join('')}</div>`;
    return;
  }

  // 按管理人（company）分组
  const groups = {};
  searched.forEach(f => {
    const company = f.company || '未分类';
    if (!groups[company]) groups[company] = [];
    groups[company].push(f);
  });
  const groupNames = Object.keys(groups).sort((a, b) => {
    // 持仓数量多的组排前面
    return groups[b].length - groups[a].length;
  });

  // 实验：管理人卡片模式（列表容器带 mgr-cards 类）——每个管理人只占一张卡
  if (list.classList.contains('mgr-cards')) {
    list.innerHTML = groupNames
      .map(company => mgrCardHtml(company, groups[company], !!mgrCardExpanded[company]))
      .join('');
    list.classList.add('grid-groups');
    return;
  }

  list.innerHTML = groupNames.map(company => {
    const groupFunds = groups[company];
    const isCollapsed = !!fundGroupCollapsed[company];
    const groupNetGain = groupFunds.reduce((s, f) => s + calcFund(f, currentCustomerId).netGain, 0);
    const groupCount = groupFunds.length;

    // 单只管理人（1 只基金）不画组头：管理人页脚里已有，组盈亏 = 该卡浮盈，纯属重复。
    // 只有 ≥2 只的管理人才出轻组头（名称 / 只数 / 组盈亏 / 可折叠）。
    const isSingle = groupCount === 1;
    return `<div class="fund-group${isSingle ? ' fund-group-single' : ''}" data-company="${company}" data-fund-count="${groupCount}">
      ${isSingle ? '' : `<div class="fund-group-header" onclick="toggleFundGroup('${company.replace(/'/g, "\\'")}')">
        <div class="fund-group-left">
          <span class="fund-group-arrow ${isCollapsed ? '' : 'expanded'}"></span>
          <span class="fund-group-name">${company}</span>
          <span class="fund-group-count">${groupCount}只</span>
        </div>
        <div class="fund-group-pnl ${groupNetGain >= 0 ? 'pnl-positive' : 'pnl-negative'}" style="color:${groupNetGain >= 0 ? 'var(--red)' : 'var(--green)'};">
          ${groupNetGain >= 0 ? '+' : ''}${fmtWan(groupNetGain)}
        </div>
      </div>`}
      <div class="fund-group-body ${(!isSingle && isCollapsed) ? 'collapsed' : ''}" data-company="${company}">
        ${groupFunds.map(f => fundCardHtml(f)).join('')}
      </div>
    </div>`;
  }).join('');
  list.classList.add('grid-groups');
  layoutFundGroups();

  updateStorageSize();
}

// 分组视图：每组按「基金数」跨列，让管理人们的卡片横向拼满整行，右侧不再留一大块空白。
// 列数由 CSS 自适应（minmax(330px,1fr)），组内网格用同样的步长，跨 N 列刚好放 N 张卡。
function layoutFundGroups() {
  const list = document.getElementById('pe-fund-list');
  if (!list || !list.classList.contains('grid-groups') || !list.offsetWidth) return;
  const gs = [...list.querySelectorAll(':scope > .fund-group')];
  // 先清掉旧 span 再量列数：窗口变窄时旧的 span 会撑出隐式列，
  // 直接读 gridTemplateColumns 会把隐式列也算进去，列数永远降不回来。
  gs.forEach(g => { g.style.gridColumn = ''; g.classList.remove('single-pad'); });
  const cols = Math.max(1, (getComputedStyle(list).gridTemplateColumns || '').split(' ').filter(Boolean).length);
  // 看板实验（.kanban）：每组固定占 1 列，列内竖排卡片，不跨列
  const isKanban = list.classList.contains('kanban');
  gs.forEach(g => {
    const n = Number(g.dataset.fundCount) || 1;
    g.style.gridColumn = 'span ' + (isKanban ? 1 : Math.min(n, cols));
  });
  // 单只组没有组头，卡片会顶到行首。若它与「有组头的组」同行，用 padding-top 把卡片压到同一水平线；
  // 整行都是单只组时不加（否则每行平白多一截空白）。
  // 占位高度直接量「有组头的组里首张卡顶到组顶的距离」（组头高 + 组头下间距 + 组内上内边距），
  // 不用 offsetHeight 取整，否则 1600 宽度下会和组内卡片差 1px。
  const hdr = list.querySelector(':scope > .fund-group:not(.fund-group-single) > .fund-group-header');
  if (!hdr) return;
  const hg = hdr.parentElement;
  const hCard = hg.querySelector('.fund-card');
  if (hCard) {
    // 单只组的卡顶 = 组顶 + padding-top + 组内 .fund-group-body 的上内边距（2px），所以占位要扣掉后者
    const bodyPad = parseFloat(getComputedStyle(hg.querySelector('.fund-group-body')).paddingTop) || 0;
    const d = hCard.getBoundingClientRect().top - hg.getBoundingClientRect().top;
    list.style.setProperty('--fg-hdr-h', Math.max(0, d - bodyPad).toFixed(2) + 'px');
  }
  const rows = new Map();
  gs.forEach(g => {
    const y = Math.round(g.getBoundingClientRect().top);
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y).push(g);
  });
  rows.forEach(row => {
    if (row.some(g => !g.classList.contains('fund-group-single'))) {
      row.forEach(g => { if (g.classList.contains('fund-group-single')) g.classList.add('single-pad'); });
    }
  });
}
let _fundGroupResizeRaf = 0;
window.addEventListener('resize', () => {
  if (_fundGroupResizeRaf) return;
  _fundGroupResizeRaf = requestAnimationFrame(() => { _fundGroupResizeRaf = 0; layoutFundGroups(); });
});

function getPEStats() {
  // 汇总包含当前客户名下的所有基金（持仓中 + 已退出），全面反映投资总览
  // 用 getActiveFunds 而不是全局 funds：基金页/总览的统计口径必须跟客户走
  const allFunds = getActiveFunds();
  const holdingFunds = allFunds.filter(f => getCustomerStatus(f) === 'holding');
  let totalCost = 0, totalFloating = 0, totalRealized = 0, totalPerfFee = 0, totalRealizedPerfFee = 0;
  allFunds.forEach(f => {
    const c = calcFund(f, currentCustomerId);
    totalCost += c.totalCost;      // 累计投入本金（含已退出基金）
    totalFloating += c.totalFloating; // 浮动盈亏（仅持仓中基金有）
    totalRealized += c.totalRealized; // 已实现盈亏（含退出基金的分红+资本利得）
    totalPerfFee += c.totalPerfFee;   // 累计业绩报酬（含持仓浮动计提）
    totalRealizedPerfFee += c.totalRealizedPerfFee; // 仅来自已退出批次的业绩报酬
  });
  const netGain = totalFloating + totalRealized - totalPerfFee;
  return { count: allFunds.length, holdingCount: holdingFunds.length, totalCost, totalFloating, totalRealized, totalPerfFee, totalRealizedPerfFee, netGain };
}

// 渲染单个基金的批次明细（无表头，扁平紧凑）
function renderBatchRows(f, type) {
  const batches = f.batches || [];
  if (batches.length === 0) return '';
  const latestNav = Number(f.latestNav) || 0;
  const dividends = f.dividends || [];
  const perfFeeRate = (Number(f.perfFee) || 0) / 100;
  const batchRows = batches.map(b => {
    const r = calcBatch(b, latestNav, dividends, perfFeeRate);
    const grossVal = type === 'floating' ? r.floatingGain
                   : type === 'realized' ? r.realizedGain
                   : r.floatingGain + r.realizedGain;
    // 浮动视图用持仓计提（预估业报），其他用退出计提或合计
    const perfFeeVal = type === 'floating' ? r.perfFee
                     : type === 'realized' ? r.realizedPerfFee
                     : r.perfFee;
    const netVal = grossVal - perfFeeVal;
    const isExitedRow = b.exitNav != null;
    const shares = (b.amount / b.costNav).toFixed(2);
    return `<tr style="background:var(--bg2);font-size:12px;">
      <td style="padding:5px 8px 5px 24px;text-align:left;">
        <span style="color:var(--text3);font-size:11px;">${b.date}</span>
        ${isExitedRow
          ? `<span style="background:var(--green-bg);color:var(--green);padding:1px 5px;border-radius:3px;font-size:9px;margin-left:6px;">退出</span>`
          : `<span style="background:var(--accent-soft);color:var(--accent);padding:1px 5px;border-radius:3px;font-size:9px;margin-left:6px;">持仓</span>`}
      </td>
      <td style="padding:5px 8px;text-align:right;color:var(--text2);">${fmtWan(b.amount)}万</td>
      <td style="padding:5px 8px;text-align:right;color:var(--text2);">${shares}份</td>
      <td style="padding:5px 8px;text-align:right;color:var(--text2);">${b.costNav.toFixed(3)}</td>
      <td style="padding:5px 8px;text-align:right;">${pnlSpan(grossVal)}</td>
      <td style="padding:5px 8px;text-align:right;color:var(--yellow);">${perfFeeVal > 0 ? '-' + fmtWan(perfFeeVal) : '-'}</td>
      <td style="padding:5px 8px;text-align:right;font-weight:600;">${pnlSpan(netVal)}</td>
    </tr>`;
  }).join('');
  return `<td colspan="4" style="padding:0;">
    <table style="width:100%;border-collapse:collapse;margin-left:8px;border-left:2px solid var(--accent-line);">
      <tbody>${batchRows}</tbody>
    </table>
  </td>`;
}

let pnlDetailExpanded = {};

function openPnlDetail(type) {
  const stats = getPEStats();
  // 这里必须跟 getPEStats 的口径一致：同一客户、且换成客户视角的拷贝。
  // 原实现直接拿全局 funds，两个后果：①客户视图下列出全部客户的基金，
  // 但上方合计只统计当前客户，行列对不上；②渲染批次明细读顶层 f.batches，
  // 账套化之后顶层为空，展开箭头消失、明细空白。
  // 全部客户视图没有「单一账套」可读，批次要取所有账套的并集（旧结构基金顶层还有一份，
  // 且迁移时与账套共用同一数组引用，所以必须按 id 去重，否则展开会看到重复批次）。
  const allFunds = getActiveFunds().map(f => {
    if (currentCustomerId) return getFundView(f);
    const seen = new Set();
    const merged = Object.values(f.customers || {})
      .flatMap(cd => cd.batches || [])
      .concat(f.batches || [])
      .filter(b => b && b.id && !seen.has(b.id) && seen.add(b.id));
    return { ...f, batches: merged };
  });

  let title = '', sub = '';
  if (type === 'floating') {
    title = '合计浮动盈亏';
    sub = '持仓中基金若此刻退出，预估将产生的业绩报酬';
  } else if (type === 'realized') {
    title = '合计已实现盈亏';
    sub = '已退出基金的分红 + 资本利得（费前）';
  } else {
    title = '合计净盈亏';
    sub = '浮动 + 已实现 - 业绩报酬 = 真实到手收益';
  }

  // 按基金拆解
  const fundRows = allFunds.map(f => {
    const c = calcFund(f, currentCustomerId);
    const rowPerfFee = type === 'floating' ? c.totalPerfFee
                     : type === 'realized' ? c.totalRealizedPerfFee
                     : c.totalPerfFee;
    const grossVal = type === 'floating' ? c.totalFloating
                   : type === 'realized' ? c.totalRealized
                   : c.totalGain;
    const netVal = type === 'floating' ? c.totalFloating - rowPerfFee
                 : type === 'realized' ? c.totalRealized - rowPerfFee
                 : c.netGain;
    const statusLabel = f.status === 'holding' ? `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--accent);margin-right:6px;vertical-align:middle;"></span>` : f.status === 'tracking' ? `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;border:1.5px solid var(--text3);margin-right:6px;vertical-align:middle;"></span>` : `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--green);margin-right:6px;vertical-align:middle;"></span>`;
    const hasData = grossVal !== 0 || rowPerfFee > 0;
    const showRow = type === 'floating' || hasData;
    if (!showRow) return '';
    const isExpanded = pnlDetailExpanded[f.id + '_' + type];
    const expandIcon = (f.batches && f.batches.length > 0) ? (isExpanded ? '▼' : '▶') : '';
    return `<tr style="cursor:pointer;">
      <td style="text-align:left;padding:8px 12px;" onclick="toggleFundBatches('${f.id}','${type}',this)">${statusLabel} ${f.name} <span style="color:var(--text3);font-size:11px;">${expandIcon}</span></td>
      <td style="text-align:right;padding:8px 12px;">${pnlSpan(grossVal)}</td>
      <td style="text-align:right;padding:8px 12px;color:var(--yellow);">${rowPerfFee > 0 ? '-' + fmtWan(rowPerfFee) : '-'}</td>
      <td style="text-align:right;padding:8px 12px;font-weight:600;">${pnlSpan(netVal)}</td>
    </tr>
    <tr id="batch-${f.id}-${type}" style="display:none;">${renderBatchRows(f, type)}</tr>`;
  }).join('');

  const body = document.getElementById('pnl-detail-body');
  const statsPerfFee = type === 'floating' ? stats.totalPerfFee
                     : type === 'realized' ? (stats.totalRealizedPerfFee || 0)
                     : stats.totalPerfFee;
  const topGross = type === 'floating' ? stats.totalFloating
                  : type === 'realized' ? stats.totalRealized
                  : stats.totalFloating + stats.totalRealized;
  const topNet = type === 'floating' ? stats.totalFloating - statsPerfFee
               : type === 'realized' ? stats.totalRealized - statsPerfFee
               : stats.netGain;
  const headerGrossLabel = type === 'floating' ? '浮动盈亏（费前）' : type === 'realized' ? '已实现盈亏（费前）' : '总费前收益';
  const headerNetLabel = type === 'floating' ? '扣业报' : '费后净收益';
  body.innerHTML = `
    <div style="margin-bottom:16px;">
      <div style="font-size:16px;font-weight:700;margin-bottom:4px;">${title}</div>
      <div style="font-size:12px;color:var(--text3);">${sub}</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:20px;">
      <div style="background:var(--bg3);border-radius:8px;padding:14px;text-align:center;">
        <div style="font-size:12px;color:var(--text3);margin-bottom:4px;">${type === 'floating' ? '浮动盈亏' : type === 'realized' ? '已实现盈亏' : '总费前收益'}</div>
        <div style="font-size:20px;font-weight:700;${pnlColor(topGross)}">${pnlSign(topGross)}${fmtWan(topGross)}</div>
      </div>
      <div style="background:var(--bg3);border-radius:8px;padding:14px;text-align:center;">
        <div style="font-size:12px;color:var(--text3);margin-bottom:4px;">${type === 'floating' ? '预估业绩报酬' : '业绩报酬'}</div>
        <div style="font-size:20px;font-weight:700;color:var(--yellow);">${statsPerfFee > 0 ? '-' + fmtWan(statsPerfFee) : '-'}</div>
      </div>
      <div style="background:var(--accent-soft);border-radius:8px;padding:14px;text-align:center;border:1px solid var(--accent-line);">
        <div style="font-size:12px;color:var(--text3);margin-bottom:4px;">${type === 'floating' ? '扣业报后净值' : '费后净收益'}</div>
        <div style="font-size:20px;font-weight:700;${pnlColor(topNet)}">${pnlSign(topNet)}${fmtWan(topNet)}</div>
      </div>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:12px;">
      <thead>
        <tr style="border-bottom:2px solid var(--border);">
          <th style="text-align:left;padding:6px 12px;color:var(--text3);font-weight:600;">基金名称</th>
          <th style="text-align:right;padding:6px 12px;color:var(--text3);font-weight:600;">${headerGrossLabel}</th>
          <th style="text-align:right;padding:6px 12px;color:var(--text3);font-weight:600;">${type === 'floating' ? '预估业报' : '业绩报酬'}</th>
          <th style="text-align:right;padding:6px 12px;color:var(--text3);font-weight:600;">${headerNetLabel}</th>
        </tr>
      </thead>
      <tbody>
        ${fundRows}
        <tr style="border-top:2px solid var(--border);font-weight:700;">
          <td style="padding:10px 12px;">合计</td>
          <td style="text-align:right;padding:10px 12px;">${pnlSpan(topGross)}</td>
          <td style="text-align:right;padding:10px 12px;color:var(--yellow);">${statsPerfFee > 0 ? '-' + fmtWan(statsPerfFee) : '-'}</td>
          <td style="text-align:right;padding:10px 12px;">${pnlSpan(topNet)}</td>
        </tr>
      </tbody>
    </table>
    <div style="margin-top:12px;font-size:12px;color:var(--text3);text-align:center;">
      💡 点击基金名称展开批次明细
    </div>
  `;

  openModal('modal-pnl-detail');
}

function toggleFundBatches(fundId, type, td) {
  const key = fundId + '_' + type;
  pnlDetailExpanded[key] = !pnlDetailExpanded[key];
  const row = document.getElementById('batch-' + fundId + '-' + type);
  if (row) {
    row.style.display = pnlDetailExpanded[key] ? 'table-row' : 'none';
  }
  const icon = td.querySelector('span');
  if (icon) icon.textContent = pnlDetailExpanded[key] ? '▼' : '▶';
}

function pnlSpan(val) {
  return `<span class="${pnlClass(val)}">${val >= 0 ? '+' : ''}${fmtWan(val)}</span>`;
}

function pnlColor(val) { return pnlClass(val).includes('text-red') ? 'color:var(--red);' : (pnlClass(val).includes('text-green') ? 'color:var(--green);' : 'color:var(--text);'); }
function pnlSign(val) { return val >= 0 ? '+' : ''; }

// ============================================================
// DETAIL PANEL — 统一支持基金 / 股票 / 期货
// ============================================================
let currentDetailFundId = null;
let currentDetailStockId = null;
let currentDetailFuturesId = null;

function openDetail(fundId) {
  const fund = funds.find(f => f.id === fundId);
  if (!fund) return;
  // 头部展示的业绩报酬/状态是账套级字段，取当前客户视角（fund 顶层是旧结构兜底值）
  const view = getFundView(fund);
  currentDetailFundId = fundId;
  currentDetailStockId = null;
  currentDetailFuturesId = null;

  document.getElementById('detail-fund-name').textContent = fund.name;
  document.getElementById('detail-fund-meta').textContent =
    `${view.company || ''} · ${view.strategy || ''}${view.perfFee > 0 ? ` · 业绩报酬 ${view.perfFee}%` : ''} · ${view.status === 'holding' ? '持仓中' : view.status === 'tracking' ? '跟踪中' : '已退出'}`;
  // 显示基金专用按钮
  document.getElementById('btn-detail-edit').style.display = '';
  document.getElementById('btn-detail-edit').dataset.fundId = fundId;
  document.getElementById('btn-detail-edit').dataset.action = 'edit-fund';
  document.getElementById('btn-detail-delete').style.display = '';
  document.getElementById('btn-detail-delete').dataset.fundId = fundId;
  document.getElementById('btn-detail-delete').dataset.action = 'delete-fund';

  renderFundDetailBody(fund);

  document.getElementById('detail-overlay').classList.add('open');
  document.getElementById('detail-panel').classList.add('open');
}

function openStockDetailPanel(stockId) {
  const raw = stocks.find(s => s.id === stockId);
  if (!raw) return;
  const stock = getStockView(raw);   // 客户视角：status/trades 换成当前客户的
  currentDetailFundId = null;
  currentDetailStockId = stockId;
  currentDetailFuturesId = null;

  document.getElementById('detail-fund-name').textContent = stock.name;
  document.getElementById('detail-fund-meta').textContent = `${stock.code} · ${stock.market || 'A股'} · ${stock.status === 'holding' ? '持仓中' : stock.status === 'watchlist' ? '自选池' : '已卖出'}`;
  // 显示股票操作按钮
  document.getElementById('btn-detail-edit').style.display = '';
  document.getElementById('btn-detail-edit').dataset.stockId = stockId;
  document.getElementById('btn-detail-edit').dataset.action = 'edit-stock';
  document.getElementById('btn-detail-delete').style.display = '';
  document.getElementById('btn-detail-delete').dataset.stockId = stockId;
  document.getElementById('btn-detail-delete').dataset.action = 'delete-stock';

  renderStockDetailBody(stock);

  document.getElementById('detail-overlay').classList.add('open');
  document.getElementById('detail-panel').classList.add('open');
}

function openFuturesDetailPanel(futuresId) {
  const rawF = futures.find(x => x.id === futuresId);
  if (!rawF) return;
  const f = getFuturesView(rawF);    // 方向与流水都按当前客户
  currentDetailFundId = null;
  currentDetailStockId = null;
  currentDetailFuturesId = futuresId;

  const dirMeta = futuresDirMeta(f.direction, false);
  const dirLabel = dirMeta.label;
  const dirColor = dirMeta.color;
  document.getElementById('detail-fund-name').textContent = f.name;
  document.getElementById('detail-fund-meta').innerHTML = `${f.code || ''} · ×${f.multiplier || 1} · <span style="color:${dirColor};font-weight:600;">${dirLabel}</span> · ${f.status === 'holding' ? '持仓中' : f.status === 'watchlist' ? '关注中' : '已平仓'}`;
  // 显示期货操作按钮
  document.getElementById('btn-detail-edit').style.display = '';
  document.getElementById('btn-detail-edit').dataset.futuresId = futuresId;
  document.getElementById('btn-detail-edit').dataset.action = 'edit-futures';
  document.getElementById('btn-detail-delete').style.display = '';
  document.getElementById('btn-detail-delete').dataset.futuresId = futuresId;
  document.getElementById('btn-detail-delete').dataset.action = 'delete-futures';

  renderFuturesDetailBody(f);

  document.getElementById('detail-overlay').classList.add('open');
  document.getElementById('detail-panel').classList.add('open');
}

function closeDetail() {
  document.getElementById('detail-overlay').classList.remove('open');
  document.getElementById('detail-panel').classList.remove('open');
  currentDetailFundId = null;
  currentDetailStockId = null;
  currentDetailFuturesId = null;
}

function renderFundDetailBody(rawFund) {
  // 客户视图：用拷贝渲染（batches/status/perfFee 取当前客户账套）。
  // 原来是在 fund 上就地镜像并写 _saved* 备份，详情页和列表页各备份一次会互相覆盖。
  const fund = getFundView(rawFund);
  const calc = calcFund(fund, currentCustomerId);
  const batches = fund.batches || [];
  const dividends = fund.dividends || [];
  const latestNav = Number(fund.latestNav) || 0;

  const body = document.getElementById('detail-body');

  // 汇总信息
  const summaryHtml = `
    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">合计投入本金</div>
        <div class="info-value big">${fmtWan(calc.totalCost)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">合计持仓份额</div>
        <div class="info-value big">${fmt(calc.totalShares, 4)} 万份</div>
      </div>
      <div class="info-item">
        <div class="info-label">加权平均成本净值</div>
        <div class="info-value">${fmt(calc.avgCostNav, 4)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">最新净值</div>
        <div class="info-value">${latestNav ? fmt(latestNav, 4) : '--'} <span style="font-size:12px;color:var(--text3);">${fund.navDate || ''}</span></div>
      </div>
      <div class="info-item">
        <div class="info-label">浮动盈亏</div>
        <div class="info-value ${pnlClass(calc.totalFloating)}">${calc.totalFloating >= 0 ? '+' : ''}${fmtWan(calc.totalFloating)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">已实现盈亏（分红+退出）</div>
        <div class="info-value ${pnlClass(calc.totalRealized)}">${calc.totalRealized >= 0 ? '+' : ''}${fmtWan(calc.totalRealized)}</div>
      </div>
      ${fund.perfFee > 0 ? `<div class="info-item">
        <div class="info-label">业绩报酬（${fund.perfFee}%）</div>
        <div class="info-value" style="color:var(--yellow);">-${fmtWan(calc.totalPerfFee)}</div>
      </div>` : ''}
      <div class="info-item">
        <div class="info-label">总净盈亏</div>
        <div class="info-value ${pnlClass(calc.netGain)}" style="font-size:18px;">${calc.netGain >= 0 ? '+' : ''}${fmtWan(calc.netGain)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">净收益率</div>
        <div class="info-value ${pnlClass(calc.totalGainPct)}" style="font-size:18px;">${fmtPct(calc.totalGainPct)}</div>
      </div>
    </div>
  `;

  // 操作按钮
  const actionsHtml = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
      <button class="btn btn-primary btn-sm" data-action="add-batch" data-fund-id="${fund.id}">新增申购批次</button>
      <button class="btn btn-success btn-sm" data-action="add-dividend" data-fund-id="${fund.id}">记录分红</button>
      <button class="btn btn-secondary btn-sm" data-action="nav-history" data-fund-id="${fund.id}">净值历史</button>
      ${getCustomerStatus(fund) === 'tracking' ? `<button class="btn btn-secondary btn-sm" data-action="to-holding" data-fund-id="${fund.id}">→ 移入持仓</button>` : ''}
      ${getCustomerStatus(fund) === 'holding' ? `<button class="btn btn-secondary btn-sm" data-action="to-exited" data-fund-id="${fund.id}">→ 标记退出</button>` : ''}
      <button class="btn btn-secondary btn-sm" onclick="exportFundReport('${fund.id}')">诊断报告</button>
      <button class="btn btn-secondary btn-sm" onclick="downloadFundReport('${fund.id}')">下载报告</button>
    </div>
  `;

  // 绩效指标（四组：收益能力 / 投资性价比 / 抗风险能力 / 超额能力）
  // 数值全部来自 calcPerformance；超额类指标需要先绑定基准，否则显示 --
  let perfHtml = '';
  const benchKey = getFundBenchKey(fund.id);
  const benchRes = resolveBenchMark(benchKey);
  const perf = calcPerformance(fund, null, null, benchRes ? benchRes.navs : null);
  if (perf) {
    const rfRate = parseFloat(localStorage.getItem('perf_rf_rate')) || 0.03;
    const cell = (label, value, note, colorCls) => `
      <div>
        <div style="font-size:11px;color:var(--text3);">${label}</div>
        <div class="${colorCls || ''}" style="font-size:17px;font-weight:700;margin-top:2px;line-height:1.3;">${value}</div>
        ${note ? `<div style="font-size:11px;color:var(--text3);margin-top:2px;line-height:1.5;">${note}</div>` : ''}
      </div>`;
    const group = (title, color, inner) => `
      <div class="card" style="padding:0;overflow:hidden;margin-bottom:12px;">
        <div style="padding:7px 12px;border-bottom:1px solid var(--border);background:var(--bg3);font-size:12px;font-weight:600;color:${color};">${title}</div>
        <div style="padding:12px;display:grid;grid-template-columns:repeat(3,1fr);gap:14px 10px;">${inner}</div>
      </div>`;

    const numCls = v => v == null ? 'text-gray' : (v >= 0 ? 'text-red' : 'text-green');
    const r2 = v => (v == null || !isFinite(v)) ? '--' : fmt(v, 2);

    // 基准选择器：写入 fund_bench_map_v1，刷新后仍生效
    const idxList = (typeof loadBenchIndexes === 'function') ? loadBenchIndexes() : [];
    const fundOpts = (typeof funds !== 'undefined' ? funds : [])
      .filter(x => String(x.id) !== String(fund.id) && (x.navHistory || []).length >= 2);
    let benchOpts = '<option value="">-- 未绑定（超额类指标不可算）--</option>';
    if (idxList.length) {
      benchOpts += '<optgroup label="指数">' + idxList.map(b =>
        `<option value="idx:${b.id}"${benchKey === 'idx:' + b.id ? ' selected' : ''}>${b.name}</option>`).join('') + '</optgroup>';
    }
    if (fundOpts.length) {
      benchOpts += '<optgroup label="其他基金">' + fundOpts.map(f =>
        `<option value="fund:${f.id}"${benchKey === 'fund:' + f.id ? ' selected' : ''}>${f.name}</option>`).join('') + '</optgroup>';
    }
    const benchLine = `
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap;">
        <label style="font-size:12px;color:var(--text3);">对标基准：</label>
        <select onchange="onFundBenchChange('${fund.id}', this.value)"
                style="padding:5px 8px;border:1px solid var(--border);border-radius:6px;font-size:12px;background:var(--bg2);color:var(--text);max-width:240px;">
          ${benchOpts}
        </select>
        <button class="btn btn-secondary btn-sm" onclick="openBenchManager()">管理基准数据</button>
        ${benchRes
          ? `<span style="font-size:12px;color:var(--text3);">基准 ${benchRes.navs.length} 点 · 与基金对齐 ${perf.alignedCount} 个区间</span>`
          : `<span style="font-size:12px;color:var(--yellow);">未绑定基准：Beta / Alpha / 捕获率 / 超额指标无法计算 ·
               <button id="bench-quick-btn" class="btn btn-sm" style="padding:1px 8px;font-size:12px;border:1px solid var(--border);border-radius:5px;background:var(--bg2);color:var(--accent);cursor:pointer;"
                       onclick="quickInstallPreset('${fund.id}')">载入内置宽基</button>
               <span id="bench-quick-msg" style="margin-left:6px;color:var(--text3);"></span></span>`}
      </div>`;

    const hasBench = benchRes && perf.alignedCount >= 2;

    perfHtml = `
    <div class="section-title">绩效分析</div>
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
      <label style="font-size:12px;color:var(--text3);">无风险利率：</label>
      <input type="number" id="rf-rate-input" value="${(rfRate * 100).toFixed(2)}" min="0" max="20" step="0.1"
             style="width:68px;padding:4px 6px;border:1px solid var(--border);border-radius:6px;font-size:12px;text-align:center;"
             onchange="onRfRateChange(this.value)" />
      <span style="font-size:12px;color:var(--text3);">%（用于夏普、Alpha 计算，默认 3%）</span>
    </div>
    ${benchLine}

    ${group('① 收益能力', 'var(--red)', [
      cell('区间总收益', fmtPct(perf.totalReturn), `${perf.startDate} → ${perf.endDate}`, numCls(perf.totalReturn)),
      cell('年化收益（复利）', fmtPct(perf.annualizedReturn), `区间 ${perf.years} 年 · 365天复利外推`, numCls(perf.annualizedReturn)),
      cell('年化收益（单利）', perf.annualizedReturnSimple == null ? '--' : fmtPct(perf.annualizedReturnSimple), '区间收益 ÷ 年数，不放大', ''),
      cell('正收益段占比', perf.positiveRate == null ? '--' : fmt(perf.positiveRate * 100, 1) + '%', `${perf.navCount} 个净值点`, ''),
      cell('年化分红收益率', perf.divYieldAnnual == null ? '--' : fmtPct(perf.divYieldAnnual), '含已兑现分红', 'text-yellow'),
      cell('最长连盈天数', perf.maxWinDays == null ? '--' : perf.maxWinDays + ' 天', '连续上涨的最长跨度', ''),
      cell('基准同期年化', hasBench ? fmtPct(perf.benchAnnRet) : '--', hasBench ? `对标 ${benchRes.name}` : '需绑定基准', hasBench ? numCls(perf.benchAnnRet) : 'text-gray'),
      cell('基准同期波动', hasBench ? fmtPctU(perf.benchAnnVol) : '--', '基准年化波动率', ''),
      cell('跟踪误差', hasBench ? fmtPctU(perf.trackingError) : '--', '超额收益的标准差（年化）', '')
    ].join(''))}

    ${group('② 投资性价比', 'var(--accent)', [
      cell('夏普比率', perf.sharpe == null ? 'N/A' : fmt(perf.sharpe, 2), perf.sharpe == null ? '波动率为 0，无法计算' : '(年化−无风险利率) ÷ 波动率', numCls(perf.sharpe)),
      cell('索提诺比率', fmtRatio(perf.sortino), '分母只取下行波动', ''),
      cell('卡玛比率', Math.abs(perf.maxDrawdown || 0) < 1e-12 ? '无回撤' : fmtRatio(perf.calmar), '年化收益 ÷ |最大回撤|', numCls(perf.calmar)),
      cell('Omega 比率', fmtRatio(perf.omegaRatio), '上行总和 ÷ 下行总和，>1 为优', ''),
      cell('盈亏比', fmtRatio(perf.profitLossRatio), '平均上涨段 ÷ 平均下跌段', ''),
      cell('下行风险', perf.downsideRisk == null ? '--' : fmtPctU(perf.downsideRisk), '只算下跌段的波动', '')
    ].join(''))}

    ${group('③ 抗风险能力', 'var(--purple)', [
      cell('最大回撤', fmtPct(perf.maxDrawdown), `${perf.maxDDDate} 触底`, 'text-red'),
      cell('回撤修复耗时', perf.ddRecoveryDays == null ? '尚未修复' : perf.ddRecoveryDays + ' 天', '回到前高所需天数', ''),
      cell('年化波动率', perf.annualizedVol == null ? '--' : fmtPctU(perf.annualizedVol), '对数收益率 · 日历天数年化', ''),
      cell('回撤≥5% 次数', perf.dd5Count == null ? '--' : perf.dd5Count + ' 次', '衡量回撤频度', ''),
      cell('95% VaR', perf.var95 == null ? '--' : fmtPct(perf.var95), '95% 置信度下的单段最大损失', ''),
      cell('最长连亏天数', perf.maxLoseDays == null ? '--' : perf.maxLoseDays + ' 天', '连续下跌的最长跨度', ''),
      cell('最长套牢天数', perf.longestUnderwaterDays == null ? '--' : perf.longestUnderwaterDays + ' 天',
        perf.underwaterPeakDate ? `自 ${perf.underwaterPeakDate} 起未创新高` : '连续不创新高的最长跨度', ''),
      cell('当前套牢天数', perf.currentUnderwaterDays ? perf.currentUnderwaterDays + ' 天' : '已创新高',
        perf.currentUnderwaterDays ? '当前仍在水下' : '净值处于历史最高', ''),
      cell('回撤集中度', perf.dd5Count == null ? '--' : (perf.dd5Count === 0 ? '无显著回撤'
        : (parseFloat(perf.years) < 1 ? `共 ${perf.dd5Count} 次` : `${fmt(perf.dd5Count / parseFloat(perf.years), 1)} 次/年`)),
        parseFloat(perf.years) < 1 ? '区间不足一年，不外推年化' : '5% 以上回撤的年发生频次', '')
    ].join(''))}

    ${group('④ 超额能力（相对基准）', 'var(--cyan)', [
      cell('信息比率', perf.infoRatio == null ? '需绑定基准' : r2(perf.infoRatio), '(基金年化 − 基准年化) ÷ 跟踪误差', numCls(perf.infoRatio)),
      cell('Beta', perf.beta == null ? '--' : r2(perf.beta), '相对基准的波动敏感度，1 为同步', ''),
      cell('Alpha（年化）', perf.alpha == null ? '--' : fmtPct(perf.alpha), 'Jensen：扣除 Beta 补偿后的超额', numCls(perf.alpha)),
      cell('上行捕获率', perf.upCapture == null ? '--' : fmt(perf.upCapture * 100, 0) + '%', `基准上涨 ${perf.upPeriods} 个区间里的跟涨幅度`, perf.upCapture >= 1 ? 'text-red' : ''),
      cell('下行捕获率', perf.downCapture == null ? '--' : fmt(perf.downCapture * 100, 0) + '%', `基准下跌 ${perf.downPeriods} 个区间里的跟跌幅度，越低越好`, perf.downCapture == null ? '' : (perf.downCapture >= 1 ? 'text-green' : 'text-red')),
      cell('超额收益', perf.excessTotalReturn == null ? '--' : fmtPct(perf.excessTotalReturn), '相对净值口径，非两者相减', numCls(perf.excessTotalReturn)),
      cell('超额年化', perf.excessAnnualized == null ? '--' : fmtPct(perf.excessAnnualized), '超额净值曲线的年化', numCls(perf.excessAnnualized)),
      cell('超额最大回撤', perf.excessMaxDrawdown == null ? '--' : fmtPct(perf.excessMaxDrawdown), '超额曲线自身的回撤', 'text-red'),
      cell('超额夏普 / 卡玛', perf.excessSharpe == null ? '--' : `${r2(perf.excessSharpe)} / ${r2(perf.excessCalmar)}`, '超额收益 ÷ 超额波动 / 超额回撤', numCls(perf.excessSharpe))
    ].join(''))}
`;

    // ---- 胜率统计（独立一块，参考排排网口径）----
    if (typeof calcWinRateStats === 'function') {
      const wr = calcWinRateStats(fund, benchRes ? benchRes.navs : null);
      const rowDefs = [
        { k: 'week', label: '周度' },
        { k: 'month', label: '月度' },
        { k: 'quarter', label: '季度' },
        { k: 'year', label: '年度' },
      ];
      const bar = (rate) => {
        if (rate == null) return '<span style="color:var(--text3);">--</span>';
        const pct = Math.max(0, Math.min(1, rate)) * 100;
        const col = rate >= 0.5 ? 'var(--red)' : 'var(--green)';
        return `<div style="display:flex;align-items:center;gap:6px;">
          <div style="flex:1;height:5px;background:var(--bg3);border-radius:3px;overflow:hidden;min-width:40px;">
            <div style="width:${pct.toFixed(0)}%;height:100%;background:${col};border-radius:3px;"></div>
          </div>
          <span style="font-size:12px;font-weight:600;color:${col};min-width:46px;text-align:right;">${(rate * 100).toFixed(1)}%</span>
        </div>`;
      };
      const rows = rowDefs.map(d => {
        const s2 = wr[d.k];
        const sparse = s2.tooSparse
          ? `<span title="净值平均 ${s2.avgDays.toFixed(0)} 天一条，样本不足以支撑${d.label}统计" style="color:var(--yellow);font-size:12px;margin-left:4px;cursor:help;">⚠</span>` : '';
        return `<tr>
          <td style="padding:7px 9px;border-bottom:1px solid var(--border);font-weight:600;white-space:nowrap;">${d.label}${sparse}</td>
          <td class="num" style="padding:7px 8px;border-bottom:1px solid var(--border);">${s2.absPeriods}</td>
          <td class="num" style="padding:7px 8px;border-bottom:1px solid var(--border);color:var(--red);">${s2.absWin}</td>
          <td class="num" style="padding:7px 8px;border-bottom:1px solid var(--border);color:var(--green);">${s2.absLose}</td>
          <td style="padding:7px 8px;border-bottom:1px solid var(--border);width:150px;">${bar(s2.absRate)}</td>
          <td class="num" style="padding:7px 8px;border-bottom:1px solid var(--border);">${s2.exPeriods || '--'}</td>
          <td class="num" style="padding:7px 8px;border-bottom:1px solid var(--border);color:var(--red);">${s2.exPeriods ? s2.exWin : '--'}</td>
          <td class="num" style="padding:7px 8px;border-bottom:1px solid var(--border);color:var(--green);">${s2.exPeriods ? s2.exLose : '--'}</td>
          <td style="padding:7px 8px;border-bottom:1px solid var(--border);width:150px;">${s2.exPeriods
            ? bar(s2.exRate)
            : `<span style="color:var(--text3);">${benchRes ? '样本不足' : '需绑定基准'}</span>`}</td>
        </tr>`;
      }).join('');

      perfHtml += `
    <div class="section-title">胜率统计</div>
    <div class="card" style="padding:0;overflow:hidden;margin-bottom:12px;">
      <div style="padding:7px 12px;border-bottom:1px solid var(--border);background:var(--bg3);font-size:12px;font-weight:600;color:var(--text2);">
        按自然周期统计 · 绝对胜率＝周期收益为正的占比 · 超额胜率＝跑赢基准的占比
      </div>
      <div style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead>
            <tr style="color:var(--text3);font-size:12px;background:var(--bg3);">
              <th style="padding:7px 8px;text-align:left;font-weight:600;">维度</th>
              <th style="padding:7px 8px;text-align:right;font-weight:600;">周期数</th>
              <th style="padding:7px 8px;text-align:right;font-weight:600;">正收益</th>
              <th style="padding:7px 8px;text-align:right;font-weight:600;">负收益</th>
              <th style="padding:7px 8px;text-align:left;font-weight:600;">绝对胜率</th>
              <th style="padding:7px 8px;text-align:right;font-weight:600;">超额周期</th>
              <th style="padding:7px 8px;text-align:right;font-weight:600;">跑赢</th>
              <th style="padding:7px 8px;text-align:right;font-weight:600;">跑输</th>
              <th style="padding:7px 8px;text-align:left;font-weight:600;">超额胜率</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
    }
  } else {
    const navCount = (fund.navHistory || []).length;
    perfHtml = `
    <div class="section-title">绩效分析</div>
    <div class="alert-box" style="margin-bottom:0;">
      ${navCount === 0
        ? '📊 暂无净值历史记录。点击"净值历史"添加至少2条净值数据，即可计算夏普、卡玛、最大回撤等绩效指标。'
        : `📊 净值数据不足。当前 ${navCount} 条，需至少 2 条才能计算绩效指标。`}
    </div>`;
  }

  // 基金评价说明（自动生成）
  let commentaryHtml = '';
  const commentary = generateFundCommentary(fund);
  if (commentary) {
    commentaryHtml = commentary;
  }

  // 净值历史摘要
  const navSummary = (fund.navHistory || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  let navSummaryHtml = '';
  if (navSummary.length > 0) {
    const recentNav = navSummary[0];
    const oldestNav = navSummary[navSummary.length - 1];
    const navChange = oldestNav.nav > 0 ? (recentNav.nav - oldestNav.nav) / oldestNav.nav : 0;
    navSummaryHtml = `
    <div class="section-title">净值走势</div>
    <div style="display:flex;align-items:center;gap:16px;margin-bottom:10px;">
      <div style="text-align:center;">
        <div style="font-size:12px;color:var(--text3);">起始净值</div>
        <div style="font-size:14px;font-weight:700;">${fmt(oldestNav.nav, 4)}</div>
        <div style="font-size:12px;color:var(--text3);">${oldestNav.date}</div>
      </div>
      <div style="flex:1;display:flex;align-items:center;gap:8px;">
        <div style="flex:1;height:3px;background:var(--border);border-radius:2px;position:relative;">
          <div style="position:absolute;left:0;top:-3px;width:10px;height:10px;background:var(--accent);border-radius:50%;"></div>
          <div style="position:absolute;right:0;top:-3px;width:10px;height:10px;background:${navChange >= 0 ? 'var(--red)' : 'var(--green)'};border-radius:50%;"></div>
        </div>
      </div>
      <div style="text-align:center;">
        <div style="font-size:12px;color:var(--text3);">最新净值</div>
        <div style="font-size:14px;font-weight:700;${navChange >= 0 ? 'color:var(--red)' : 'color:var(--green)'}">${fmt(recentNav.nav, 4)}</div>
        <div style="font-size:12px;color:var(--text3);">${recentNav.date}</div>
      </div>
      <div style="text-align:center;padding:8px 12px;background:var(--bg3);border-radius:8px;">
        <div style="font-size:12px;color:var(--text3);">区间涨跌</div>
        <div style="font-size:14px;font-weight:700;${navChange >= 0 ? 'color:var(--red)' : 'color:var(--green)'}">${fmtPct(navChange)}</div>
      </div>
      <button class="btn btn-secondary btn-sm" data-action="nav-history" data-fund-id="${fund.id}">管理净值</button>
    </div>`;
  } else {
    navSummaryHtml = `
    <div class="section-title">净值走势</div>
    <div style="color:var(--text3);font-size:12px;padding:12px 0;">
      暂无净值历史，点击"净值历史"按钮添加
    </div>`;
  }

  // 申购批次明细
  let batchHtml = '';
  if (batches.length === 0) {
    batchHtml = '<div style="color:var(--text3);font-size:12px;padding:12px 0;">暂无申购记录</div>';
  } else {
    const perfFeeRate = (Number(fund.perfFee) || 0) / 100;
    const isFundExited = fund.status === 'exited';
    const rows = batches.map(b => {
      const r = calcBatch(b, latestNav, dividends, perfFeeRate);
      const batchExited = r.isExited || (isFundExited && !b.exitNav);
      const exitTag = batchExited
        ? `<span class="tag tag-gray" style="margin-right:4px;">已退出</span><button class="btn btn-warning btn-sm" data-action="restore-batch" data-fund-id="${fund.id}" data-batch-id="${b.id}" title="撤销退出，恢复持仓">恢复</button>`
        : `<button class="btn btn-success btn-sm" data-action="exit-batch" data-fund-id="${fund.id}" data-batch-id="${b.id}">退出</button>`;
      const exitInfo = batchExited ? `<br><span style="font-size:11px;color:var(--text3);">退出净值:${fmt(b.exitNav || latestNav,4)} 资本利得:${fmtWan(r.realizedGain - r.divGain)}</span>` : '';
      const divInfo = r.divGain > 0 ? `<br><span style="font-size:11px;color:var(--green);">分红:${fmtWan(r.divGain)}</span>` : '';
      return `<tr data-batch-id="${b.id}">
        <td class="editable ${!b.date ? 'empty' : ''}" data-field="date" data-placeholder="日期" contenteditable="true">${b.date || ''}</td>
        <td class="editable" data-field="amount" contenteditable="true">${b.amount}</td>
        <td class="editable" data-field="costNav" contenteditable="true">${fmt(b.costNav, 4)}</td>
        <td class="readonly">${fmt(r.shares, 4)}万份</td>
        <td class="${pnlClass(r.floatingGain)}">${batchExited ? '-' : (r.floatingGain >= 0 ? '+' : '') + fmtWan(Math.abs(r.floatingGain))}</td>
        <td class="${pnlClass(r.realizedGain)}">${r.realizedGain >= 0 ? '+' : ''}${fmtWan(r.realizedGain)}${exitInfo}${divInfo}</td>
        ${fund.perfFee > 0 ? `<td style="color:var(--yellow);font-size:12px;">${r.perfFee > 0 ? '-' + fmtWan(r.perfFee) : '-'}</td>` : ''}
        <td class="${pnlClass(r.netGain)}">${r.netGain >= 0 ? '+' : ''}${fmtWan(r.netGain)}</td>
        <td class="${pnlClass(r.totalGainPct)}">${fmtPct(r.totalGainPct)}</td>
        <td>
          ${exitTag}
          <button class="btn btn-danger btn-sm" style="margin-left:4px;" data-action="del-batch" data-fund-id="${fund.id}" data-batch-id="${b.id}">删</button>
        </td>
      </tr>`;
    }).join('');

    batchHtml = `<div class="batch-table-wrap">
      <table class="batch-table">
        <thead>
          <tr>
            <th>申购日期</th><th>申购金额</th><th>成本净值</th><th>份额</th>
            <th>浮动盈亏</th><th>已实现盈亏</th>
            ${fund.perfFee > 0 ? '<th>业绩报酬</th>' : ''}
            <th>净盈亏</th><th>净收益率</th><th></th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  }

  // 分红明细
  let divHtml = '';
  if (dividends.length === 0) {
    divHtml = '<div style="color:var(--text3);font-size:12px;padding:12px 0;">暂无分红记录</div>';
  } else {
    divHtml = `<div class="dividend-list">${dividends.map(d => {
      // 计算本次分红的实际总金额（基于当前批次）
      let totalDiv = 0;
      const perfFeeRate = (Number(fund.perfFee) || 0) / 100;
      batches.forEach(b => {
        const shares = (Number(b.amount) / Number(b.costNav));
        if (d.date >= (b.date || '')) totalDiv += Number(d.perShare) * shares;
      });
      return `<div class="dividend-item" data-div-id="${d.id}">
        <div>
          <div class="dividend-date editable ${!d.date ? 'empty' : ''}" data-field="date" data-placeholder="日期" contenteditable="true">${d.date || ''}</div>
          <div class="dividend-note editable ${!d.note ? 'empty' : ''}" data-field="note" data-placeholder="备注" contenteditable="true" style="font-size:12px;color:var(--text3);margin-top:2px;outline:none;border-radius:3px;padding:2px 4px;">${d.note || ''}</div>
        </div>
        <div style="text-align:right;">
          <div class="dividend-amount editable" data-field="perShare" contenteditable="true">${fmt(d.perShare, 4)}</div>
          <div class="dividend-total">≈ ${fmtWan(totalDiv)}</div>
        </div>
        <button class="btn btn-danger btn-sm" style="margin-left:12px;" data-action="del-dividend" data-fund-id="${fund.id}" data-div-id="${d.id}">删</button>
      </div>`;
    }).join('')}</div>`;
  }

  body.innerHTML = `
    ${summaryHtml}
    ${actionsHtml}
    <div class="divider"></div>
    ${perfHtml}
    ${commentaryHtml}
    <div class="divider"></div>
    ${navSummaryHtml}
    <div class="divider"></div>
    <div class="section-title">申购批次明细</div>
    ${batchHtml}
    <div class="divider"></div>
    <div class="section-title">分红记录（已实现盈亏来源之一）</div>
    ${divHtml}
    ${fund.note ? `<div class="divider"></div><div class="section-title">备注</div><div style="font-size:13px;color:var(--text2);line-height:1.6;">${fund.note}</div>` : ''}
  `;
}

// ============================================================
// STOCK DETAIL BODY
// ============================================================
function renderStockDetailBody(stock) {
  const calc = calcStockView(stock);
  const trades = (stock.trades || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const floatPct = calc.avgCostTotal > 0 ? (calc.floatingGain / calc.avgCostTotal * 100) : 0;

  const body = document.getElementById('detail-body');

  const summaryHtml = `
    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">当前价</div>
        <div class="info-value big">¥${fmt(stock.price || 0, 2)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">持仓数量</div>
        <div class="info-value big">${calc.qty} 股</div>
      </div>
      <div class="info-item">
        <div class="info-label">成本均价</div>
        <div class="info-value">¥${fmt(calc.avgCost, 3)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">持仓成本总额</div>
        <div class="info-value">${fmtYuan(calc.avgCostTotal)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">当前市值</div>
        <div class="info-value big">${fmtYuan(calc.currentValue)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">浮动盈亏</div>
        <div class="info-value big ${pnlClass(calc.floatingGain)}">${calc.floatingGain >= 0 ? '+' : ''}${fmtYuan(calc.floatingGain)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">浮动收益率</div>
        <div class="info-value big ${pnlClass(floatPct)}">${fmtPct(floatPct / 100)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">已实现盈亏</div>
        <div class="info-value ${pnlClass(calc.realizedGain)}">${calc.realizedGain >= 0 ? '+' : ''}${fmtYuan(calc.realizedGain)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">净盈亏合计</div>
        <div class="info-value big ${pnlClass(calc.netGain)}" style="font-size:18px;">${calc.netGain >= 0 ? '+' : ''}${fmtYuan(calc.netGain)}</div>
      </div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
      <button class="btn btn-success btn-sm" data-action="stock-buy" data-stock-id="${stock.id}">买入</button>
      <button class="btn btn-secondary btn-sm" data-action="stock-sell" data-stock-id="${stock.id}" ${calc.qty <= 0 ? 'disabled' : ''}>卖出</button>
      <button class="btn btn-secondary btn-sm" data-action="stock-history" data-stock-id="${stock.id}">交易记录</button>
      <button class="btn btn-secondary btn-sm" data-action="stock-ai" data-stock-id="${stock.id}">AI 分析</button>
    </div>
  `;

  let tradesHtml = '';
  if (trades.length === 0) {
    tradesHtml = '<div style="color:var(--text3);font-size:12px;padding:12px 0;">暂无交易记录</div>';
  } else {
    tradesHtml = `<div class="batch-table-wrap">
      <table class="batch-table">
        <thead>
          <tr><th>日期</th><th>方向</th><th>价格</th><th>数量</th><th>金额</th><th>备注</th></tr>
        </thead>
        <tbody>${trades.map(t => `<tr>
          <td>${t.date || '--'}</td>
          <td style="color:${t.type === 'buy' ? 'var(--green)' : 'var(--red)'};font-weight:600;">${t.type === 'buy' ? '买入' : '卖出'}</td>
          <td>¥${fmt(t.price, 2)}</td>
          <td>${t.qty}</td>
          <td>${fmtYuan(t.price * t.qty)}</td>
          <td style="color:var(--text3);font-size:12px;">${t.note || '--'}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>`;
  }

  body.innerHTML = `
    ${summaryHtml}
    <div class="divider"></div>
    <div class="section-title">交易记录（${trades.length} 笔）</div>
    ${tradesHtml}
    ${stock.note ? `<div class="divider"></div><div class="section-title">备注</div><div style="font-size:13px;color:var(--text2);line-height:1.6;">${stock.note}</div>` : ''}
  `;
}

// ============================================================
// FUTURES DETAIL BODY
// ============================================================
function renderFuturesDetailBody(f) {
  const calc = calcFuturesView(f);
  const trades = ((f.trades || [])).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const dirMeta = futuresDirMeta(f.direction, false);
  const dirLabel = dirMeta.label;
  const dirColor = dirMeta.color;
  const floatPct = calc.costAccum > 0 ? (calc.floatGain / calc.costAccum * 100) : 0;

  const body = document.getElementById('detail-body');

  /* 多空并存时（全部客户视图下同一合约两个客户方向相反），单值卡片无法表达真实状态：
     「3 手多 + 2 手空」会显示成 5 手，多空浮动互相抵销，均价变成无意义的加权平均。
     所以这种情况下把持仓类指标改成按方向分行的表格，只有当前价与盈亏合计留在卡片上。 */
  const dirGroups = getFuturesDirGroups(f);
  const isMixed = dirGroups.length > 1;

  const singleGrid = `
    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">当前价</div>
        <div class="info-value big">¥${fmt(f.price || 0, 2)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">持仓手数</div>
        <div class="info-value big">${calc.qty} 手</div>
      </div>
      <div class="info-item">
        <div class="info-label">开仓均价</div>
        <div class="info-value">¥${fmt(calc.avgCost, 3)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">保证金占用</div>
        <div class="info-value big">${fmtYuan(calc.margin)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">浮动盈亏</div>
        <div class="info-value big ${pnlClass(calc.floatGain)}">${calc.floatGain >= 0 ? '+' : ''}${fmtYuan(calc.floatGain)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">浮动收益率</div>
        <div class="info-value big ${pnlClass(floatPct)}">${fmtPct(floatPct / 100)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">已平仓盈亏</div>
        <div class="info-value ${pnlClass(calc.realizedGain)}">${calc.realizedGain >= 0 ? '+' : ''}${fmtYuan(calc.realizedGain)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">净盈亏合计</div>
        <div class="info-value big ${pnlClass(calc.netGain)}" style="font-size:18px;">${calc.netGain >= 0 ? '+' : ''}${fmtYuan(calc.netGain)}</div>
      </div>
    </div>`;

  const mixedGrid = `
    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">当前价</div>
        <div class="info-value big">¥${fmt(f.price || 0, 2)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">已平仓盈亏</div>
        <div class="info-value big ${pnlClass(calc.realizedGain)}">${calc.realizedGain >= 0 ? '+' : ''}${fmtYuan(calc.realizedGain)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">净盈亏合计</div>
        <div class="info-value big ${pnlClass(calc.netGain)}">${calc.netGain >= 0 ? '+' : ''}${fmtYuan(calc.netGain)}</div>
      </div>
    </div>
    <div class="section-title" style="margin-top:14px;">分方向持仓（多空并存）</div>
    <div class="batch-table-wrap">
      <table class="batch-table">
        <thead><tr><th>方向</th><th>持仓</th><th>开仓均价</th><th>保证金</th><th>浮动盈亏</th><th>浮动收益率</th></tr></thead>
        <tbody>
          ${dirGroups.map(g => {
            const pct = g.calc.costAccum > 0 ? (g.calc.floatGain / g.calc.costAccum * 100) : 0;
            return `<tr>
              <td style="color:${g.meta.color};font-weight:700;">${g.meta.label}</td>
              <td>${g.calc.qty} 手</td>
              <td>¥${fmt(g.calc.avgCost, 3)}</td>
              <td>${fmtYuan(g.calc.margin)}</td>
              <td class="${pnlClass(g.calc.floatGain)}">${g.calc.floatGain >= 0 ? '+' : ''}${fmtYuan(g.calc.floatGain)}</td>
              <td class="${pnlClass(pct)}">${fmtPct(pct / 100)}</td>
            </tr>`;
          }).join('')}
          <tr style="border-top:2px solid var(--border);font-weight:600;">
            <td>合计</td>
            <td>${calc.qty} 手</td>
            <td style="color:var(--text3);">—</td>
            <td>${fmtYuan(calc.margin)}</td>
            <td class="${pnlClass(calc.floatGain)}">${calc.floatGain >= 0 ? '+' : ''}${fmtYuan(calc.floatGain)}</td>
            <td class="${pnlClass(floatPct)}">${fmtPct(floatPct / 100)}</td>
          </tr>
        </tbody>
      </table>
    </div>`;

  // 合计行的「开仓均价」写 — ：多空并存时加权均价没有交易含义，写了反而误导
  const summaryHtml = `
    ${isMixed ? mixedGrid : singleGrid}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
      <button class="btn btn-success btn-sm" data-action="futures-open" data-futures-id="${f.id}">开仓</button>
      <button class="btn btn-secondary btn-sm" data-action="futures-close" data-futures-id="${f.id}" ${calc.qty <= 0 ? 'disabled' : ''}>平仓</button>
      <button class="btn btn-secondary btn-sm" data-action="futures-history" data-futures-id="${f.id}">成交记录</button>
    </div>
  `;

  let tradesHtml = '';
  if (trades.length === 0) {
    tradesHtml = '<div style="color:var(--text3);font-size:12px;padding:12px 0;">暂无成交记录</div>';
  } else {
    const m = Number(f.multiplier) || 1;
    tradesHtml = `<div class="batch-table-wrap">
      <table class="batch-table">
        <thead>
          <tr><th>日期</th><th>方向</th><th>价格</th><th>手数</th><th>成交额</th><th>备注</th></tr>
        </thead>
        <tbody>${trades.map(t => `<tr>
          <td>${t.date || '--'}</td>
          <td style="color:${t.type === 'open' ? 'var(--red)' : 'var(--green)'};font-weight:600;">${t.type === 'open' ? '开仓' : '平仓'}</td>
          <td>¥${fmt(t.price, 2)}</td>
          <td>${t.qty}</td>
          <td>${fmtYuan(t.price * t.qty * m)}</td>
          <td style="color:var(--text3);font-size:12px;">${t.note || '--'}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>`;
  }

  body.innerHTML = `
    ${summaryHtml}
    <div class="divider"></div>
    <div class="section-title">成交记录（${trades.length} 笔）</div>
    ${tradesHtml}
    ${f.note ? `<div class="divider"></div><div class="section-title">备注</div><div style="font-size:13px;color:var(--text2);line-height:1.6;">${f.note}</div>` : ''}
  `;
}


// 详情页切换对标基准：写持久化映射后原地重渲染（不关弹窗）
function onFundBenchChange(fundId, val) {
  setFundBenchKey(fundId, val);
  const f = (typeof funds !== 'undefined' ? funds : []).find(x => String(x.id) === String(fundId));
  if (f) renderFundDetailBody(f);
}
