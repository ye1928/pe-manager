// ============================================================
// STOCK — CALC
// ============================================================

// 列表搜索：按名称 / 代码 / 市场过滤当前阶段的股票
let stockSearchKeyword = '';
function setStockSearch(v) {
  stockSearchKeyword = v || '';
  renderStockList();
}
function clearStockSearch() {
  stockSearchKeyword = '';
  const el = document.getElementById('stock-search');
  if (el) el.value = '';
  renderStockList();
}

function calcStock(stock) {
  const trades = stock.trades || [];
  if (trades.length === 0) return { qty: 0, avgCost: 0, avgCostTotal: 0, realizedGain: 0, currentValue: 0, floatingGain: 0, netGain: 0, buyQty: 0, sellQty: 0 };

  // 买入/卖出汇总
  let buyTotal = 0, buyQty = 0, sellTotal = 0, sellQty = 0;
  trades.forEach(t => {
    if (t.type === 'buy') { buyTotal += t.price * t.qty; buyQty += t.qty; }
    if (t.type === 'sell') { sellTotal += t.price * t.qty; sellQty += t.qty; }
  });
  const holdQty = buyQty - sellQty; // 持仓数量
  // 必须按「累计买入」算成本，不能用持仓量：清仓后 holdQty=0 会让成本归零，
  // 已实现盈亏就变成全部卖出额（虚高）
  const avgCost = buyQty > 0 ? buyTotal / buyQty : 0; // 累计买入均价
  const avgCostTotal = avgCost * holdQty;
  const currentPrice = Number(stock.price) || 0;
  const currentValue = holdQty * currentPrice; // 市值
  const floatingGain = currentValue - avgCostTotal; // 浮动盈亏
  const realizedGain = sellTotal - (sellQty * avgCost); // 已实现盈亏（卖出收益 - 卖出部分的成本）
  return { qty: holdQty, avgCost, avgCostTotal, realizedGain, currentValue, floatingGain, netGain: floatingGain + realizedGain, buyQty, sellQty };
}

function getStockStats() {
  // 必须按当前客户取；直接用全局 stocks 会让新客户看到上一个客户的持仓和盈亏
  const views = getActiveStockViews();
  const holding = views.filter(s => s.status === 'holding');
  const sold = views.filter(s => s.status === 'sold');
  const totalValue = holding.reduce((a, s) => a + (calcStockView(s).currentValue || 0), 0);
  const totalFloat = holding.reduce((a, s) => a + (calcStockView(s).floatingGain || 0), 0);
  const totalRealized = [...holding, ...sold].reduce((a, s) => a + (calcStockView(s).realizedGain || 0), 0);
  return { totalValue, totalFloat, totalRealized, netGain: totalFloat + totalRealized };
}

function renderStockStats() {
  const stats = getStockStats();
  /* 0 不挂涨跌色：白底上 0.00 飘红会像告警，也不该带 + 号 */
  const pnlClass = n => n > 0 ? 'profit-pos' : n < 0 ? 'profit-neg' : '';
  document.getElementById('stat-stock-value').textContent = fmtYuan(stats.totalValue);
  document.getElementById('stat-stock-float').innerHTML = `<span class="${pnlClass(stats.totalFloat)}">${stats.totalFloat > 0 ? '+' : ''}${fmtYuan(stats.totalFloat)}</span>`;
  document.getElementById('stat-stock-realized').innerHTML = `<span class="${pnlClass(stats.totalRealized)}">${stats.totalRealized > 0 ? '+' : ''}${fmtYuan(stats.totalRealized)}</span>`;
  document.getElementById('stat-stock-pnl').innerHTML = `<span class="${pnlClass(stats.netGain)}">${stats.netGain > 0 ? '+' : ''}${fmtYuan(stats.netGain)}</span>`;
}

