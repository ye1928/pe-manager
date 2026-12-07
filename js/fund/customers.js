// ============================================================
// 客户账套管理（CRUD + 切换）
// ============================================================

function refreshCustomerSelect() {
  const sel = document.getElementById('customer-select');
  if (!sel) return;
  sel.innerHTML = '<option value="">全部客户</option>';
  customers.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name;
    sel.appendChild(opt);
  });
  // 以 currentCustomerId 为准，不能沿用 select 上的旧值：
  // 程序里调 switchCustomer / 删除当前客户时，select 还停在上一个客户，
  // 沿用旧值会让"下拉显示张三、数据其实是客户一"
  sel.value = (currentCustomerId && customers.some(c => c.id === currentCustomerId)) ? currentCustomerId : '';
}

function switchCustomer(customerId) {
  currentCustomerId = customerId || null;
  refreshCustomerSelect();
  // 重绘当前页面
  refreshCurrentPage();
}

/**
 * 「全部客户」是只读的汇总视图，任何写入都必须落在某个客户的账套里。
 * 否则批次/分红/状态会写进 fund 顶层字段，而全部客户视图是从 customers[cid] 汇总的，
 * 这笔数据会彻底看不见：实测在全部客户视图下新增 10 万批次后，顶层 batches 从 0 变 1、
 * 各客户账套不变、页面金额不动，reload 之后依然看不见。
 */
function requireCustomer(action) {
  if (currentCustomerId) return true;
  alert('「全部客户」是汇总视图，不能直接' + action + '。\n\n请先在左上角「客户账套」里选择一个具体客户，再操作。');
  return false;
}

/**
 * 按各客户账套的批次情况同步基金状态。
 * 原来只有「批量退出」分支改状态、且只写顶层 fund.status：
 *   - 单批次全额退完后仍是「持仓中」
 *   - 客户账套的 status 从来没被写过，切到客户视图状态是错的
 * tracking（没买过任何批次）的账套不动。
 */
function syncFundCustomerStatus(fund) {
  if (!fund) return;
  const cids = fund.customers ? Object.keys(fund.customers) : [];
  if (!cids.length) {
    fund.status = (fund.batches || []).some(b => !b.exitNav) ? 'holding' : 'exited';
    return;
  }
  cids.forEach(cid => {
    const cd = fund.customers[cid];
    // 「跟踪」批次是观察仓、没有实际出资，不参与状态判定（批量退出分支同样排除它）
    const active = (cd.batches || []).filter(b => b.note !== '跟踪');
    if (!active.length) return;
    cd.status = active.some(b => !b.exitNav) ? 'holding' : 'exited';
  });
  fund.status = cids.some(cid => fund.customers[cid].status === 'holding') ? 'holding' : 'exited';
  // renderPEFund 在客户视图下会备份顶层 status 到 _savedStatus（渲染时临时镜像成客户层值），
  // DB.save 的 hook 再把顶层还原成 _savedStatus —— 不跟着更新，这里算好的聚合状态
  // 会在保存时被打回渲染前的旧值（实测：两个批次全退后顶层仍是 holding）。
  if (fund._savedStatus !== undefined) fund._savedStatus = fund.status;
}

/**
 * 新增基金/股票/期货时填「归属客户」下拉。
 * 原来表单里没有这一项，"全部客户"视图下新建的记录会挂不到任何客户名下，
 * 切到具体客户后直接从列表消失。
 * @param {string} selectId 下拉元素 id
 * @param {string|null} preferredCid 默认选中的客户（一般是当前账套）
 */
function fillOwnerSelect(selectId, preferredCid) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  if (!customers || customers.length === 0) {
    sel.innerHTML = '<option value="">（暂无客户）</option>';
    sel.disabled = true;
    return;
  }
  sel.innerHTML = customers.map(c =>
    `<option value="${c.id}">${c.name}</option>`
  ).join('');
  const want = (preferredCid && customers.some(c => c.id === preferredCid))
    ? preferredCid
    : customers[0].id;
  sel.value = want;
  // 只有一个客户时没得选，直接锁死省得误改
  sel.disabled = customers.length <= 1;
}

function openCustomerManager() {
  renderCustomerList();
  document.getElementById('modal-customer').classList.add('open');
}

