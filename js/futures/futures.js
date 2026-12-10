// ============================================================
// FUTURES — CALC
// ============================================================

// 列表搜索：按合约名 / 品种代码 / 方向过滤当前阶段的合约
let futuresSearchKeyword = '';
function setFuturesSearch(v) {
  futuresSearchKeyword = v || '';
  renderFuturesList();
}
function clearFuturesSearch() {
  futuresSearchKeyword = '';
  const el = document.getElementById('futures-search');
  if (el) el.value = '';
  renderFuturesList();
}

function calcFutures(f) {
  const trades = f.trades || [];
  if (trades.length === 0) return { qty: 0, avgCost: 0, margin: 0, floatGain: 0, realizedGain: 0, netGain: 0, openQty: 0, closeQty: 0 };

  // 按时间排序后处理
  const sorted = [...trades].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  let holdQty = 0, costAccum = 0, realizedGain = 0;
  const mult = Number(f.multiplier) || 1;
  const dir = f.direction || 'long';

  sorted.forEach(t => {
    if (t.type === 'open') {
      holdQty += t.qty;
      costAccum += t.price * t.qty * mult;
    } else {
      // 平仓
      const closeVal = t.price * t.qty * mult;
      const costVal = holdQty > 0 ? costAccum / holdQty * t.qty : 0;
      const gain = dir === 'long' ? closeVal - costVal : costVal - closeVal;
      realizedGain += gain;
      holdQty -= t.qty;
      if (holdQty > 0) costAccum = costAccum / (holdQty + t.qty) * holdQty;
      else costAccum = 0;
    }
  });

  const avgCost = holdQty > 0 ? costAccum / holdQty / mult : 0;
  const currentPrice = Number(f.price) || avgCost;
  const curVal = holdQty * currentPrice * mult;
  const costVal2 = holdQty * avgCost * mult;
  const floatGain = dir === 'long' ? curVal - costVal2 : costVal2 - curVal;
  const marginRate = (Number(f.marginRate) || 10) / 100;
  const margin = holdQty * currentPrice * mult * marginRate;
  return { qty: holdQty, avgCost, margin, floatGain, realizedGain, netGain: floatGain + realizedGain, costAccum: costVal2, openQty: trades.filter(t => t.type === 'open').reduce((a, t) => a + t.qty, 0), closeQty: trades.filter(t => t.type === 'close').reduce((a, t) => a + t.qty, 0) };
}

function getFuturesStats() {
  // 必须按当前客户取；全部客户下按客户分别算再相加（多空方向不能混算）
  const views = getActiveFuturesViews();
  const holding = views.filter(f => f.status === 'holding');
  const closed = views.filter(f => f.status === 'closed');
  const totalMargin = holding.reduce((a, f) => a + (calcFuturesView(f).margin || 0), 0);
  const totalFloat = holding.reduce((a, f) => a + (calcFuturesView(f).floatGain || 0), 0);
  const totalRealized = [...holding, ...closed].reduce((a, f) => a + (calcFuturesView(f).realizedGain || 0), 0);
  return { totalMargin, totalFloat, totalRealized, netGain: totalFloat + totalRealized };
}

function renderFuturesStats() {
  const stats = getFuturesStats();
  /* 0 不挂涨跌色：白底上 0.00 飘红会像告警，也不该带 + 号 */
  const pnlClass = n => n > 0 ? 'profit-pos' : n < 0 ? 'profit-neg' : '';
  document.getElementById('stat-futures-margin').textContent = fmtYuan(stats.totalMargin);
  document.getElementById('stat-futures-float').innerHTML = `<span class="${pnlClass(stats.totalFloat)}">${stats.totalFloat > 0 ? '+' : ''}${fmtYuan(stats.totalFloat)}</span>`;
  document.getElementById('stat-futures-realized').innerHTML = `<span class="${pnlClass(stats.totalRealized)}">${stats.totalRealized > 0 ? '+' : ''}${fmtYuan(stats.totalRealized)}</span>`;
  document.getElementById('stat-futures-pnl').innerHTML = `<span class="${pnlClass(stats.netGain)}">${stats.netGain > 0 ? '+' : ''}${fmtYuan(stats.netGain)}</span>`;
}

