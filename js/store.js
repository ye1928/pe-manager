// ============================================================
// DATA STORE
// ============================================================
const DB = {
  load(key, def) {
    try { return JSON.parse(localStorage.getItem(key)) || def; } catch { return def; }
  },
  save(key, data) {
    // 这里原本有一段「保存 funds_v2 前把 fund.batches/status/perfFee 同步回当前客户」的
    // 钩子，配着 renderPEFund 的 _saved* 镜像一起工作：渲染时把顶层字段替换成客户层值，
    // 保存时再把这个值反写进客户账套、然后用备份还原顶层。
    // 现在渲染改成读 getFundView 的拷贝（不再改 fund 对象），写操作也全部显式落到
    // fund.customers[cid]（见 currentFundLedger），落盘时 data 里的顶层字段就是真实值，
    // 不需要任何「反写 + 还原」。把这个钩子删掉，避免它把顶层真值覆盖成某个客户的值。
    // 写入 localStorage。
    // 原实现无异常保护：配额超限时 setItem 抛错，但调用方仍会提示"保存成功"，造成静默丢数据。
    // 这里改为捕获异常 + 明确告警 + 返回布尔值，让调用方能判断是否真的保存成功。
    try {
      localStorage.setItem(key, JSON.stringify(data));
      return true;
    } catch (err) {
      const isQuota = err && (
        err.name === 'QuotaExceededError' ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22 || err.code === 1014
      );
      console.error('[DB.save] 写入失败：', key, err);
      const hint = isQuota
        ? '浏览器本地存储空间已满（通常在 5MB 左右）。\n\n请先「导出备份」，再清理部分历史净值或旧数据后重试。'
        : '写入本地存储时出错：' + (err && err.message ? err.message : '未知错误') +
          '\n\n本次修改【没有】保存成功，请先「导出备份」，不要关闭页面。';
      try { alert('⚠️ 保存失败\n\n' + hint); } catch (e) { /* 忽略告警失败 */ }
      return false;
    }
  }
};

// 数据结构
// funds: [{
//   id, name, company, strategy, perfFee（业绩报酬比例0-100）, status, note, createdAt,
//   latestNav, navDate,
//   batches: [{ id, date, amount(万), costNav, note }],
//   dividends: [{ id, date, perShare, note }],
//   navHistory: [{ id, date, nav, cumNav?, type, note }]  // 历史净值序列，cumNav=导入的累计净值
// }]

// 研报资讯数据结构
// articles: [{
//   id, type(report/wechat), source(来源名称), title, url, date, summary,
//   tags[], sentiment(-1/0/1), relevance(1-5),
//   related(关联的基金/股票), verification({verified, result, date, notes}),
//   createdAt
// }]

let funds = DB.load('funds_v2', []);
let articles = DB.load('articles_v1', []);

// ============================================================
// VOTE HISTORY DATA
// ============================================================
// voteHistory_v1: [{ id, text, type, horizon, createdAt,
//                    avgScore, bullCount, bearCount, neutralCount,
//                    investors: [{ id, name, avatar, avatarBg, style, score, verdict, sentiment }] }]
let voteHistory = DB.load('voteHistory_v1', []);
let currentVoteTab = 'current'; // 'current' | 'history'

// ============================================================
// DECISION ADVISOR DATA
// ============================================================
// decisionHistory_v1: [{ id, question, category, createdAt,
//                        relatedKnowledge: [{ id, title, category, relevance, content }],
//                        analysis: String,
//                        decision: String }]
let decisionHistory = DB.load('decisionHistory_v1', []);

// ============================================================
// STOCK DATA
// ============================================================
// stocks_v2: [{ id, code, name, market, status(holding/watchlist/sold), note,
//               trades: [{ id, type(buy/sell), date, price, qty, note }],
//               createdAt }]
let stocks = DB.load('stocks_v2', []);
let currentStockTab = 'holding';

// ============================================================
// FUTURES DATA
// ============================================================
// futures_v2: [{ id, code, name, multiplier, direction(long/short),
//               status(holding/watchlist/closed), marginRate,
//               trades: [{ id, type(open/close), date, price, qty, note }],
//               createdAt }]
let futures = DB.load('futures_v2', []);
let currentFuturesTab = 'holding';

// ============================================================
// CUSTOMER DATA（客户账套）
// ============================================================
// customers_v1: [{ id, name, note, createdAt }]
let customers = DB.load('customers_v1', []);
let currentCustomerId = null;