function renderStockList() {
  renderStockStats();
  const views = getActiveStockViews();
  const base = views.filter(s => s.status === currentStockTab);
  const kw = stockSearchKeyword.trim().toLowerCase();
  const filtered = kw
    ? base.filter(s => [s.name, s.code, s.market].filter(Boolean).some(v => String(v).toLowerCase().includes(kw)))
    : base;
  const area = document.getElementById('stock-list-area');
  if (filtered.length === 0) {
    // 搜索没命中 ≠ 这个阶段没有股票，两种要说清，否则会被当成数据丢失
    if (kw && base.length) {
      area.innerHTML = `<div class="empty-state"><div class="icon">🔍</div><div class="title">没有匹配「${escapeHtml(kw)}」的股票</div><div class="desc">当前阶段共 ${base.length} 只，试试更短的关键词</div><div style="margin-top:14px;"><button class="btn btn-secondary btn-sm" onclick="clearStockSearch()">清空搜索</button></div></div>`;
    } else {
      const emptyText = currentStockTab === 'holding' ? '暂无持仓股票' : currentStockTab === 'watchlist' ? '暂无自选股票' : '暂无已卖出记录';
      area.innerHTML = `<div class="empty-state"><div class="icon">${currentStockTab === 'holding' ? '📈' : '⭐'}</div><div class="title">${emptyText}</div><div class="desc">点击右上角"新增"添加股票</div></div>`;
    }
    return;
  }
  /* 0 不挂涨跌色：白底上 0.00 飘红会像告警，也不该带 + 号 */
  const pnlClass = n => n > 0 ? 'profit-pos' : n < 0 ? 'profit-neg' : '';
  area.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;">` +
    filtered.map(s => {
      const calc = calcStockView(s);
      const marketVal = calc.currentValue;
      const floatGain = calc.floatingGain;
      const floatPct = calc.avgCostTotal > 0 ? (floatGain / calc.avgCostTotal) : 0; // 小数，fmtPct 内部再乘 100
      return `<div class="card" data-stock-id="${s.id}" style="cursor:pointer;" onclick="openStockDetail('${s.id}')">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
          <div>
            <div style="font-weight:700;font-size:14px;">${s.name}</div>
            <div style="font-size:12px;color:var(--text3);margin-top:2px;">${s.code} · ${s.market}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:12px;font-weight:600;">¥${fmt(s.price, 2)}</div>
            <div style="font-size:12px;color:var(--text3);">成本 ¥${fmt(calc.avgCost, 2)}</div>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:8px;">
          <div style="text-align:center;padding:6px;background:var(--bg3);border-radius:6px;">
            <div style="font-size:11px;color:var(--text3);">持仓</div>
            <div style="font-size:13px;font-weight:600;">${calc.qty}</div>
          </div>
          <div style="text-align:center;padding:6px;background:var(--bg3);border-radius:6px;">
            <div style="font-size:11px;color:var(--text3);">市值</div>
            <div style="font-size:13px;font-weight:600;">${fmtYuan(marketVal)}</div>
          </div>
          <div style="text-align:center;padding:6px;background:var(--bg3);border-radius:6px;">
            <div style="font-size:11px;color:var(--text3);">浮动</div>
            <div style="font-size:13px;font-weight:600;" class="${pnlClass(floatGain)}">${floatGain >= 0 ? '+' : ''}${fmtYuan(floatGain)}</div>
          </div>
        </div>
        ${calc.qty > 0 ? `<div style="font-size:12px;color:${floatGain >= 0 ? 'var(--red)' : 'var(--green)'};">${floatGain >= 0 ? '+' : ''}${fmtPct(floatPct)}</div>` : ''}
        <div style="display:flex;gap:6px;margin-top:8px;">
          <button class="btn btn-success btn-sm" style="flex:1;" data-action="stock-buy" data-stock-id="${s.id}">买入</button>
          <button class="btn btn-secondary btn-sm" style="flex:1;" data-action="stock-sell" data-stock-id="${s.id}" ${calc.qty <= 0 ? 'disabled' : ''}>卖出</button>
          <button class="btn btn-danger btn-sm" data-action="stock-delete" data-stock-id="${s.id}">删</button>
        </div>
      </div>`;
    }).join('') + '</div>';

  // 交易记录（当前客户视角）
  const allTrades = views.flatMap(s => (s.trades || []).map(t => ({ ...t, stockName: s.name, stockId: s.id })));
  allTrades.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const tradeArea = document.getElementById('stock-trade-list');
  if (allTrades.length === 0) {
    tradeArea.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:8px 0;">暂无交易记录</div>';
  } else {
    tradeArea.innerHTML = `<table class="batch-table"><thead><tr><th>日期</th><th>股票</th><th>方向</th><th>价格</th><th>数量</th><th>金额</th><th>备注</th></tr></thead><tbody>` +
      allTrades.slice(0, 30).map(t => `<tr>
        <td>${t.date || '--'}</td>
        <td>${t.stockName}</td>
        <td style="color:${t.type === 'buy' ? 'var(--green)' : 'var(--red)'};font-weight:600;">${t.type === 'buy' ? '买入' : '卖出'}</td>
        <td>¥${fmt(t.price, 2)}</td>
        <td>${t.qty}</td>
        <td>${fmtYuan(t.price * t.qty)}</td>
        <td style="color:var(--text3);font-size:12px;">${t.note || '--'}</td>
      </tr>`).join('') + '</tbody></table>';
  }
}

// 股票卡片点击 → 打开详情面板（不再用 alert）
function openStockDetail(stockId) {
  openStockDetailPanel(stockId);
}

// STOCK CRUD
let currentStockId = null;
let currentStockTradeId = null;

