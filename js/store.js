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
      try { uiAlert('⚠️ 保存失败\n\n' + hint); } catch (e) { /* 忽略告警失败 */ }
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

// ------------------------------------------------------------
// 类别表：导出与导入共用同一份定义。
// 原先导出、导入各写一套 if，两边慢慢偏斜：导出漏了基准指数/基准绑定/预警配置
// （换台电脑基准全丢，信息比率永远「需设定基准」），导入又把客户静默绑在基金上。
// 现在只需要维护这张表。
// ------------------------------------------------------------
const EXPORT_VERSION = 3;
const IMPORT_BACKUP_KEY = 'backup_before_import';

// 设置类特殊：perf_rf_rate 历史上是裸字符串写入的（setItem('perf_rf_rate','0.0300')），
// 若走 DB 的 JSON 包装会存成 '"0.0300"'，读回时 parseFloat 得 NaN、设置静默失效。
// 所以它单独裸读写，其余设置仍走 DB。
function readAppSettings() {
  const s = {};
  const rf = localStorage.getItem('perf_rf_rate');
  if (rf != null) s.rfRate = rf;
  const alerts = DB.load('alerts_cfg_v1', null);
  if (alerts) s.alerts = alerts;
  return s;
}
function writeAppSettings(obj) {
  let ok = true;
  if (obj.rfRate != null) {
    try { localStorage.setItem('perf_rf_rate', String(obj.rfRate)); } catch (e) { ok = false; }
  }
  if (obj.alerts) ok = DB.save('alerts_cfg_v1', obj.alerts) && ok;
  return ok;
}

// ledger:true 表示这条记录带 customers{客户id: 账套}，是「多个客户各有一份」的容器。
// 覆盖导入时不能整条替换，否则会把本地其他客户的持仓一起抹掉（见 applyArrayCategory）。
const DATA_CATEGORIES = {
  funds:           { label: '基金',      kind: 'array',  ledger: true, read: () => DB.load('funds_v2', []),           write: v => DB.save('funds_v2', v) },
  customers:       { label: '客户',      kind: 'array',  read: () => DB.load('customers_v1', []),       write: v => DB.save('customers_v1', v) },
  stocks:          { label: '股票',      kind: 'array',  ledger: true, read: () => DB.load('stocks_v2', []),          write: v => DB.save('stocks_v2', v) },
  futures:         { label: '期货',      kind: 'array',  ledger: true, read: () => DB.load('futures_v2', []),         write: v => DB.save('futures_v2', v) },
  articles:        { label: '资讯',      kind: 'array',  read: () => DB.load('articles_v1', []),        write: v => DB.save('articles_v1', v) },
  knowledgeBase:   { label: '知识库',    kind: 'array',  read: () => DB.load('knowledge_v1', []),       write: v => DB.save('knowledge_v1', v) },
  voteHistory:     { label: '投票历史',  kind: 'array',  read: () => DB.load('voteHistory_v1', []),     write: v => DB.save('voteHistory_v1', v) },
  decisionHistory: { label: '决策历史',  kind: 'array',  read: () => DB.load('decisionHistory_v1', []), write: v => DB.save('decisionHistory_v1', v) },
  calendarEvents:  { label: '日历事件',  kind: 'array',  read: () => DB.load('calendar_events_v1', []), write: v => DB.save('calendar_events_v1', v) },
  benchIndexes:    { label: '基准指数',  kind: 'array',  read: () => DB.load('bench_indexes_v1', []),   write: v => DB.save('bench_indexes_v1', v) },
  benchMap:        { label: '基准绑定',  kind: 'object', read: () => DB.load('fund_bench_map_v1', {}),  write: v => DB.save('fund_bench_map_v1', v) },
  settings:        { label: '设置与预警', kind: 'object', read: readAppSettings, write: writeAppSettings },
};
const ALL_CATEGORY_KEYS = Object.keys(DATA_CATEGORIES);