// ============================================================
// 数据迁移：现有 fund.batches/dividends → fund.customers
// ============================================================
function migrateFundCustomers() {
  // 如果已有 customers 记录，说明已迁移
  if (!customers || customers.length === 0) {
    // 创建默认客户
    const defaultId = 'default-' + Date.now();
    customers = [{ id: defaultId, name: '默认客户', note: '自动创建的默认客户', createdAt: new Date().toISOString() }];
    DB.save('customers_v1', customers);
    // 迁移现有基金数据
    funds.forEach(f => {
      if (!f.customers) {
        f.customers = {};
        f.customers[defaultId] = {
          batches:   f.batches || [],
          dividends: f.dividends || [],
          perfFee:   f.perfFee,
          status:    f.status || 'holding',
        };
      }
    });
    DB.save('funds_v2', funds);
  }
  // 即使已有客户，也检查每个基金是否有 customers 字段（兼容旧导入数据）
  funds.forEach(f => {
    if (!f.customers || Object.keys(f.customers).length === 0) {
      if (!f.customers) f.customers = {};
      const firstCid = customers[0]?.id;
      if (firstCid) {
        f.customers[firstCid] = {
          batches:   f.batches || [],
          dividends: f.dividends || [],
          perfFee:   f.perfFee,
          status:    f.status || 'holding',
        };
      }
    }
  });
  DB.save('funds_v2', funds);
}
// 保持原来的执行时机（脚本加载即迁移一次）
migrateFundCustomers();

// ============================================================
// 数据迁移：部分退出记录反算（P1-1 份额重复扣减 / P1-2 资本利得丢失）
// ============================================================
// 旧实现往数据里写了两处错：
//  ① 原批次 amount 被改成「剩余份额本金」，calcBatch 再减一次 exitShares → 份额被扣两次；
//  ② 拆出的退出流水 costNav 被设成 exitNav，资本利得恒为 0 → 盈利部分永久丢失。
// 新口径要求：amount 恒为原始申购额、costNav 恒为原始成本净值、退出流水不写 exitShares。
// 下面按旧写法的痕迹反算回原始值，用 fund._exitSchema 标记保证幂等。
function migratePartialExitFix() {
  const r6 = x => Math.round((Number(x) || 0) * 1e6) / 1e6;
  let touched = 0;

  // 批次可能放在基金顶层，也可能在该基金的某个客户账套里（新结构就是后者），
  // 必须逐账套修。只读 f.batches 的话，新结构基金的顶层为空 → 什么都没改却已打了
  // _exitSchema=2 标记，数据永远没机会再修。
  const fixList = (batches) => {
    if (!Array.isArray(batches) || !batches.length) return false;
    const byId = {};
    batches.forEach(b => { if (b.id) byId[b.id] = b; });
    let changed = false;

    // 「原批次 amount 曾被减过」只凭 exitShares 判断不出来：新口径同样是
    // amount 为原始值 + exitShares 累计，两者形态一致。能依赖的伴生痕迹是
    // 旧逻辑一定会生成一条 costNav 被写成 exitNav、且自带 exitShares 的退出流水。
    // 只有找到这条流水，才认定原批次的 amount 被减过并回补。
    const legacyParents = new Set();
    batches.forEach(b => {
      if (!b.partialExitFrom) return;
      if (b.exitShares != null || Number(b.costNav) === Number(b.exitNav)) legacyParents.add(b.partialExitFrom);
    });

    batches.forEach(b => {
      const exitShares = Number(b.exitShares) || 0;

      // ① 原批次（非退出流水）：amount 曾被减去 exitShares × costNav，补回
      if (exitShares > 0 && !b.partialExitFrom && legacyParents.has(b.id)) {
        const costNav = Number(b.costNav) || 1;
        b.amount = r6((Number(b.amount) || 0) + exitShares * costNav);
        changed = true;
      }

      // ② 退出流水：costNav 曾被写成 exitNav，恢复为原批次的原始成本净值并重算本金
      if (b.partialExitFrom) {
        const isLegacy = b.exitShares != null
          || Number(b.costNav) === Number(b.exitNav);
        if (isLegacy) {
          const parent = byId[b.partialExitFrom];
          const origCostNav = parent ? (Number(parent.costNav) || 1) : (Number(b.costNav) || 1);
          const sh = Number(b.exitShares) || r6((Number(b.amount) || 0) / (Number(b.costNav) || 1));
          b.amount = r6(sh * origCostNav);
          b.costNav = origCostNav;
          delete b.exitShares;
          changed = true;
        }
      }
    });
    return changed;
  };

  funds.forEach(f => {
    if (Number(f._exitSchema) >= 2) return;
    // 顶层与客户层可能指向同一个数组（客户视图的 _saved 镜像），按引用去重避免重复加
    const seen = new Set();
    const run = (list) => {
      if (!Array.isArray(list) || seen.has(list)) return false;
      seen.add(list);
      return fixList(list);
    };

    let changed = run(f.batches);
    Object.values(f.customers || {}).forEach(cd => { if (run(cd.batches)) changed = true; });

    f._exitSchema = 2;
    if (changed) touched++;
  });

  if (touched) DB.save('funds_v2', funds);
}
migratePartialExitFix();

