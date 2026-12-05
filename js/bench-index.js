// ============================================================
// 基准指数：取数与存储
// ------------------------------------------------------------
// 背景：本系统是纯静态页面，线上（GitHub Pages）没有后端，拿不到行情。
// 因此设计成两条来源，各自独立可用：
//   ① 本地代理拉取  —— 需先 `node worker/local-server.js`，从东财取指数日线
//   ② 手工粘贴导入  —— 任意来源的「日期,收盘价」文本，线上也能用
// 存储：localStorage['bench_indexes_v1'] = [{ id, name, secid, source, updated, points }]
// 消费方：净值拟合的基准下拉、基金横向对比的信息比率
// ============================================================
const BENCH_STORE_KEY = 'bench_indexes_v1';
const BENCH_PROXY_URL = 'http://localhost:8787/api/index-nav';

// 常用宽基，secid 为东方财富口径（1.=沪市 0.=深市）
const BENCH_PRESETS = [
  { secid: '1.000300', name: '沪深300',  code: '000300' },
  { secid: '1.000905', name: '中证500',  code: '000905' },
  { secid: '1.000852', name: '中证1000', code: '000852' },
  { secid: '1.000016', name: '上证50',   code: '000016' },
  { secid: '1.000688', name: '科创50',   code: '000688' },
  { secid: '0.399006', name: '创业板指', code: '399006' },
  { secid: '1.000001', name: '上证指数', code: '000001' },
  { secid: '0.399001', name: '深证成指', code: '399001' },
];

function loadBenchIndexes() {
  return DB.load(BENCH_STORE_KEY, []);
}

function saveBenchIndexes(list) {
  return DB.save(BENCH_STORE_KEY, list);
}

// 取某只指数已存的数据；没有则返回 null
function getBenchIndex(id) {
  return loadBenchIndexes().find(b => b.id === id) || null;
}

// 统一格式：把指数包装成与「基金净值序列」同构，便于复用 calcPerformance 的基准入参
function benchToNavArray(bench) {
  return (bench.points || []).map(p => ({ date: p.date, nav: p.nav }));
}

// ---- 从本地代理拉取 ----
async function fetchBenchFromProxy(secid, displayName) {
  const url = `${BENCH_PROXY_URL}?secid=${encodeURIComponent(secid)}&beg=20200101`;
  const resp = await fetch(url);
  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try { const j = await resp.json(); if (j.error) detail += `（${j.error}）`; } catch { }
    throw new Error(detail);
  }
  const json = await resp.json();
  if (!json.points || !json.points.length) throw new Error('接口返回空数据');

  const list = loadBenchIndexes();
  const id = 'idx_' + secid.replace('.', '_');
  const rec = {
    id,
    name: displayName || json.name || secid,
    code: json.code || '',
    secid,
    source: 'proxy',
    updated: new Date().toISOString().slice(0, 10),
    points: json.points,
  };
  const i = list.findIndex(b => b.id === id);
  if (i >= 0) list[i] = rec; else list.push(rec);
  if (!saveBenchIndexes(list)) throw new Error('本地存储写入失败，请先清理空间');
  return rec;
}

// ---- 手工粘贴导入 ----
// 接受每行「日期<空格或逗号或制表符>收盘价」，忽略表头与空行
function parseBenchText(text) {
  const out = [];
  String(text || '').split(/\r?\n/).forEach(line => {
    const s = line.trim();
    if (!s) return;
    const parts = s.split(/[\s,;\t]+/).filter(Boolean);
    if (parts.length < 2) return;
    const date = parts[0].replace(/\//g, '-');
    if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(date)) return;
    const nav = Number(parts[1]);
    if (!isFinite(nav) || nav <= 0) return;
    const [y, m, d] = date.split('-');
    out.push({ date: `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`, nav });
  });
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

function importBenchFromText(name, text) {
  const points = parseBenchText(text);
  if (points.length < 2) throw new Error('未识别到有效数据行（需形如 2024-01-02,3386.35）');
  const list = loadBenchIndexes();
  const id = 'idx_manual_' + uuid();
  list.push({ id, name: name || '手工指数', code: '', secid: '', source: 'manual', updated: new Date().toISOString().slice(0, 10), points });
  if (!saveBenchIndexes(list)) throw new Error('本地存储写入失败，请先清理空间');
  return { id, count: points.length };
}

function deleteBenchIndex(id) {
  const list = loadBenchIndexes().filter(b => b.id !== id);
  return saveBenchIndexes(list);
}

// ---- 管理界面 ----
function openBenchManager() {
  let overlay = document.getElementById('modal-bench-index');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'modal-bench-index';
    overlay.innerHTML = `<div class="modal" style="max-width:620px;max-height:86vh;overflow-y:auto;">
      <div class="modal-header">
        <div class="modal-title">基准指数管理</div>
        <button class="modal-close" onclick="closeModal('modal-bench-index')">✕</button>
      </div>
      <div class="modal-body" id="bench-manager-body"></div>
    </div>`;
    document.body.appendChild(overlay);
  }
  overlay.classList.add('open');
  renderBenchManager();
}