// 载荷：{ app, version, exportedAt, data: { 类别: 数组或对象 } }
// 「导入前备份」也用同一结构，所以备份本身就是一个可导入的文件。
function buildPayload(keys) {
  const data = {};
  keys.forEach(k => {
    const c = DATA_CATEGORIES[k];
    if (!c) return;
    const v = c.read();
    if (v == null) return;
    const ok = c.kind === 'array'
      ? Array.isArray(v)
      : (typeof v === 'object' && !Array.isArray(v));
    if (!ok) return;
    data[k] = v;
  });
  return { app: 'pe-manager', version: EXPORT_VERSION, exportedAt: new Date().toISOString(), data };
}

function payloadCountText(v) {
  return Array.isArray(v) ? (v.length + ' 条') : (Object.keys(v || {}).length + ' 项');
}

function payloadSummary(data) {
  // 只列真的有数据的类别：导出的文件里空类别会有一串「0 条」，
  // 弹窗里那行小字本来就窄，全列出来会把真正重要的条数淹没。
  const parts = Object.keys(data)
    .filter(k => (Array.isArray(data[k]) ? data[k].length : Object.keys(data[k] || {}).length) > 0)
    .map(k => `${DATA_CATEGORIES[k].label} ${payloadCountText(data[k])}`);
  return parts.length ? parts.join('、') : '无数据';
}

// 本地时间戳。toISOString 是 UTC，早上 8 点前导出会写成前一天；
// 只到日期的话同一天导两次还会重名，浏览器给文件名加 (1)(2)。
function localStamp() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

// 导出：显示选择模态框
function exportAllData() {
  document.getElementById('modal-export-select').classList.add('open');
}

function toggleAllExportCb(on) {
  document.querySelectorAll('.export-cb').forEach(cb => { cb.checked = !!on; });
}

// 执行选择性导出
function doSelectiveExport() {
  const keys = [...document.querySelectorAll('.export-cb')]
    .filter(cb => cb.checked).map(cb => cb.value);
  if (!keys.length) { uiAlert('请至少选择一个数据类别！'); return; }

  // 基金/股票/期货的账套靠 cid 关联客户。只导持仓不导客户，换台电脑后这些账套
  // 找不到主人（客户下拉为空），所有持仓只能挤在「全部客户」里。
  const forced = [];
  if (['funds', 'stocks', 'futures'].some(k => keys.includes(k)) && !keys.includes('customers')) {
    keys.push('customers');
    forced.push('客户');
  }

  const payload = buildPayload(keys);
  const stamp = localStamp();
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `投资数据_选择性_${stamp}.json`;
  a.click();
  URL.revokeObjectURL(url);
  closeModal('modal-export-select');

  // 记录上次导出时间，侧边栏据此提示「距上次备份 N 天」。
  // 数据只存在 localStorage，浏览器清缓存/换设备就没了，但人不会主动记得导出。
  try { localStorage.setItem('last_export_at', String(Date.now())); } catch (e) { /* 忽略 */ }
  if (typeof renderBackupHint === 'function') renderBackupHint();

  uiAlert(`✅ 已导出（约 ${Math.round(blob.size / 1024)} KB）\n${payloadSummary(payload.data)}`
    + (forced.length ? `\n\n已自动带上${forced.join('、')}：持仓账套依赖客户，不带会失去归属。` : '')
    + `\n📄 投资数据_选择性_${stamp}.json`);
}

// 导入：存储文件并显示选择模态框
let _pendingImportFile = null;

/**
 * 解析导入文件，兼容两种来源：
 *   ① 本系统导出/备份（data 包裹）
 *   ② 从开发者工具复制出来的旧备份（扁平键，如 { funds: [...], customers: [...] }）
 * 老备份没有 data 包裹，直接判「格式无效」会让用户以为文件坏了。
 */
