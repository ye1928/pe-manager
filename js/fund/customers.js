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

function deleteCustomer(id) {
  const c = customers.find(x => x.id === id);
  if (!c || !confirm(`确定删除客户"${c.name}"？\n该客户关联的基金数据不会删除，但不再归属此客户。`)) return;
  customers = customers.filter(x => x.id !== id);
  DB.save('customers_v1', customers);
  if (currentCustomerId === id) {
    currentCustomerId = null;
    refreshCustomerSelect();
  }
  renderCustomerList();
  refreshCurrentPage();
}