function renderBenchManager() {
  const box = document.getElementById('bench-manager-body');
  if (!box) return;
  const saved = loadBenchIndexes();

  const rows = saved.map(b => `
    <tr>
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);">${b.name}</td>
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);color:var(--text3);">${b.points.length} 点</td>
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);color:var(--text3);">${b.points[0]?.date || ''} ~ ${b.points[b.points.length - 1]?.date || ''}</td>
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);color:var(--text3);">${b.source === 'proxy' ? '代理拉取' : '手工导入'}</td>
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;">
        <button class="btn btn-sm btn-secondary" style="color:var(--red);padding:2px 8px;font-size:12px;" onclick="onDeleteBench('${b.id}')">删除</button>
      </td>
    </tr>`).join('');

  const presets = BENCH_PRESETS.map(p => `
    <button class="btn btn-sm btn-secondary" style="margin:0 6px 6px 0;font-size:12px;"
      onclick="onFetchBench('${p.secid}','${p.name}')">↓ ${p.name}</button>`).join('');

  box.innerHTML = `
    <div style="font-size:12px;color:var(--text3);line-height:1.7;margin-bottom:14px;">
      基准指数用于计算<b>信息比率</b>（超额收益/跟踪误差），并在净值拟合中作为对照曲线。<br>
      线上静态部署取不到行情，只能用<b>手工粘贴</b>；本机启动代理后可直接<b>一键拉取</b>。
    </div>

    <div class="section-title" style="margin-top:0;">已存基准（${saved.length}）</div>
    ${saved.length ? `<div style="overflow-x:auto;margin-bottom:16px;"><table style="width:100%;border-collapse:collapse;font-size:12px;">
      <thead><tr style="text-align:left;color:var(--text3);font-size:12px;">
        <th style="padding:6px 8px;border-bottom:1px solid var(--border);">名称</th>
        <th style="padding:6px 8px;border-bottom:1px solid var(--border);">数据量</th>
        <th style="padding:6px 8px;border-bottom:1px solid var(--border);">区间</th>
        <th style="padding:6px 8px;border-bottom:1px solid var(--border);">来源</th>
        <th style="padding:6px 8px;border-bottom:1px solid var(--border);"></th>
      </tr></thead>
      <tbody>${rows}</tbody></table></div>`
      : `<div style="font-size:12px;color:var(--text3);padding:12px 0 16px;">尚无基准数据</div>`}

    <div class="section-title">内置宽基（推荐，离线可用）</div>
    <div style="font-size:12px;color:var(--text3);line-height:1.7;margin-bottom:10px;">
      随应用打包的沪深300 / 中证500 / 中证1000 / 上证指数日线快照，覆盖 2022-01 至今。
      线上无后端时也能直接算 Beta、Alpha、捕获率、超额回撤。
    </div>
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:16px;">
      <button class="btn btn-primary btn-sm" onclick="onInstallPreset()">载入内置宽基</button>
      <span id="bench-preset-msg" style="font-size:12px;color:var(--text3);"></span>
    </div>

    <div class="section-title">从本地代理拉取</div>
    <div style="margin-bottom:6px;">${presets}</div>
    <div style="font-size:12px;color:var(--text3);margin-bottom:16px;">
      需先在项目目录执行 <code style="background:var(--bg3);padding:1px 4px;border-radius:3px;">node worker/local-server.js</code>
    </div>

    <div class="section-title">手工粘贴导入</div>
    <div style="display:flex;gap:8px;margin-bottom:8px;">
      <input id="bench-manual-name" class="form-input" placeholder="名称，如：沪深300（自备数据）"
             style="flex:1;padding:6px 10px;font-size:12px;" />
    </div>
    <textarea id="bench-manual-text" class="form-input" rows="5" placeholder="每行一条：2024-01-02,3386.35"
      style="width:100%;padding:8px 10px;font-size:12px;font-family:var(--font-mono,monospace);resize:vertical;"></textarea>
    <div style="display:flex;gap:8px;margin-top:8px;align-items:center;">
      <button class="btn btn-primary btn-sm" onclick="onImportBenchText()">导入</button>
      <span id="bench-manager-msg" style="font-size:12px;color:var(--text3);"></span>
    </div>`;
}