function parseImportPayload(text) {
  let obj;
  try { obj = JSON.parse(text); } catch (e) { throw new Error('文件不是合法的 JSON'); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('文件内容不是对象');
  if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) return obj;

  const flat = {};
  ALL_CATEGORY_KEYS.forEach(k => { if (obj[k] != null) flat[k] = obj[k]; });
  if (!Object.keys(flat).length) {
    throw new Error('这不是本系统导出的文件（既没有 data 字段，也没有可识别的数据类别）');
  }
  return { app: obj.app, version: obj.version, exportedAt: obj.exportedAt || obj.backupTime, data: flat };
}

function fmtExportTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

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
      const payload = parseImportPayload(e.target.result);
      // 只勾选文件里真正存在的类别：默认勾上空的类别没有任何意义，
      // 只会让「导入完成但没变化」的困惑多一层。
      ALL_CATEGORY_KEYS.forEach(key => {
        const cb = document.querySelector(`.import-cb[value="${key}"]`);
        if (cb) cb.checked = (payload.data[key] != null);
      });
      // 导入方式每次都回到「合并」：上次选的「覆盖」不该被静默继承。
      const mergeRadio = document.querySelector('input[name="import-mode"][value="merge"]');
      if (mergeRadio) mergeRadio.checked = true;

      document.getElementById('import-file-name').textContent = '📁 ' + _pendingImportFile.name;
      const timeText = payload.exportedAt ? `导出/备份于 ${fmtExportTime(payload.exportedAt)}` : '没有时间标记（旧格式）';
      const meta = document.getElementById('import-file-meta');
      if (meta) meta.textContent = `${timeText} · ${payloadSummary(payload.data)}`;

      const hasLedger = ['funds', 'stocks', 'futures'].some(k => payload.data[k] != null);
      const hasCustomers = payload.data.customers != null;
      const tip = document.getElementById('import-orphan-tip');
      if (tip) {
        tip.style.display = (hasLedger && !hasCustomers) ? 'block' : 'none';
        tip.textContent = '⚠️ 这个文件有持仓但没有客户数据：导入后这些账套找不到归属，只会出现在「全部客户」视图。';
      }

      document.getElementById('modal-import-select').classList.add('open');
    } catch(err) { uiAlert('文件读取失败：' + err.message); _pendingImportFile = null; }
  };
  reader.readAsText(_pendingImportFile);
}


// 把内存变量重新指向落盘结果。导入、还原、迁移之后都要做，否则页面还拿着旧数组。
function reloadAllData() {
  funds = DB.load('funds_v2', []);
  customers = DB.load('customers_v1', []);
  stocks = DB.load('stocks_v2', []);
  futures = DB.load('futures_v2', []);
  articles = DB.load('articles_v1', []);
  knowledgeBase = DB.load('knowledge_v1', []);
  voteHistory = DB.load('voteHistory_v1', []);
  decisionHistory = DB.load('decisionHistory_v1', []);
  calendarEvents = DB.load('calendar_events_v1', []);
}

// 数组类：merge = 只补本地没有的 id；overwrite = 同 id 整条替换（本地独有记录保留）
function applyArrayCategory(cat, incoming, mode, cidMap) {
  const existing = cat.read() || [];
  const stat = { added: 0, kept: 0, updated: 0, ledgerKept: 0, failed: false };
  const map = cidMap || {};
  const remap = cid => map[cid] || cid;
  const pos = new Map();
  existing.forEach((it, i) => { if (it && it.id != null) pos.set(it.id, i); });
  incoming.forEach(it => {
    const hasId = it && it.id != null;
    if (hasId && pos.has(it.id)) {
      if (mode === 'overwrite') {
        const local = existing[pos.get(it.id)];
        // 基金/股票/期货带 customers{客户id: 账套}，是「每个客户各自一份持仓」的容器。
        // 整条替换会连本地其他客户的账套一起抹掉 —— 文件往往只带一个客户的数据
        // （跨设备/跨环境导入时尤其明显），覆盖完那些客户就凭空清仓了。
        // 所以按 cid 合并：文件里的 cid 覆盖同名账套，本地独有的 cid 原样保留。
        if (cat.ledger && local && local.customers && it.customers) {
          const merged = {};
          Object.keys(local.customers).forEach(cid => {
            const to = remap(cid);
            if (!(to in merged)) merged[to] = local.customers[cid];
          });
          const localOnly = Object.keys(merged).filter(cid => !Object.keys(it.customers).some(f => remap(f) === cid));
          Object.keys(it.customers).forEach(cid => { merged[remap(cid)] = it.customers[cid]; });
          stat.ledgerKept += localOnly.length;
          existing[pos.get(it.id)] = { ...it, customers: merged };
        } else {
          existing[pos.get(it.id)] = it;
        }
        stat.updated++;
      } else stat.kept++;
    } else {
      existing.push(it);
      if (hasId) pos.set(it.id, existing.length - 1);
      stat.added++;
    }
  });
  // write 返回 false 表示配额不足等写入失败。不检查的话会给用户报「新增 25 条」，
  // 实际一条都没落盘。
  if (cat.write(existing) === false) stat.failed = true;
  return stat;
}