// ============================================================
// 数据迁移：分红上提到基金级
// ============================================================
// 旧实现中 saveDividend 写 fund.dividends，而 DB.save 的同步 hook 会把它复制到
// 「当前客户」账套，calcFund 又读 cd.dividends —— 结果分红只属于录入它的那位客户，
// 同一基金的其他持有人完全算不到。现在分红统一存 fund.dividends 一份，
// 各客户在 calcBatch 里按自己持有的份额分摊。
// 这里把散落在各客户账套里的分红合并回基金级（按 id / 日期+每份金额去重），然后清空客户层。
function migrateDividendsToFundLevel() {
  let touched = 0;

  funds.forEach(f => {
    const top = Array.isArray(f.dividends) ? f.dividends.slice() : [];
    const keyOf = d => d.id || `${d.date}|${d.perShare}`;
    const seen = new Set(top.map(keyOf));
    let changed = !Array.isArray(f.dividends);

    Object.values(f.customers || {}).forEach(cd => {
      const list = Array.isArray(cd.dividends) ? cd.dividends : [];
      list.forEach(d => {
        const k = keyOf(d);
        if (!seen.has(k)) { seen.add(k); top.push(d); changed = true; }
      });
      if (list.length) { cd.dividends = []; changed = true; }
    });

    if (changed) { f.dividends = top; touched++; }
  });

  if (touched) DB.save('funds_v2', funds);
}
migrateDividendsToFundLevel();

// ============================================================
// DATA EXPORT / IMPORT (选择性导出/导入)
// ============================================================

// 导出：显示选择模态框
function exportAllData() {
  document.getElementById('modal-export-select').classList.add('open');
}