function renderFuturesList() {
  renderFuturesStats();
  const views = getActiveFuturesViews();
  const base = views.filter(f => f.status === currentFuturesTab);
  const kw = futuresSearchKeyword.trim().toLowerCase();
  const filtered = kw
    ? base.filter(f => [f.name, f.code, f.market, f.direction].filter(Boolean).some(v => String(v).toLowerCase().includes(kw)))
    : base;
  const area = document.getElementById('futures-list-area');
  if (filtered.length === 0) {
    // 搜索没命中 ≠ 这个阶段没有合约
    if (kw && base.length) {
      area.innerHTML = `<div class="empty-state"><div class="icon">🔍</div><div class="title">没有匹配「${escapeHtml(kw)}」的合约</div><div class="desc">当前阶段共 ${base.length} 个，试试更短的关键词</div><div style="margin-top:14px;"><button class="btn btn-secondary btn-sm" onclick="clearFuturesSearch()">清空搜索</button></div></div>`;
    } else {
      const emptyText = currentFuturesTab === 'holding' ? '暂无持仓合约' : currentFuturesTab === 'watchlist' ? '暂无关注品种' : '暂无已平仓记录';
      area.innerHTML = `<div class="empty-state"><div class="icon">📦</div><div class="title">${emptyText}</div><div class="desc">点击右上角"新增"添加合约</div></div>`;
    }
    return;
  }
  /* 0 不挂涨跌色：白底上 0.00 飘红会像告警，也不该带 + 号 */
  const pnlClass = n => n > 0 ? 'profit-pos' : n < 0 ? 'profit-neg' : '';
  area.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;">` +
    filtered.map(f => {
      const calc = calcFuturesView(f);
      const dirMeta = futuresDirMeta(f.direction, true);
      const dirLabel = dirMeta.label;
      const dirColor = dirMeta.color;
      /* 全部客户视图下同一合约可能一多一空。合并成一行会出现「3 手多 + 2 手空 = 5 手」、
         多空浮动互相抵销、方向只能写「多空」——三个数字全部失真。
         拆成每个方向一行，手数/保证金/浮动各算各的。单方向时仍走原来的三格布局。 */
      const dirGroups = getFuturesDirGroups(f);
      const isMixed = dirGroups.length > 1;
      const metricsHtml = isMixed
        ? `<div style="margin-bottom:8px;">
            <div style="display:grid;grid-template-columns:30px 1fr 1fr 1fr;gap:6px;font-size:11px;color:var(--text3);padding:0 4px 4px;">
              <span></span><span>持仓</span><span>保证金</span><span style="text-align:right;">浮动</span>
            </div>` +
          dirGroups.map(g => `
            <div style="display:grid;grid-template-columns:30px 1fr 1fr 1fr;gap:6px;align-items:center;padding:6px 4px;background:var(--bg3);border-radius:6px;margin-bottom:4px;">
              <span style="font-size:12px;font-weight:700;color:${g.meta.color};">${g.meta.label}</span>
              <span style="font-size:12px;font-weight:600;">${g.calc.qty}手</span>
              <span style="font-size:12px;">${fmtYuan(g.calc.margin)}</span>
              <span style="font-size:12px;font-weight:600;text-align:right;" class="${pnlClass(g.calc.floatGain)}">${g.calc.floatGain >= 0 ? '+' : ''}${fmtYuan(g.calc.floatGain)}</span>
            </div>`).join('') +
          `</div>`
        : `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:8px;">
          <div style="text-align:center;padding:6px;background:var(--bg3);border-radius:6px;">
            <div style="font-size:11px;color:var(--text3);">持仓</div>
            <div style="font-size:13px;font-weight:600;">${calc.qty}手</div>
          </div>
          <div style="text-align:center;padding:6px;background:var(--bg3);border-radius:6px;">
            <div style="font-size:11px;color:var(--text3);">保证金</div>
            <div style="font-size:13px;font-weight:600;">${fmtYuan(calc.margin)}</div>
          </div>
          <div style="text-align:center;padding:6px;background:var(--bg3);border-radius:6px;">
            <div style="font-size:11px;color:var(--text3);">浮动</div>
            <div style="font-size:13px;font-weight:600;" class="${pnlClass(calc.floatGain)}">${calc.floatGain >= 0 ? '+' : ''}${fmtYuan(calc.floatGain)}</div>
          </div>
        </div>
        ${calc.qty > 0 ? `<div style="font-size:12px;color:${calc.floatGain >= 0 ? 'var(--red)' : 'var(--green)'};">开仓均价 ¥${fmt(calc.avgCost, 2)}</div>` : ''}`;
      return `<div class="card" style="cursor:pointer;" onclick="openFuturesDetail('${f.id}')">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
          <div>
            <div style="font-weight:700;font-size:14px;">${f.name}</div>
            <div style="font-size:12px;color:var(--text3);margin-top:2px;">${f.code} · ×${f.multiplier || 1} · <span style="color:${dirColor};font-weight:600;">${dirLabel}</span></div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:12px;font-weight:600;">¥${fmt(f.price || 0, 2)}</div>
            <div style="font-size:12px;color:var(--text3);">保证金率 ${f.marginRate || 10}%</div>
          </div>
        </div>
        ${metricsHtml}
        <div style="display:flex;gap:6px;margin-top:8px;">
          <button class="btn btn-success btn-sm" style="flex:1;" data-action="futures-open" data-futures-id="${f.id}">开仓</button>
          <button class="btn btn-secondary btn-sm" style="flex:1;" data-action="futures-close" data-futures-id="${f.id}" ${calc.qty <= 0 ? 'disabled' : ''}>平仓</button>
          <button class="btn btn-danger btn-sm" data-action="futures-delete" data-futures-id="${f.id}">删</button>
        </div>
      </div>`;
    }).join('') + '</div>';

  // 成交记录（当前客户视角）
  const allTrades = views.flatMap(f => (f.trades || []).map(t => ({ ...t, futName: f.name, futId: f.id })));
  allTrades.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const tradeArea = document.getElementById('futures-trade-list');
  if (allTrades.length === 0) {
    tradeArea.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:8px 0;">暂无成交记录</div>';
  } else {
    const mult = Number(futures.find(x => x.id === allTrades[0]?.futId)?.multiplier) || 1;
    tradeArea.innerHTML = `<table class="batch-table"><thead><tr><th>日期</th><th>合约</th><th>方向</th><th>价格</th><th>手数</th><th>成交额</th><th>备注</th></tr></thead><tbody>` +
      allTrades.slice(0, 30).map(t => {
        const ft = futures.find(x => x.id === t.futId) || {};
        const m = Number(ft.multiplier) || 1;
        return `<tr>
          <td>${t.date || '--'}</td>
          <td>${t.futName}</td>
          <td style="color:${t.type === 'open' ? 'var(--red)' : 'var(--green)'};font-weight:600;">${t.type === 'open' ? '开仓' : '平仓'}</td>
          <td>¥${fmt(t.price, 2)}</td>
          <td>${t.qty}</td>
          <td>${fmtYuan(t.price * t.qty * m)}</td>
          <td style="color:var(--text3);font-size:12px;">${t.note || '--'}</td>
        </tr>`;
      }).join('') + '</tbody></table>';
  }
}