/**
 * 跨环境导入的「客户 id 对齐」。
 *
 * 账套靠 cid 挂客户，而「默认客户」是程序自动生成的占位符（id = default-<时间戳>）：
 * 换台电脑、清一次浏览器数据、或从旧环境导出的文件，这个 id 必然不同。
 * 直接把文件的基金灌进去，所有账套就挂在一个本地客户下拉里根本选不到的 cid 上 ——
 * 界面上表现为「导入成功了，但一只基金都没有」。
 *
 * 只处理自动客户，真人客户一律不猜：
 *   文件里的 cid 本地没有 + 以 default- 开头 → 对齐到本地那个「正在用的」自动客户。
 * 本地有多个自动客户时（历史上多次导入会攒出好几个「默认客户」），
 * 取被本地持仓引用最多的那个：用户真正常用的默认客户必然是挂账套最多的。
 * 并列或全为 0 时取最早创建的那个。
 *
 * 对齐之后，被清空的自动客户会被 pruneUnusedDefaultCustomers 顺手删掉。
 */
function buildCustomerIdMap(src, localCustomers) {
  const map = {};
  const defaultIds = (localCustomers || [])
    .filter(c => c && /^default-/.test(c.id))
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
    .map(c => c.id);
  if (!defaultIds.length) return map;

  let target = defaultIds[0];
  if (defaultIds.length > 1) {
    const usage = new Map(defaultIds.map(id => [id, 0]));
    [funds, stocks, futures].forEach(list => (list || []).forEach(item => {
      Object.keys((item && item.customers) || {}).forEach(cid => {
        if (usage.has(cid)) usage.set(cid, usage.get(cid) + 1);
      });
    }));
    target = defaultIds.reduce((best, id) => usage.get(id) > usage.get(best) ? id : best, defaultIds[0]);
  }

  const srcIds = new Set();
  ['funds', 'stocks', 'futures'].forEach(k => {
    (src[k] || []).forEach(item => Object.keys((item && item.customers) || {}).forEach(cid => srcIds.add(cid)));
  });
  (src.customers || []).forEach(c => { if (c && c.id) srcIds.add(c.id); });
  // 注意这里不判「本地有没有」：本地可能已经攒着一个同名 but 不同 id 的自动客户
  // （之前几次导入留下的），那种情况下文件里的 cid 照样得并到 target，
  // 否则账套分挂在两个都叫「默认客户」的条目上，用户在其中一个视图下就是空列表。
  srcIds.forEach(cid => {
    if (/^default-/.test(cid) && cid !== target) map[cid] = target;
  });
  return map;
}

/** 按 cid 映射改写账套归属；两个 cid 撞到同一目标时保留先出现的那个账套。 */
function remapLedgerCids(list, cidMap) {
  if (!cidMap || !Object.keys(cidMap).length) return list;
  return (list || []).map(item => {
    if (!item || !item.customers) return item;
    const nc = {};
    Object.keys(item.customers).forEach(cid => {
      const to = cidMap[cid] || cid;
      if (!(to in nc)) nc[to] = item.customers[cid];
    });
    return { ...item, customers: nc };
  });
}