function benchMsg(text, isErr) {
  const el = document.getElementById('bench-manager-msg');
  if (!el) return;
  el.textContent = text;
  el.style.color = isErr ? 'var(--red)' : 'var(--green)';
}

async function onFetchBench(secid, name) {
  benchMsg(`正在拉取 ${name}…`);
  try {
    const rec = await fetchBenchFromProxy(secid, name);
    renderBenchManager();
    benchMsg(`已拉取 ${rec.name}，${rec.points.length} 个交易日`, false);
  } catch (err) {
    const isNet = /failed|network|load failed/i.test(String(err && err.message));
    benchMsg(isNet
      ? '连不上本地代理。请先执行 node worker/local-server.js，或改用下方手工粘贴导入。'
      : `拉取失败：${err.message}`, true);
  }
}

function onImportBenchText() {
  const name = document.getElementById('bench-manual-name')?.value.trim();
  const text = document.getElementById('bench-manual-text')?.value;
  try {
    const r = importBenchFromText(name || '手工指数', text);
    document.getElementById('bench-manual-text').value = '';
    renderBenchManager();
    benchMsg(`已导入 ${r.count} 条`, false);
  } catch (err) {
    benchMsg(err.message, true);
  }
}

function onDeleteBench(id) {
  if (!confirm('确认删除该基准数据？')) return;
  deleteBenchIndex(id);
  renderBenchManager();
  benchMsg('已删除', false);
}

// ============================================================
// 基金 ↔ 基准 绑定关系
// ------------------------------------------------------------
// 背景：基准原先只在「净值拟合」页的临时下拉里生效，页面一刷新就丢，
// 导致详情页调 calcPerformance 时拿不到基准，信息比率永远是「需设定基准」。
// 这里把绑定单独存一张表，不动基金对象结构（导入导出不受影响）。
// 存储：localStorage['fund_bench_map_v1'] = { [fundId]: 'idx:xxx' | 'fund:yyy' }
// ============================================================
const BENCH_MAP_KEY = 'fund_bench_map_v1';

function loadBenchMap() {
  return DB.load(BENCH_MAP_KEY, {});
}

function getFundBenchKey(fundId) {
  const m = loadBenchMap();
  return m[String(fundId)] || '';
}

function setFundBenchKey(fundId, val) {
  const m = loadBenchMap();
  if (val) m[String(fundId)] = val; else delete m[String(fundId)];
  return DB.save(BENCH_MAP_KEY, m);
}

// 统一解析：'idx:xxx' → 指数序列；'fund:yyy' → 另一只基金的累计净值序列
// 返回 { key, name, navs } 或 null
function resolveBenchMark(key) {
  if (!key) return null;
  const [type, id] = String(key).split(':');
  if (type === 'idx') {
    const b = getBenchIndex(id);
    if (!b || !b.points || b.points.length < 2) return null;
    return { key, name: b.name, navs: benchToNavArray(b) };
  }
  if (type === 'fund') {
    const f = (typeof funds !== 'undefined' ? funds : []).find(x => String(x.id) === String(id));
    if (!f) return null;
    // 基金基准用累计净值，与 calcPerformance 内部口径一致
    const navs = (f.navHistory || [])
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(p => ({ date: p.date, nav: p.cumNav != null ? p.cumNav : p.nav }));
    if (navs.length < 2) return null;
    return { key, name: f.name, navs };
  }
  return null;
}

// 给某只基金取基准净值序列，取不到返回 null（调用方据此显示--）
function fundBenchNavs(fundId) {
  const r = resolveBenchMark(getFundBenchKey(fundId));
  return r ? r.navs : null;
}

// ============================================================
// 内置基准快照：动态加载 + 一键安装
// ------------------------------------------------------------
// js/bench-preset.js 有 90KB 左右，不做成 <script> 常驻引入，
// 只有用户真的要用基准时才拉，不拖慢首屏。
// ============================================================
// 并发去重：连点两次按钮不应该插两个 <script>
let _presetLoadPromise = null;

function loadPresetBenchScript() {
  if (window.BENCH_PRESET_DATA) return Promise.resolve(window.BENCH_PRESET_DATA);
  if (_presetLoadPromise) return _presetLoadPromise;
  _presetLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'js/bench-preset.js';
    s.onload = () => window.BENCH_PRESET_DATA
      ? resolve(window.BENCH_PRESET_DATA)
      : reject(new Error('内置数据为空'));
    s.onerror = () => {
      _presetLoadPromise = null;  // 失败后允许重试
      reject(new Error('内置基准文件加载失败（js/bench-preset.js）'));
    };
    document.head.appendChild(s);
  });
  return _presetLoadPromise;
}