// 期货卡片点击 → 打开详情面板（不再用 alert）
function openFuturesDetail(futuresId) {
  openFuturesDetailPanel(futuresId);
}

// FUTURES CRUD
let currentFuturesId = null;

function openAddFutures() {
  currentFuturesId = null;
  document.getElementById('modal-futures-title').textContent = '📦 新增期货合约';
  document.getElementById('futures-code').value = '';
  document.getElementById('futures-name').value = '';
  document.getElementById('futures-multiplier').value = '';
  document.getElementById('futures-price').value = '';
  document.getElementById('futures-cost').value = '';
  document.getElementById('futures-lots').value = '';
  document.getElementById('futures-margin-rate').value = '';
  document.getElementById('futures-direction').value = 'long';
  document.getElementById('futures-note').value = '';
  document.getElementById('futures-edit-hint').style.display = 'none';
  fillOwnerSelect('futures-owner', currentCustomerId);
  document.getElementById('futures-owner-group').style.display = '';
  openModal('modal-futures');
}

function openEditFutures(futuresId) {
  const f = futures.find(x => x.id === futuresId);
  if (!f) return;
  currentFuturesId = futuresId;
  document.getElementById('modal-futures-title').textContent = '✏️ 编辑期货合约';
  document.getElementById('futures-code').value = f.code || '';
  document.getElementById('futures-name').value = f.name || '';
  document.getElementById('futures-multiplier').value = f.multiplier || '';
  document.getElementById('futures-price').value = f.price || '';
  document.getElementById('futures-cost').value = '';
  document.getElementById('futures-lots').value = '';
  document.getElementById('futures-margin-rate').value = f.marginRate || '';
  document.getElementById('futures-direction').value = getFuturesView(f)?.direction || 'long';
  document.getElementById('futures-note').value = f.note || '';
  document.getElementById('futures-owner-group').style.display = 'none';
  document.getElementById('futures-edit-hint').innerHTML = '💡 编辑基本信息不影响成交记录，如需录入新成交请使用卡片内的"开仓/平仓"按钮。';
  document.getElementById('futures-edit-hint').style.display = '';
  openModal('modal-futures');
}