// 对象类（基准绑定、设置）：按「键」合并 / 覆盖，本地独有的键始终保留
function applyObjectCategory(cat, incoming, mode) {
  const existing = cat.read() || {};
  const stat = { added: 0, kept: 0, updated: 0 };
  Object.keys(incoming).forEach(k => {
    const has = Object.prototype.hasOwnProperty.call(existing, k);
    if (has && mode !== 'overwrite') { stat.kept++; return; }
    if (has) stat.updated++; else stat.added++;
    existing[k] = incoming[k];
  });
  cat.write(existing);
  return stat;
}

// 账套引用了本地不存在的客户 id 的数量（导入只带持仓、不带客户时会出现）
function countOrphanLedgers() {
  const ids = new Set((customers || []).map(c => c.id));
  let orphan = 0;
  [funds, stocks, futures].forEach(list => {
    (list || []).forEach(item => {
      Object.keys((item && item.customers) || {}).forEach(cid => { if (!ids.has(cid)) orphan++; });
    });
  });
  return orphan;
}

/**
 * 清掉「自动创建的默认客户」中被任何账套引用不到的那些。
 * migrateFundCustomers 在客户表为空时会无脑建一个「默认客户」（id 以 default- 开头），
 * 所以全新浏览器先打开页面、再导入自带客户的备份，客户下拉里就永远夹着一个空客户，
 * 看起来像导入带进来的脏数据。只删自动生成且无人引用的，用户自己建的客户一律不动。
 */
function pruneUnusedDefaultCustomers() {
  const used = new Set();
  [funds, stocks, futures].forEach(list => {
    (list || []).forEach(item => {
      Object.keys((item && item.customers) || {}).forEach(cid => used.add(cid));
    });
  });
  const before = customers.length;
  customers = customers.filter(c => !(c && /^default-/.test(c.id) && !used.has(c.id)));
  if (customers.length !== before) DB.save('customers_v1', customers);
  return before - customers.length;
}

/**
 * 导入前备份：固定单键，整份快照（与导出文件同结构，因此可直接导入回来）。
 * 原来每次导入写一个 backup_<时间戳> 并保留 3 份 —— 真实数据一份就 1MB+，
 * 三份足以吃光 5MB 配额，于是从第二份起就写不进去，用户以为有 3 个回退点其实一个都没有。
 * 单键覆盖既不会累积，也是「导入前」这一个语义唯一需要的状态。
 */
function savePreImportBackup() {
  const payload = buildPayload(ALL_CATEGORY_KEYS);
  payload.backupTime = new Date().toISOString();
  let ok = DB.save(IMPORT_BACKUP_KEY, payload);
  if (!ok) {
    const legacy = Object.keys(localStorage)
      .filter(k => k.startsWith('backup_') && k !== IMPORT_BACKUP_KEY);
    if (legacy.length && confirm(`本地存储空间不足。\n检测到 ${legacy.length} 份旧版导入备份（backup_ 时间戳），它们是历史快照且已不再使用。\n\n删除旧备份后重试写入本次备份？`)) {
      legacy.forEach(k => { try { localStorage.removeItem(k); } catch (e) { /* 忽略 */ } });
      ok = DB.save(IMPORT_BACKUP_KEY, payload);
    }
  }
  return ok;
}