// 空闲时预取：GitHub Pages 到国内单请求首字节就要 2-3 秒（实测 4.6KB 的
// ui-kit.js 也要 3.3 秒），体积不是瓶颈、链路延迟才是，所以拆文件无意义。
// 提前在空闲时把 31KB(gzip) 拉进浏览器缓存，用户点按钮时就是本地读取。
function prefetchPresetBench() {
  if (window.BENCH_PRESET_DATA || _presetLoadPromise) return;
  const run = () => { loadPresetBenchScript().catch(() => {}); };
  if (window.requestIdleCallback) {
    window.requestIdleCallback(run, { timeout: 4000 });
  } else {
    setTimeout(run, 2500);
  }
}

if (document.readyState === 'complete') prefetchPresetBench();
else window.addEventListener('load', prefetchPresetBench, { once: true });

// 把内置快照写进本地基准库；同 id 的旧记录直接覆盖
async function installPresetBench(opts = {}) {
  const data = await loadPresetBenchScript();
  const list = loadBenchIndexes();
  let n = 0, totalPoints = 0;
  (data.items || []).forEach(it => {
    const points = String(it.points || '').split('|').map(seg => {
      const i = seg.indexOf(',');
      if (i < 0) return null;
      const date = seg.slice(0, i);
      const nav = Number(seg.slice(i + 1));
      return (isFinite(nav) && nav > 0) ? { date, nav } : null;
    }).filter(Boolean);
    if (points.length < 2) return;
    const rec = {
      id: it.id, name: it.name, code: it.code || '', secid: it.secid || '',
      source: 'preset', updated: data.updated || '', points,
    };
    const idx = list.findIndex(b => b.id === it.id);
    if (idx >= 0) list[idx] = rec; else list.push(rec);
    n++; totalPoints += points.length;
  });
  if (!saveBenchIndexes(list)) throw new Error('本地存储写入失败，请先清理空间');
  if (!opts.silent && typeof renderBenchManager === 'function') renderBenchManager();
  return { count: n, totalPoints, updated: data.updated };
}

// 详情页「未绑定基准」时的快捷入口：装完直接绑当前基金
async function quickInstallPreset(fundId) {
  // 首次冷加载在这条链路上要 5-10 秒，必须有可见反馈，否则用户以为按钮坏了
  const msg = document.getElementById('bench-quick-msg');
  const btn = document.getElementById('bench-quick-btn');
  const say = (t, c) => { if (msg) { msg.textContent = t; msg.style.color = c || 'var(--text3)'; } };
  if (btn) { btn.disabled = true; btn.style.opacity = '0.55'; btn.style.cursor = 'wait'; }
  say(window.BENCH_PRESET_DATA ? '正在写入…' : '正在下载内置宽基（约 30KB，首次较慢）…');
  try {
    const r = await installPresetBench({ silent: true });
    const list = loadBenchIndexes();
    const pick = list.find(b => b.source === 'preset') || list[0];
    if (pick && fundId) setFundBenchKey(fundId, 'idx:' + pick.id);
    const f = (typeof funds !== 'undefined' ? funds : []).find(x => String(x.id) === String(fundId));
    if (f && typeof renderFundDetailBody === 'function') renderFundDetailBody(f);
    // 详情页重渲染后下拉框会显示已绑定的基准，不再额外弹提示
    if (typeof showToast === 'function') showToast(`已载入 ${r.count} 条内置宽基（截至 ${r.updated}）`);
  } catch (err) {
    // 不用 alert：弹窗会阻塞后续渲染，内联提示更轻
    say('载入失败：' + err.message, 'var(--red)');
    if (btn) { btn.disabled = false; btn.style.opacity = ''; btn.style.cursor = ''; }
  }
}

async function onInstallPreset() {
  const el = document.getElementById('bench-preset-msg');
  if (el) { el.textContent = '正在载入…'; el.style.color = 'var(--text3)'; }
  try {
    const r = await installPresetBench({ silent: true });
    renderBenchManager();
    const el2 = document.getElementById('bench-preset-msg');
    if (el2) {
      el2.textContent = `已载入 ${r.count} 条，共 ${r.totalPoints} 个交易日（截至 ${r.updated}）`;
      el2.style.color = 'var(--green)';
    }
  } catch (err) {
    const el2 = document.getElementById('bench-preset-msg');
    if (el2) { el2.textContent = '载入失败：' + err.message; el2.style.color = 'var(--red)'; }
  }
}