function openAddStock() {
  currentStockId = null;
  document.getElementById('modal-stock-title').textContent = '📈 新增股票';
  document.getElementById('stock-code').value = '';
  document.getElementById('stock-name').value = '';
  document.getElementById('stock-price').value = '';
  document.getElementById('stock-cost').value = '';
  document.getElementById('stock-quantity').value = '';
  document.getElementById('stock-market').value = 'A股';
  document.getElementById('stock-note').value = '';
  document.getElementById('stock-edit-hint').style.display = 'none';
  // 新增时才让选归属客户；编辑不动归属（改归属要把成交流水搬过去，风险高）
  fillOwnerSelect('stock-owner', currentCustomerId);
  document.getElementById('stock-owner-group').style.display = '';
  openModal('modal-stock');
}

function openEditStock(stockId) {
  const s = stocks.find(x => x.id === stockId);
  if (!s) return;
  currentStockId = stockId;
  document.getElementById('modal-stock-title').textContent = '✏️ 编辑股票';
  document.getElementById('stock-code').value = s.code || '';
  document.getElementById('stock-name').value = s.name || '';
  document.getElementById('stock-price').value = s.price || '';
  document.getElementById('stock-cost').value = '';
  document.getElementById('stock-quantity').value = '';
  document.getElementById('stock-market').value = s.market || 'A股';
  document.getElementById('stock-note').value = s.note || '';
  document.getElementById('stock-owner-group').style.display = 'none';
  document.getElementById('stock-edit-hint').innerHTML = '💡 编辑基本信息不会影响交易记录，如需录入新交易请点击卡片内的"买入/卖出"按钮。';
  document.getElementById('stock-edit-hint').style.display = '';
  openModal('modal-stock');
}

function saveStock() {
  const code = document.getElementById('stock-code').value.trim();
  const name = document.getElementById('stock-name').value.trim();
  const price = parseFloat(document.getElementById('stock-price').value) || 0;
  const market = document.getElementById('stock-market').value;
  const note = document.getElementById('stock-note').value.trim();
  // 成本价 / 持仓数量：之前是死输入框（只在打开弹窗时被清空，保存从不读取）。
  // 现在接上：新增时若填了这两项，直接生成一条买入流水，省掉「建完再录一笔交易」。
  const initCost = parseFloat(document.getElementById('stock-cost').value);
  const initQty = parseFloat(document.getElementById('stock-quantity').value);
  if (!code || !name) { uiAlert('请填写股票代码和名称'); return; }

  if (currentStockId) {
    const idx = stocks.findIndex(x => x.id === currentStockId);
    if (idx >= 0) { stocks[idx] = { ...stocks[idx], code, name, price, market, note }; }
  } else {
    // 归属客户：优先表单里选的，其次当前账套。
    // 原来不写 customers，新建的股票不属于任何人，在客户视图里保存后立刻消失。
    const ownerSel = document.getElementById('stock-owner');
    const ownerCid = (ownerSel && ownerSel.value) || currentCustomerId;
    if (!ownerCid) { uiAlert('请选择归属客户（当前是「全部客户」视图）'); return; }
    const hasInit = !isNaN(initCost) && initCost > 0 && !isNaN(initQty) && initQty > 0;
    const initTrades = hasInit
      ? [{ id: uuid(), type: 'buy', date: new Date().toISOString().slice(0, 10), price: initCost, qty: initQty, note: '初始建仓（新增时录入）' }]
      : [];
    const initStatus = hasInit ? 'holding' : 'watchlist';
    stocks.push({
      id: uuid(), code, name, market, price, note,
      status: initStatus, trades: [],
      createdAt: new Date().toISOString(),
      customers: { [ownerCid]: { status: initStatus, trades: initTrades } }
    });
    // 在 A 客户视图下把股票存进 B 客户，视图里看不到它 —— 直接切过去，免得以为丢了
    if (currentCustomerId !== ownerCid) switchCustomer(ownerCid);
  }
  DB.save('stocks_v2', stocks);
  closeModal('modal-stock');
  renderStockList();
}