// 一键还原到导入前的快照
function restorePreImportBackup() {
  const b = DB.load(IMPORT_BACKUP_KEY, null);
  if (!b || !b.data) {
    uiAlert('没有可恢复的「导入前备份」。\n\n每次导入前会自动生成一份，导入过之后这里才有内容。');
    return;
  }
  const when = fmtExportTime(b.backupTime || b.exportedAt) || '未知时间';
  if (!confirm(`把数据整份还原成 ${when} 的备份？\n\n备份内容：${payloadSummary(b.data)}\n\n当前数据会被整份替换（导入之后新增的记录也会消失），这一步本身不可撤销。`)) return;
  let ok = true;
  Object.keys(b.data).forEach(k => {
    const cat = DATA_CATEGORIES[k];
    if (!cat) return;
    if (cat.write(b.data[k]) === false) ok = false;
  });
  reloadAllData();
  if (currentCustomerId && !customers.some(c => c.id === currentCustomerId)) {
    currentCustomerId = null;
    refreshCustomerSelect();
  }
  refreshCurrentPage();
  if (typeof updateStorageSize === 'function') updateStorageSize();
  uiAlert(ok ? '✅ 已还原到导入前的数据。' : '⚠️ 还原时有类别写入失败（多半是空间不足），请立刻导出一次备份。');
}