function saveFutures() {
  const code = document.getElementById('futures-code').value.trim();
  const name = document.getElementById('futures-name').value.trim();
  const multiplier = parseFloat(document.getElementById('futures-multiplier').value) || 1;
  const price = parseFloat(document.getElementById('futures-price').value) || 0;
  const marginRate = parseFloat(document.getElementById('futures-margin-rate').value) || 10;
  const direction = document.getElementById('futures-direction').value;
  const note = document.getElementById('futures-note').value.trim();
  if (!code || !name) { uiAlert('请填写品种代码和名称'); return; }

  if (currentFuturesId) {
    // 方向是客户属性：编辑时只改当前客户这一份，不影响别的客户
    const idx = futures.findIndex(x => x.id === currentFuturesId);
    if (idx >= 0) {
      futures[idx] = { ...futures[idx], code, name, multiplier, price, marginRate, note };
      const cid = currentCustomerId || Object.keys(futures[idx].customers || {})[0];
      const cd = cid && futures[idx].customers?.[cid];
      if (cd) cd.direction = direction;
      else futures[idx].direction = direction; // 旧数据兜底
    }
  } else {
    const ownerSel = document.getElementById('futures-owner');
    const ownerCid = (ownerSel && ownerSel.value) || currentCustomerId;
    if (!ownerCid) { uiAlert('请选择归属客户（当前是「全部客户」视图）'); return; }
    futures.push({
      id: uuid(), code, name, multiplier, price, marginRate, note,
      direction, // 顶层留一份，兼容老代码/导出
      status: 'watchlist', trades: [],
      createdAt: new Date().toISOString(),
      customers: { [ownerCid]: { status: 'watchlist', direction, trades: [] } }
    });
    if (currentCustomerId !== ownerCid) switchCustomer(ownerCid);
  }
  DB.save('futures_v2', futures);
  closeModal('modal-futures');
  renderFuturesList();
}