function deleteStock(stockId) {
  const s = stocks.find(x => x.id === stockId);
  if (!s) return;
  const accounts = s.customers || {};
  const owners = Object.keys(accounts);

  if (currentCustomerId) {
    // 客户视图下只能操作本客户的账套。若这只股票不属于当前客户（正常列表已过滤，
    // 但详情页/外部调用仍可能触达），绝不能落到下面的「整条删除」分支把别人的数据删掉。
    if (!accounts[currentCustomerId]) {
      uiAlert(`当前客户没有"${s.name}"的账套，无法在此视图删除。\n请切到持有它的客户，或切到「全部客户」视图操作。`);
      return;
    }
    // 只摘掉当前客户的账套，别人持有的部分必须保留。
    // 原实现无条件 stocks.filter(...) 整条删除，在客户A视图删一只与客户B共享的股票，
    // 客户B的交易记录和已实现盈亏会一起消失。
    const others = owners.filter(cid => cid !== currentCustomerId);
    const tip = others.length
      ? `确定将股票"${s.name}"从当前客户账套中移除？\n该股票还属于 ${others.map(customerNameById).join('、')}，他们的交易记录会保留。`
      : `确定删除股票"${s.name}"？\n这是它最后一个客户账套，全部交易记录将被彻底删除。`;
    if (!confirm(tip)) return;
    delete accounts[currentCustomerId];
    if (others.length === 0) stocks = stocks.filter(x => x.id !== stockId);
  } else {
    // 全部客户视图（或没有账套结构的旧数据）：整条删除，文案写清影响范围
    const tip = owners.length
      ? `确定删除股票"${s.name}"？\n将从 ${owners.length} 个客户账套（${owners.map(customerNameById).join('、')}）中一并删除，不可撤销。`
      : `确定删除股票"${s.name}"？所有交易记录将一并删除。`;
    if (!confirm(tip)) return;
    stocks = stocks.filter(x => x.id !== stockId);
  }

  DB.save('stocks_v2', stocks);
  renderStockList();
}

/**
 * 这笔交易记在谁名下：
 * 具体客户视图 → 当前客户；全部客户视图 → 该股票唯一的主人；
 * 多个主人又不指定客户时不能猜，让用户先切到具体客户。
 */
function resolveTradeCustomer(record, label) {
  if (currentCustomerId) return currentCustomerId;
  const owners = Object.keys(record.customers || {});
  if (owners.length === 1) return owners[0];
  if (owners.length === 0) return null;
  uiAlert(`「${label}」同时属于 ${owners.length} 个客户，\n请先在右上角切到具体客户账套再录入交易。`);
  return null;
}

function openStockTrade(stockId, type) {
  const s = stocks.find(x => x.id === stockId);
  if (!s) return;
  currentStockTradeId = stockId;
  const t = type === 'buy' ? '买入' : '卖出';
  document.getElementById('modal-stock-trade-title').textContent = `📝 ${s.name} — ${t}`;
  document.getElementById('stock-trade-type').value = type;
  document.getElementById('stock-trade-date').value = new Date().toISOString().slice(0, 10);
  document.getElementById('stock-trade-price').value = s.price || '';
  document.getElementById('stock-trade-qty').value = '';
  document.getElementById('stock-trade-note').value = '';
  document.getElementById('stock-trade-preview').textContent = '';
  openModal('modal-stock-trade');
}

function updateStockTradePreview() {
  const price = parseFloat(document.getElementById('stock-trade-price').value) || 0;
  const qty = parseInt(document.getElementById('stock-trade-qty').value) || 0;
  const type = document.getElementById('stock-trade-type').value;
  const total = price * qty;
  const preview = document.getElementById('stock-trade-preview');
  if (!price || !qty) { preview.textContent = ''; return; }
  preview.innerHTML = `💡 ${type === 'buy' ? '买入' : '卖出'}成交额：<strong>¥${fmt(total, 2)}</strong>（${price}元 × ${qty}股）`;
}

function saveStockTrade() {
  const stock = stocks.find(x => x.id === currentStockTradeId);
  if (!stock) return;
  const type = document.getElementById('stock-trade-type').value;
  const date = document.getElementById('stock-trade-date').value;
  const price = parseFloat(document.getElementById('stock-trade-price').value);
  const qty = parseInt(document.getElementById('stock-trade-qty').value);
  const note = document.getElementById('stock-trade-note').value.trim();
  if (!date || isNaN(price) || price <= 0 || isNaN(qty) || qty <= 0) { uiAlert('请填写完整的交易信息'); return; }

  const cid = resolveTradeCustomer(stock, stock.name);
  if (!cid) return;

  // 流水与状态都记在客户账套里；顶层 trades/status 只作旧数据兼容，不再写入
  stock.customers = stock.customers || {};
  if (!stock.customers[cid]) stock.customers[cid] = { status: 'watchlist', trades: [] };
  const cd = stock.customers[cid];
  cd.trades = cd.trades || [];
  cd.trades.push({ id: uuid(), type, date, price, qty, note });

  // 自动判断状态：按该客户自己的流水算
  const calc = calcStock(getStockView(stock, cid));
  if (calc.qty > 0) cd.status = 'holding';
  else if (cd.status === 'holding') cd.status = 'sold';

  DB.save('stocks_v2', stocks);
  closeModal('modal-stock-trade');
  renderStockList();
  if (currentDetailStockId === stock.id) renderStockDetailBody(getStockView(stock));
}

// ============================================================