// 执行选择性导入
function doSelectiveImport() {
  if (!_pendingImportFile) { uiAlert('没有待导入的文件！'); return; }
  const keys = [...document.querySelectorAll('.import-cb')]
    .filter(cb => cb.checked).map(cb => cb.value);
  if (!keys.length) { uiAlert('请至少选择一个数据类别！'); return; }
  const modeInput = document.querySelector('input[name="import-mode"]:checked');
  const mode = modeInput ? modeInput.value : 'merge';

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const payload = parseImportPayload(e.target.result);
      const src = payload.data;

      // 1) 先备份当前全部数据。备份失败必须让用户知情：没有回退点的导入是最危险的。
      const backedUp = savePreImportBackup();
      if (!backedUp && !confirm('⚠️ 无法写入「导入前备份」（本地存储空间不足）。\n\n继续导入后如果没有备份，结果不理想时无法一键回退。\n\n是否仍然继续？')) return;

      // 2) 逐类别写入，每类的真实结果都记下来
      // 先做一次自动客户对齐：文件的 default-<时间戳> 与本地不同时，把账套改挂到本地客户上，
      // 否则导入后所有持仓都归属到一个下拉里选不到的客户，界面看着像没数据。
      const cidMap = buildCustomerIdMap(src, customers);
      const cidMappedCount = Object.keys(cidMap).length;

      const lines = [], problems = [];
      let added = 0, updated = 0, kept = 0, written = 0, ledgerKept = 0;
      const failedCats = [];
      keys.forEach(k => {
        const cat = DATA_CATEGORIES[k];
        if (!cat) return;
        let v = src[k];
        if (v == null) { problems.push(`${cat.label}：文件里没有这一类数据`); return; }
        const shapeOk = cat.kind === 'array'
          ? Array.isArray(v)
          : (v !== null && typeof v === 'object' && !Array.isArray(v));
        if (!shapeOk) {
          problems.push(`${cat.label}：文件里的格式不是${cat.kind === 'array' ? '数组' : '对象'}，已跳过`);
          return;
        }
        // 文件里这一类的空数组/空对象：写入也是空转，直接说明更清楚，
        // 否则提示里会排一串「新增 0，覆盖 0」的废话。
        const empty = cat.kind === 'array' ? v.length === 0 : Object.keys(v).length === 0;
        if (empty) { lines.push(`${cat.label}：文件里为空，已跳过`); return; }
        if (cat.kind === 'array' && cidMappedCount) {
          if (k === 'customers') {
            // 已对齐掉的自动客户不要再新增一条，否则客户下拉里凭空多出一个空客户。
            v = v.filter(c => !(c && cidMap[c.id]));
            if (!v.length) { lines.push(`${cat.label}：文件里的客户已对齐到本地，无需新增`); return; }
          } else if (cat.ledger) {
            v = remapLedgerCids(v, cidMap);
          }
        }
        const s = cat.kind === 'array'
          ? applyArrayCategory(cat, v, mode, cidMap)
          : applyObjectCategory(cat, v, mode);
        added += s.added; updated += s.updated; kept += s.kept; ledgerKept += s.ledgerKept || 0;
        if (s.failed) failedCats.push(cat.label);
        written++;
        lines.push(`${cat.label}：新增 ${s.added}` + (mode === 'overwrite' ? `，覆盖 ${s.updated}` : `，跳过 ${s.kept}`));
      });

      // 3) 重新加载 → 旧格式补跑迁移 → 再加载
      // 文件可能来自旧版本（基金/股票/期货没有 customers 账套），不迁移的话这些记录
      // 在任何客户视图下都会被「无账套」过滤掉，表现成「导入成功但数据不见了」。
      // 四个迁移都是幂等的，对新格式无副作用。
      reloadAllData();
      runAllMigrations();
      reloadAllData();
      // 迁移可能在客户表为空时补了个「默认客户」；导入的备份自带客户时，
      // 这个空客户会一直夹在客户下拉里（看起来像导入带进来的脏数据）。
      const pruned = pruneUnusedDefaultCustomers();
      if (pruned) reloadAllData();

      // 4) 原先选中的客户可能不在新数据里（换电脑导入最典型）。
      // 不清掉的话页面会按一个不存在的 cid 过滤，看起来像「导入成功但一片空白」。
      let customerReset = false;
      if (currentCustomerId && !customers.some(c => c.id === currentCustomerId)) {
        currentCustomerId = null;
        refreshCustomerSelect();
        customerReset = true;
      }

      closeModal('modal-import-select');
      _pendingImportFile = null;
      refreshCurrentPage();
      if (typeof updateStorageSize === 'function') updateStorageSize();

      // 5) 如实报告
      let msg = (mode === 'overwrite' ? '✅ 导入完成（覆盖同 ID）' : '✅ 导入完成（合并）')
        + '\n' + (lines.length ? lines.join('\n') : '（所选类别在文件里都不存在）');
      const changed = added + updated;
      if (written === 0) {
        msg += '\n\n⚠️ 没有写入任何数据：所选类别在文件里都不存在或格式不对。';
      } else if (changed === 0) {
        msg += mode === 'overwrite'
          ? '\n\n⚠️ 数据没有任何变化：文件内容与本地完全一致。'
          : '\n\n⚠️ 数据没有任何变化：本地已有同 ID 的记录，而「合并」不会改写它们。'
            + '\n如需用文件内容替换，请重新导入并选择「覆盖同 ID」。';
      } else {
        msg += `\n\n本次新增 ${added} 条` + (mode === 'overwrite' ? `、覆盖 ${updated} 条` : `、跳过 ${kept} 条`) + '。';
      }
      if (problems.length) msg += '\n\n⚠️ ' + problems.join('\n⚠️ ');
      if (cidMappedCount) {
        msg += `\n\nℹ️ 文件里的 ${cidMappedCount} 个自动客户 id 与本地不同，已自动对齐到本地的「默认客户」。`;
      }
      if (ledgerKept) {
        msg += `\n\nℹ️ 覆盖时保留了 ${ledgerKept} 份本地其他客户的账套（文件里没有这些客户的数据）。`;
      }
      if (failedCats.length) {
        msg += `\n\n⚠️ 这些类别写入失败（多半是本地存储空间不足）：${failedCats.join('、')}。`
             + '\n本次修改没有全部保存成功，请立刻导出备份，不要关闭页面。';
      }
      const orphan = countOrphanLedgers();
      if (orphan) {
        msg += `\n\n⚠️ 有 ${orphan} 份账套找不到对应的客户（文件里没带客户数据）。`
             + '\n这些持仓只会出现在「全部客户」视图，请在「客户账套」里补建客户后再分配。';
      }
      if (customerReset) msg += '\n\nℹ️ 原先选中的客户在新数据里不存在，已切回「全部客户」。';
      msg += backedUp
        ? '\n\n💡 导入前的数据已备份，可在「导入」弹窗点「恢复导入前的数据」一键还原。'
        : '\n\n⚠️ 本次没有备份，无法一键回退。建议立刻导出一次。';
      uiAlert(msg);
    } catch (err) {
      uiAlert('导入失败：' + err.message);
    }
  };
  reader.readAsText(_pendingImportFile);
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