// 执行选择性导出
function doSelectiveExport() {
  const checkboxes = document.querySelectorAll('.export-cb');
  const selected = {};
  let hasSelection = false;
  checkboxes.forEach(cb => {
    if (cb.checked) { selected[cb.value] = true; hasSelection = true; }
  });
  if (!hasSelection) { alert('请至少选择一个数据类别！'); return; }

  const data = { version: 2, exportedAt: new Date().toISOString(), data: {} };
  if (selected.funds)      data.data.funds       = DB.load('funds_v2', []);
  if (selected.articles)   data.data.articles    = DB.load('articles_v1', []);
  if (selected.stocks)     data.data.stocks      = DB.load('stocks_v2', []);
  if (selected.futures)    data.data.futures     = DB.load('futures_v2', []);
  if (selected.knowledgeBase) data.data.knowledgeBase = DB.load('knowledge_v1', []);
  if (selected.voteHistory)    data.data.voteHistory    = DB.load('voteHistory_v1', []);
  if (selected.decisionHistory) data.data.decisionHistory = DB.load('decisionHistory_v1', []);
  if (selected.calendarEvents) data.data.calendarEvents = DB.load('calendar_events_v1', []);
  if (selected.funds)      data.data.customers   = DB.load('customers_v1', []); // 客户数据随基金一起

  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `投资数据_选择性_${new Date().toISOString().slice(0,10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  closeModal('modal-export-select');
  alert('✅ 选择性导出完成！\n已导出：' + Object.keys(selected).join('、'));
}

// 导入：存储文件并显示选择模态框
let _pendingImportFile = null;
function importAllData(file) {
  // 确定要读取的文件
  const f = file || (() => {
    const inp = document.getElementById('import-file-input');
    return inp && inp.files.length ? inp.files[0] : null;
  })();
  if (!f) return;
  _pendingImportFile = f;

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = JSON.parse(e.target.result);
      if (!data.data) throw new Error('无效的数据格式');
      document.getElementById('import-file-name').textContent = '📁 ' + _pendingImportFile.name;
      ['funds','articles','stocks','futures','knowledgeBase','voteHistory','decisionHistory','calendarEvents'].forEach(key => {
        const cb = document.querySelector(`.import-cb[value="${key}"]`);
        if (cb) cb.checked = (data.data[key] != null);
      });
      document.getElementById('modal-import-select').classList.add('open');
    } catch(err) { alert('文件读取失败：' + err.message); _pendingImportFile = null; }
  };
  reader.readAsText(_pendingImportFile);
}


// 执行选择性导入（合并，不覆盖未选类别）
function doSelectiveImport() {
  if (!_pendingImportFile) { alert('没有待导入的文件！'); return; }
  const checkboxes = document.querySelectorAll('.import-cb');
  const selected = {};
  checkboxes.forEach(cb => { if (cb.checked) selected[cb.value] = true; });
  if (!Object.keys(selected).length) { alert('请至少选择一个数据类别！'); return; }

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = JSON.parse(e.target.result);
      if (!data.data) throw new Error('无效的数据格式');

      // 导入前自动备份（保留最近3份）
      const backupKey = 'backup_' + Date.now();
      const backupData = {
        funds: DB.load('funds_v2', []),
        articles: DB.load('articles_v1', []),
        stocks: DB.load('stocks_v2', []),
        futures: DB.load('futures_v2', []),
        knowledgeBase: DB.load('knowledge_v1', []),
        customers: DB.load('customers_v1', []),
        backupTime: new Date().toLocaleString()
      };
      DB.save(backupKey, backupData);
      cleanupOldBackups(3);

      // 导入方式：merge（只补新增）/ overwrite（同 ID 覆盖）
      // 原来只有合并一种，且不管有没有真的写进去都提示「导入完成」。
      // 本地已存在同 ID 时（最常见的场景：把本机导出的备份再导回来），
      // 25 条全部被跳过，界面却显示成功，用户看到的就是「导入了但数据没更新」。
      const modeInput = document.querySelector('input[name="import-mode"]:checked');
      const mode = modeInput ? modeInput.value : 'merge';
      const apply = mode === 'overwrite' ? upsertById : mergeById;
      const lines = [];
      let totalAdded = 0, totalUpdated = 0;
      const take = (key, rows, label) => {
        if (!rows || !rows.length) return;
        const s = apply(key, rows);
        totalAdded += s.added;
        totalUpdated += s.updated || 0;
        lines.push(`${label}：新增 ${s.added}` + (mode === 'overwrite' ? `，覆盖 ${s.updated}` : `，跳过 ${s.kept}`));
      };

      // 合并导入（只处理选中的类别）
      if (selected.funds && data.data.funds) {
        take('funds_v2', data.data.funds, '基金');
        if (data.data.customers) take('customers_v1', data.data.customers, '客户');
      }
      if (selected.articles && data.data.articles) {
        take('articles_v1', data.data.articles, '资讯');
      }
      if (selected.stocks && data.data.stocks) {
        take('stocks_v2', data.data.stocks, '股票');
      }
      if (selected.futures && data.data.futures) {
        take('futures_v2', data.data.futures, '期货');
      }
      if (selected.knowledgeBase && data.data.knowledgeBase) {
        take('knowledge_v1', data.data.knowledgeBase, '知识库');
      }
      if (selected.voteHistory && data.data.voteHistory) {
        take('voteHistory_v1', data.data.voteHistory, '投票历史');
      }
      if (selected.decisionHistory && data.data.decisionHistory) {
        take('decisionHistory_v1', data.data.decisionHistory, '决策历史');
      }
      if (selected.calendarEvents && data.data.calendarEvents) {
        take('calendar_events_v1', data.data.calendarEvents, '日历事件');
      }

      // 重新加载
      funds = DB.load('funds_v2', []);
      articles = DB.load('articles_v1', []);
      stocks = DB.load('stocks_v2', []);
      futures = DB.load('futures_v2', []);
      knowledgeBase = DB.load('knowledge_v1', []);
      voteHistory = DB.load('voteHistory_v1', []);
      decisionHistory = DB.load('decisionHistory_v1', []);
      calendarEvents = DB.load('calendar_events_v1', []);
      customers = DB.load('customers_v1', []);

      // 导入的备份可能是旧格式（基金/股票/期货没有 customers 账套），
      // 不在这里补跑迁移，这些记录在任何客户视图下都会被「无账套」过滤掉，
      // 表现成「导入成功但数据不见了」。四个迁移都是幂等的，对新格式数据无副作用。
      runAllMigrations();
      // 迁移会改写 funds/stocks/futures，重新指向最新落盘结果
      funds = DB.load('funds_v2', []);
      stocks = DB.load('stocks_v2', []);
      futures = DB.load('futures_v2', []);
      customers = DB.load('customers_v1', []);

      closeModal('modal-import-select');
      _pendingImportFile = null;
      refreshCurrentPage();
      let msg = (mode === 'overwrite' ? '✅ 选择性导入完成（覆盖同 ID）' : '✅ 选择性导入完成（合并）')
        + '\n' + (lines.length ? lines.join('\n') : '（所选类别在文件中为空）');
      if (totalAdded === 0 && totalUpdated === 0) {
        msg += '\n\n⚠️ 数据没有任何变化：本地已有同 ID 的记录，'
             + (mode === 'overwrite' ? '且文件内容与本地相同。' : '而「合并」不会改写它们。')
             + (mode === 'overwrite' ? '' : '\n如需用文件内容替换这些记录，请重新导入并选择「覆盖同 ID」。');
      } else {
        msg += `\n\n本次共新增 ${totalAdded} 条` + (mode === 'overwrite' ? `、覆盖 ${totalUpdated} 条` : '') + '。';
      }
      msg += '\n💡 导入前的数据已自动备份（localStorage 中 backup_ 开头的键），需要回退可在开发者工具里恢复。';
      alert(msg);
    } catch (err) {
      alert('导入失败：' + err.message);
    }
  };
  reader.readAsText(_pendingImportFile);
}

/**
 * 按 id 合并：只补充本地没有的记录，已存在的原样保留。
 * 返回 {added, kept} —— 调用方要把条数如实报给用户，否则同 ID 全命中时
 * 界面会提示「导入完成」而数据毫无变化，用户根本不知道发生了什么。
 */
function mergeById(key, incoming) {
  const existing = DB.load(key, []);
  const idSet = new Set(existing.map(item => item.id));
  const stat = { added: 0, kept: 0 };
  incoming.forEach(item => {
    if (!item.id || !idSet.has(item.id)) {
      existing.push(item);
      if (item.id) idSet.add(item.id);
      stat.added++;
    } else {
      stat.kept++;
    }
  });
  DB.save(key, existing);
  return stat;
}

/**
 * 按 id 覆盖：同 id 用文件里的整条记录替换，本地独有的记录保留。
 * 返回 {added, updated}。
 */
function upsertById(key, incoming) {
  const existing = DB.load(key, []);
  const pos = new Map();
  existing.forEach((item, i) => { if (item.id) pos.set(item.id, i); });
  const stat = { added: 0, updated: 0 };
  incoming.forEach(item => {
    if (item.id && pos.has(item.id)) {
      existing[pos.get(item.id)] = item;
      stat.updated++;
    } else {
      existing.push(item);
      if (item.id) pos.set(item.id, existing.length - 1);
      stat.added++;
    }
  });
  DB.save(key, existing);
  return stat;
}

function cleanupOldBackups(keep) {
  const keys = Object.keys(localStorage).filter(k => k.startsWith('backup_')).sort().reverse();
  keys.slice(keep).forEach(k => localStorage.removeItem(k));
}

// ============================================================
// 客户账套辅助函数
// ============================================================

/** 获取当前选中客户下的基金列表 */
function getActiveFunds() {
  if (!currentCustomerId) return funds; // 全部模式
  return funds.filter(f => f.customers?.[currentCustomerId]);
}

/**
 * 基金在某个客户视角下的样子：batches/status/perfFee 换成该客户账套里的值。
 * 返回浅拷贝，**只供读取**；写操作必须显式落到 fund.customers[cid]。
 *
 * 替代原实现：以前是在 renderPEFund / renderFundDetailBody 里把 fund 顶层字段
 * 「就地」替换成客户层值，同时把原值备份进 _savedBatches/_savedStatus/_savedPerfFee，
 * 再靠 DB.save 的 hook 还原。这套镜像带来三个问题：
 *   ① 渲染之后 fund 对象处于「顶层字段 = 某个客户的值」的污染态，任何不经过 DB.save
 *      的读取都会拿到错值；
 *   ② 列表渲染和详情渲染各备份一次，备份层层覆盖，_savedStatus 会被打回旧值
 *      （实测：两个批次全退后顶层仍是 holding）；
 *   ③ 为了让同步结果不被还原覆盖，syncFundCustomerStatus 里还得反向修补 _savedStatus，
 *      补丁叠补丁。
 * 改成返回拷贝后，渲染是纯函数，fund 对象任何时刻都持有真实数据。
 */
function getFundView(fund, customerId) {
  if (!fund) return null;
  const cid = customerId !== undefined ? customerId : currentCustomerId;
  if (!cid) return fund;
  const cd = fund.customers?.[cid];
  if (!cd) return fund;
  return {
    ...fund,
    batches: cd.batches || [],
    status: cd.status || fund.status,
    perfFee: cd.perfFee ?? fund.perfFee,
  };
}

/**
 * 当前客户账套的写入口。所有对 batches/status/perfFee 的修改都必须走这里。
 * 返回 null 表示「没有可写的账套」（全部客户视图，或该基金不属于当前客户）。
 * @param {object} fund 基金原始对象（不是 getFundView 的拷贝）
 * @param {{create?: boolean}} opts create=true 时按需建账套（新增批次/首次买入用）
 */
function currentFundLedger(fund, opts) {
  if (!fund || !currentCustomerId) return null;
  const create = !!(opts && opts.create);
  fund.customers = fund.customers || {};
  let cd = fund.customers[currentCustomerId];
  if (!cd) {
    if (!create) return null;
    cd = fund.customers[currentCustomerId] = { status: 'tracking', batches: [], dividends: [] };
  }
  cd.batches = cd.batches || [];
  return cd;
}

/** 获取当前客户对某只基金的持仓数据（batches, dividends 等） */
function getCustomerData(fund) {
  if (!currentCustomerId) return fund; // 全部模式：返回 fund 本身，兼容旧字段
  const cd = fund.customers?.[currentCustomerId];
  if (cd) return cd;
  return fund; // fallback
}

/** 获取当前客户对某只基金的占位状态 */
function getCustomerStatus(fund) {
  if (!currentCustomerId) return fund.status || 'holding';
  const cd = fund.customers?.[currentCustomerId];
  if (cd) return cd.status || fund.status || 'holding';
  // 基金已有客户账套、但当前客户不在其中 —— 它就是"不属于这个客户"，
  // 不能拿 fund.status 顶替，否则切到新客户后所有基金照旧出现
  if (fund.customers && Object.keys(fund.customers).length > 0) return '';
  return fund.status || 'holding'; // 旧数据（无 customers 结构）：全局共用
}

/** 获取当前客户可用的所有基金 status 列表（用于筛选） */
function getActiveStatuses() {
  if (!currentCustomerId) return ['holding', 'tracking', 'exited'];
  const statuses = new Set();
  getActiveFunds().forEach(f => {
    const s = getCustomerStatus(f);
    if (s) statuses.add(s);
  });
  return [...statuses];
}

// ============================================================
// 股票 / 期货客户账套
// ============================================================
// 和基金同一套思路：顶层保留标的的通用属性（代码、名称、市场、乘数、行情价、
// 保证金率、备注），客户专属的持仓状态与成交流水放进 customers[客户id]。
// 股票 clients 里存 { status, trades }；期货多一个 direction —— 同一合约
// 两个客户一个做多一个做空是合法的，方向不能放在顶层。
function migrateStockFuturesCustomers() {
  if (!customers || !customers.length) return;
  const firstCid = customers[0].id;
  let changedS = false, changedF = false;
  stocks.forEach(s => {
    if (!s.customers || Object.keys(s.customers).length === 0) {
      s.customers = { [firstCid]: { status: s.status || 'watchlist', trades: s.trades || [] } };
      changedS = true;
    }
  });
  futures.forEach(f => {
    if (!f.customers || Object.keys(f.customers).length === 0) {
      f.customers = {
        [firstCid]: {
          status: f.status || 'watchlist',
          direction: f.direction || 'long',
          trades: f.trades || []
        }
      };
      changedF = true;
    }
  });
  if (changedS) DB.save('stocks_v2', stocks);
  if (changedF) DB.save('futures_v2', futures);
}
migrateStockFuturesCustomers();

/** 股票在某个客户视角下的样子：通用属性不动，status/trades 换成该客户的 */
function getStockView(stock, customerId) {
  if (!stock) return null;
  const cid = customerId !== undefined ? customerId : currentCustomerId;
  const owners = Object.keys(stock.customers || {});
  if (!cid) {
    // 全部客户：一条记录代表所有客户，把各客户的流水并起来算。
    // 股票不能做空，合并流水后"累计买入均价"仍成立（卖出必然对应自家的买入），
    // 所以直接合并不影响成本与已实现盈亏。
    if (!owners.length) return stock;
    const trades = [];
    owners.forEach(o => (stock.customers[o].trades || []).forEach(t => trades.push(t)));
    trades.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const statuses = owners.map(o => stock.customers[o].status).filter(Boolean);
    return {
      ...stock,
      trades,
      status: statuses.includes('holding') ? 'holding' : (statuses[0] || 'watchlist'),
      _owners: owners
    };
  }
  const cd = stock.customers?.[cid];
  if (cd) return { ...stock, trades: cd.trades || [], status: cd.status || 'watchlist' };
  if (owners.length) return { ...stock, trades: [], status: '' }; // 不属于该客户
  return stock; // 旧数据（无账套）：全局共用
}

/** 期货在某个客户视角下的样子：方向的来源是客户账套，不是合约本身 */
function getFuturesView(fut, customerId) {
  if (!fut) return null;
  const cid = customerId !== undefined ? customerId : currentCustomerId;
  const owners = Object.keys(fut.customers || {});
  if (!cid) {
    if (!owners.length) return fut;
    const trades = [];
    owners.forEach(o => (fut.customers[o].trades || []).forEach(t => trades.push(t)));
    trades.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const statuses = owners.map(o => fut.customers[o].status).filter(Boolean);
    // 同一合约两个客户一多一空是合法的，合并时不能只挑一个方向显示，
    // 否则"张三做空"的持仓会被标成"多"（数值对、标签错），所以给 'mixed'
    const dirs = [...new Set(owners.map(o => fut.customers[o].direction || 'long'))];
    return {
      ...fut,
      trades,
      status: statuses.includes('holding') ? 'holding' : (statuses[0] || 'watchlist'),
      direction: dirs.length === 1 ? dirs[0] : 'mixed',
      _owners: owners
    };
  }
  const cd = fut.customers?.[cid];
  if (cd) {
    return {
      ...fut,
      trades: cd.trades || [],
      status: cd.status || 'watchlist',
      direction: cd.direction || fut.direction || 'long'
    };
  }
  if (owners.length) return { ...fut, trades: [], status: '' };
  return fut;
}

/** 当前客户名下的股票记录（原始对象，写操作用） */
function getActiveStocks() {
  if (!currentCustomerId) return stocks; // 全部客户
  return stocks.filter(s => s.customers?.[currentCustomerId]);
}

/** 当前客户名下的期货记录（原始对象，写操作用） */
function getActiveFutures() {
  if (!currentCustomerId) return futures;
  return futures.filter(f => f.customers?.[currentCustomerId]);
}

/** 列表/统计统一用这个：拿到的是当前客户视角的股票（含 status/trades） */
function getActiveStockViews() {
  return getActiveStocks().map(s => getStockView(s));
}

function getActiveFuturesViews() {
  return getActiveFutures().map(f => getFuturesView(f));
}

/**
 * 某只股票当前视图下的盈亏。
 * 客户视图：单客户流水直接算。
 * 全部客户：必须按客户分别算再相加。合并流水虽然持仓数没错，但成本会被
 * 加权平均 —— 两个客户同一只股票成本不同时，合并算出的已实现盈亏
 * 与"各客户相加"对不上（例：c1 买10@1600卖11@1700、c2 买10@1650，
 * 合并算出已实现 833，逐客户相加是 1000）。统一成相加，口径才对得住。
 */
function calcStockView(stock, customerId) {
  const cid = customerId !== undefined ? customerId : currentCustomerId;
  if (cid) return calcStock(getStockView(stock, cid));
  const owners = Object.keys(stock.customers || {});
  if (!owners.length) return calcStock(stock);
  const acc = {
    qty: 0, avgCost: 0, avgCostTotal: 0, realizedGain: 0,
    currentValue: 0, floatingGain: 0, netGain: 0, buyQty: 0, sellQty: 0
  };
  owners.forEach(o => {
    const r = calcStock(getStockView(stock, o));
    acc.qty += r.qty || 0;
    acc.realizedGain += r.realizedGain || 0;
    acc.currentValue += r.currentValue || 0;
    acc.floatingGain += r.floatingGain || 0;
    acc.netGain += r.netGain || 0;
    acc.avgCostTotal += r.avgCostTotal || 0;
    acc.buyQty += r.buyQty || 0;
    acc.sellQty += r.sellQty || 0;
  });
  acc.avgCost = acc.qty > 0 ? acc.avgCostTotal / acc.qty : 0;
  return acc;
}

/** 期货汇总口径的零值。按客户合并、按方向合并共用同一套字段清单 */
function emptyFuturesAcc() {
  return { qty: 0, avgCost: 0, avgCostTotal: 0, margin: 0, floatGain: 0, realizedGain: 0, netGain: 0, costAccum: 0, openQty: 0, closeQty: 0 };
}

/**
 * 把单个期货计算结果累加进汇总。
 * 抽成函数是因为「把各个字段逐一相加」这件事原来散在三四处的写法，
 * 每加一个字段就要记得同步所有地方，漏一个就静默算错。
 */
function addFuturesResult(acc, r) {
  acc.qty += r.qty || 0;
  acc.margin += r.margin || 0;
  acc.floatGain += r.floatGain || 0;
  acc.realizedGain += r.realizedGain || 0;
  acc.netGain += r.netGain || 0;
  acc.costAccum += r.costAccum || 0;
  acc.avgCostTotal += (r.avgCost || 0) * (r.qty || 0); // 按手数加权
  acc.openQty += r.openQty || 0;
  acc.closeQty += r.closeQty || 0;
  return acc;
}

/**
 * 期货当前视图下的盈亏。
 * 客户视图：单客户流水直接算。
 * 全部客户：必须按客户分别算再相加 —— 一个客户做多、另一个做空时，
 * 把两边的流水并进一个 trades 数组按同一个方向算盈亏会直接算错。
 */
function calcFuturesView(fut, customerId) {
  const cid = customerId !== undefined ? customerId : currentCustomerId;
  if (cid) return calcFutures(getFuturesView(fut, cid));
  const owners = Object.keys(fut.customers || {});
  if (!owners.length) return calcFutures(fut);
  const acc = emptyFuturesAcc();
  owners.forEach(o => addFuturesResult(acc, calcFutures(getFuturesView(fut, o))));
  acc.avgCost = acc.qty > 0 ? acc.avgCostTotal / acc.qty : 0;
  return acc;
}

/**
 * 按「方向」拆开的期货视图：多空并存时返回两组，各自带独立的持仓/保证金/浮动。
 * 全部客户视图下同一合约「A 客户做多、B 客户做空」是合法状态。合并成一个数会失真：
 * 3 手多 + 2 手空 显示成「5 手」，浮动 +100 与 -200 抵成 -100，方向标签只能写「多空」。
 * 读者既看不出多空各自多少手，也看不出各自赚亏。
 * 单客户视图、或全部客户下方向一致时，只返回一组，调用方按普通单行渲染即可。
 */
function getFuturesDirGroups(fut, customerId) {
  const cid = customerId !== undefined ? customerId : currentCustomerId;
  const pack = (dir, calc) => ({ direction: dir, meta: futuresDirMeta(dir, true), calc });

  if (cid) {
    const v = getFuturesView(fut, cid);
    return [pack(v.direction || 'long', calcFutures(v))];
  }
  const owners = Object.keys(fut.customers || {});
  if (!owners.length) return [pack(fut.direction || 'long', calcFutures(fut))];

  const byDir = new Map();
  owners.forEach(o => {
    const v = getFuturesView(fut, o);
    const dir = v.direction || 'long';
    if (!byDir.has(dir)) byDir.set(dir, emptyFuturesAcc());
    addFuturesResult(byDir.get(dir), calcFutures(v));
  });
  // 固定「多在前、空在后」，否则行序会随客户创建顺序变化，看着像数据在跳
  const dirs = ['long', 'short'].filter(d => byDir.has(d))
    .concat([...byDir.keys()].filter(d => d !== 'long' && d !== 'short'));
  return dirs.map(d => {
    const c = byDir.get(d);
    c.avgCost = c.qty > 0 ? c.avgCostTotal / c.qty : 0;
    return pack(d, c);
  });
}

/** 期货方向的展示文案：多 / 空 / 多空混合（多客户方向不一致时） */
function futuresDirMeta(dir, short) {
  if (dir === 'long') return { label: short ? '多' : '做多', color: 'var(--red)' };
  if (dir === 'short') return { label: short ? '空' : '做空', color: 'var(--green)' };
  return { label: short ? '多空' : '多空混合', color: 'var(--text2)' };
}

/**
 * 重跑全部数据迁移。
 * 用途：导入备份之后必须再跑一遍。备份可能是旧格式（基金/股票/期货没有 customers 账套），
 * 不迁移的话这些记录在任何客户视图下都会因为「无账套」被过滤掉，用户会以为导入丢了数据。
 * 四个迁移函数本身都是幂等的（靠 customers 是否存在、_exitSchema 等标记判断），重复跑无副作用。
 */
function runAllMigrations() {
  [migrateFundCustomers, migratePartialExitFix, migrateDividendsToFundLevel, migrateStockFuturesCustomers]
    .forEach(fn => {
      try { fn(); } catch (e) { console.error('[migrate] ' + (fn.name || 'step') + ' 失败', e); }
    });
}