function renderCustomerList() {
  const list = document.getElementById('customer-list');
  if (!list) return;
  if (customers.length === 0) {
    list.innerHTML = '<div style="padding:16px;text-align:center;color:var(--text3);">暂无客户</div>';
    return;
  }
  list.innerHTML = customers.map(c => {
    const fundCount = funds.filter(f => f.customers?.[c.id]).length;
    return `<div class="customer-row" data-customer-id="${c.id}">
      <div style="flex:1;">
        <div style="font-weight:600;font-size:14px;">${c.name}</div>
        <div style="font-size:12px;color:var(--text3);">${fundCount} 只基金 · ${c.note || ''}</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="editCustomer('${c.id}')" style="margin-right:4px;">编辑</button>
      <button class="btn btn-danger btn-sm" onclick="deleteCustomer('${c.id}')">删除</button>
    </div>`;
  }).join('');
}

function openAddCustomer() {
  document.getElementById('customer-form-title').textContent = '新增客户';
  document.getElementById('customer-name').value = '';
  document.getElementById('customer-note').value = '';
  document.getElementById('customer-edit-id').value = '';
  document.getElementById('modal-customer-form').classList.add('open');
}

function editCustomer(id) {
  const c = customers.find(x => x.id === id);
  if (!c) return;
  document.getElementById('customer-form-title').textContent = '编辑客户';
  document.getElementById('customer-name').value = c.name;
  document.getElementById('customer-note').value = c.note || '';
  document.getElementById('customer-edit-id').value = id;
  document.getElementById('modal-customer-form').classList.add('open');
}

function saveCustomer() {
  const name = document.getElementById('customer-name').value.trim();
  const note = document.getElementById('customer-note').value.trim();
  const editId = document.getElementById('customer-edit-id').value;
  if (!name) { alert('请输入客户名称'); return; }

  if (editId) {
    const c = customers.find(x => x.id === editId);
    if (c) { c.name = name; c.note = note; }
  } else {
    customers.push({ id: uuid(), name, note, createdAt: new Date().toISOString() });
  }
  DB.save('customers_v1', customers);
  closeModal('modal-customer-form');
  renderCustomerList();
  refreshCustomerSelect();
}

/** 客户 id → 显示名，找不到就退回 id（删客户/删共享标的时用来列影响范围） */
function customerNameById(cid) {
  const c = (typeof customers !== 'undefined' ? customers : []).find(x => x.id === cid);
  return c ? c.name : cid;
}

function deleteCustomer(id) {
  const c = customers.find(x => x.id === id);
  if (!c) return;

  // 删客户前先算清影响，确认框里逐条列出。
  // 原提示写的是「该客户关联的基金数据不会删除，但不再归属此客户」——
  // 实际 funds/stocks/futures 里会留下 customers[cid] 但 cid 已不存在，
  // 金额从此在任何视图都不可见，等于永久孤儿数据。
  const stripped = [];   // 还有其他客户持有 → 只摘掉这个账套
  const removed = [];    // 没有任何其他客户持有 → 整条删除
  const scan = (list, kind) => (list || []).forEach(x => {
    if (!x.customers?.[id]) return;
    const others = Object.keys(x.customers).filter(cid => cid !== id);
    (others.length ? stripped : removed).push(`${kind}「${x.name}」`);
  });
  scan(funds, '基金');
  scan(stocks, '股票');
  scan(futures, '期货');

  const lines = [`确定删除客户"${c.name}"？`];
  if (stripped.length) {
    lines.push(`\n以下标的仅移除该客户账套（其他客户仍持有）：\n  ${stripped.join('\n  ')}`);
  }
  if (removed.length) {
    lines.push(`\n以下标的删除后没有任何客户账套，将被一并彻底删除：\n  ${removed.join('\n  ')}`);
  }
  if (!stripped.length && !removed.length) lines.push('\n该客户名下没有关联账套。');
  lines.push('\n此操作不可撤销。');
  if (!confirm(lines.join(''))) return;

  // 先清账套，再删客户，最后统一清理没有主人的标的
  funds.forEach(f => { if (f.customers?.[id]) delete f.customers[id]; });
  stocks.forEach(s => { if (s.customers?.[id]) delete s.customers[id]; });
  futures.forEach(f => { if (f.customers?.[id]) delete f.customers[id]; });
  funds = funds.filter(f => !f.customers || Object.keys(f.customers).length > 0);
  stocks = stocks.filter(s => !s.customers || Object.keys(s.customers).length > 0);
  futures = futures.filter(f => !f.customers || Object.keys(f.customers).length > 0);

  customers = customers.filter(x => x.id !== id);
  DB.save('customers_v1', customers);

  if (currentCustomerId === id) {
    currentCustomerId = null;
    refreshCustomerSelect();
  }
  DB.save('funds_v2', funds);
  DB.save('stocks_v2', stocks);
  DB.save('futures_v2', futures);

  renderCustomerList();
  refreshCurrentPage();
}