function deleteFutures(futuresId) {
  const f = futures.find(x => x.id === futuresId);
  if (!f) return;
  const accounts = f.customers || {};
  const owners = Object.keys(accounts);

  if (currentCustomerId) {
    // 同 deleteStock：客户视图下只能操作自己的账套，不属于当前客户就拒绝，
    // 不能落到整条删除把别人的成交记录一起清掉。
    if (!accounts[currentCustomerId]) {
      uiAlert(`当前客户没有"${f.name}"的账套，无法在此视图删除。\n请切到持有它的客户，或切到「全部客户」视图操作。`);
      return;
    }
    const others = owners.filter(cid => cid !== currentCustomerId);
    const tip = others.length
      ? `确定将合约"${f.name}"从当前客户账套中移除？\n该合约还属于 ${others.map(customerNameById).join('、')}，他们的成交记录会保留。`
      : `确定删除合约"${f.name}"？\n这是它最后一个客户账套，全部成交记录将被彻底删除。`;
    if (!confirm(tip)) return;
    delete accounts[currentCustomerId];
    if (others.length === 0) futures = futures.filter(x => x.id !== futuresId);
  } else {
    const tip = owners.length
      ? `确定删除合约"${f.name}"？\n将从 ${owners.length} 个客户账套（${owners.map(customerNameById).join('、')}）中一并删除，不可撤销。`
      : `确定删除合约"${f.name}"？所有成交记录将一并删除。`;
    if (!confirm(tip)) return;
    futures = futures.filter(x => x.id !== futuresId);
  }

  DB.save('futures_v2', futures);
  renderFuturesList();
}

function openFuturesTrade(futuresId, type) {
  const f = futures.find(x => x.id === futuresId);
  if (!f) return;
  currentFuturesId = futuresId;
  document.getElementById('modal-futures-trade-title').textContent = `📝 ${f.name} — ${type === 'open' ? '开仓' : '平仓'}`;
  document.getElementById('futures-trade-type').value = type;
  document.getElementById('futures-trade-date').value = new Date().toISOString().slice(0, 10);
  document.getElementById('futures-trade-price').value = f.price || '';
  document.getElementById('futures-trade-qty').value = '';
  document.getElementById('futures-trade-note').value = '';
  document.getElementById('futures-trade-preview').textContent = '';
  openModal('modal-futures-trade');
}

function updateFuturesTradePreview() {
  const price = parseFloat(document.getElementById('futures-trade-price').value) || 0;
  const qty = parseInt(document.getElementById('futures-trade-qty').value) || 0;
  const type = document.getElementById('futures-trade-type').value;
  const f = futures.find(x => x.id === currentFuturesId);
  if (!f || !price || !qty) { document.getElementById('futures-trade-preview').textContent = ''; return; }
  const mult = Number(f.multiplier) || 1;
  const marginRate = (Number(f.marginRate) || 10) / 100;
  const totalVal = price * qty * mult;
  const margin = totalVal * marginRate;
  document.getElementById('futures-trade-preview').innerHTML = `💡 成交额：<strong>¥${fmt(totalVal, 2)}</strong> | 保证金占用：<strong>¥${fmt(margin, 2)}</strong>（${f.marginRate || 10}%）`;
}

function saveFuturesTrade() {
  const f = futures.find(x => x.id === currentFuturesId);
  if (!f) return;
  const type = document.getElementById('futures-trade-type').value;
  const date = document.getElementById('futures-trade-date').value;
  const price = parseFloat(document.getElementById('futures-trade-price').value);
  const qty = parseInt(document.getElementById('futures-trade-qty').value);
  const note = document.getElementById('futures-trade-note').value.trim();
  if (!date || isNaN(price) || price <= 0 || isNaN(qty) || qty <= 0) { uiAlert('请填写完整的成交信息'); return; }

  const cid = resolveTradeCustomer(f, f.name);
  if (!cid) return;

  // 成交流水与状态记在客户账套里；方向沿用该客户账套里的持仓方向
  f.customers = f.customers || {};
  if (!f.customers[cid]) f.customers[cid] = { status: 'watchlist', direction: f.direction || 'long', trades: [] };
  const cd = f.customers[cid];
  cd.trades = cd.trades || [];
  cd.trades.push({ id: uuid(), type, date, price, qty, note });


  const calc = calcFutures(getFuturesView(f, cid));
  if (calc.qty > 0) cd.status = 'holding';
  else if (cd.trades.some(t => t.type === 'close')) cd.status = 'closed';

  DB.save('futures_v2', futures);
  closeModal('modal-futures-trade');
  renderFuturesList();
  if (currentDetailFuturesId === f.id) renderFuturesDetailBody(getFuturesView(f));
}

// ============================================================
