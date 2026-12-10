// ============================================================
// 持仓预警
// ------------------------------------------------------------
// 三条规则，阈值可调，配置存 localStorage['alerts_cfg_v1']：
//   ① 当前回撤：从历史最高累计净值跌到最新净值的幅度 ≥ 阈值
//   ② 净值断更：距最近一条净值记录的天数 ≥ 阈值
//   ③ 单月跌幅：最近 30 天净值跌幅 ≥ 阈值
// 只对持仓中的基金（status = holding）报警。
// 不写入日历/事件表，纯展示，避免动到 events 的存储结构。
// ============================================================
const ALERTS_CFG_KEY = 'alerts_cfg_v1';
const ALERTS_DEFAULT_CFG = { enabled: true, drawdownPct: 15, staleDays: 45, monthDropPct: 8 };

function loadAlertsCfg() {
  const saved = DB.load(ALERTS_CFG_KEY, null);
  return Object.assign({}, ALERTS_DEFAULT_CFG, saved || {});
}

function saveAlertsCfg(cfg) {
  return DB.save(ALERTS_CFG_KEY, cfg);
}

// 当前回撤（%）与峰值/最新信息；无净值返回 null
function fundCurrentDrawdown(fund) {
  const navs = (fund.navHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  if (navs.length < 2) return null;
  let peak = -Infinity, peakDate = navs[0].date;
  navs.forEach(p => {
    const v = cumNavValue(fund, p);
    if (v > peak) { peak = v; peakDate = p.date; }
  });
  const lastP = navs[navs.length - 1];
  const last = cumNavValue(fund, lastP);
  if (!(peak > 0) || !(last > 0)) return null;
  return { ddPct: (last / peak - 1) * 100, peak, peakDate, last, lastDate: lastP.date };
}

// 距今天数
function daysSince(dateStr) {
  if (!dateStr) return null;
  const t = new Date(dateStr + 'T00:00:00').getTime();
  if (!isFinite(t)) return null;
  return Math.floor((Date.now() - t) / 86400000);
}

// 最近 N 天的净值涨跌幅
function recentDropPct(fund, days = 30) {
  const navs = (fund.navHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  if (navs.length < 2) return null;
  const last = navs[navs.length - 1];
  const cutoff = new Date(new Date(last.date + 'T00:00:00').getTime() - days * 86400000)
    .toISOString().slice(0, 10);
  const base = navs.filter(p => p.date <= cutoff).pop();
  if (!base) return null;
  const bv = cumNavValue(fund, base), lv = cumNavValue(fund, last);
  if (!(bv > 0) || !(lv > 0)) return null;
  return { pct: (lv / bv - 1) * 100, fromDate: base.date, toDate: last.date };
}

function computeAlerts() {
  const cfg = loadAlertsCfg();
  if (!cfg.enabled) return [];
  const out = [];
  const list = getActiveFunds().filter(f => getCustomerStatus(f) === 'holding');

  list.forEach(f => {
    const dd = fundCurrentDrawdown(f);
    if (dd && dd.ddPct <= -Math.abs(cfg.drawdownPct)) {
      out.push({
        level: 'danger', fundId: f.id, fundName: f.name, kind: '回撤',
        text: `当前回撤 ${dd.ddPct.toFixed(2)}%（阈值 -${cfg.drawdownPct}%）`,
        detail: `峰值 ${dd.peak.toFixed(4)} @ ${dd.peakDate} → 最新 ${dd.last.toFixed(4)} @ ${dd.lastDate}`
      });
    }

    const navs = (f.navHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    const lastDate = navs.length ? navs[navs.length - 1].date : (f.navDate || '');
    const stale = daysSince(lastDate);
    if (stale != null && stale >= cfg.staleDays) {
      out.push({
        level: 'warn', fundId: f.id, fundName: f.name, kind: '断更',
        text: `已 ${stale} 天未更新净值（阈值 ${cfg.staleDays} 天）`,
        detail: `最后一条记录：${lastDate}`
      });
    }

    const drop = recentDropPct(f, 30);
    if (drop && drop.pct <= -Math.abs(cfg.monthDropPct)) {
      out.push({
        level: 'warn', fundId: f.id, fundName: f.name, kind: '急跌',
        text: `近 30 天跌 ${drop.pct.toFixed(2)}%（阈值 -${cfg.monthDropPct}%）`,
        detail: `${drop.fromDate} → ${drop.toDate}`
      });
    }
  });

  // 严重的排前面
  out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'danger' ? -1 : 1));
  return out;
}

// 跟踪中的基金不产生持仓盈亏，但净值断更意味着整个跟踪记录失去意义。
// 这类基金数量可能很多（实际数据里 10 只），逐条列会把预警条刷屏，
// 所以合并成一条汇总，点进去看具体列表。
function trackingStaleSummary() {
  const cfg = loadAlertsCfg();
  if (!cfg.enabled) return null;
  const list = getActiveFunds().filter(f => getCustomerStatus(f) === 'tracking');
  const stale = [];
  list.forEach(f => {
    const navs = (f.navHistory || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const lastDate = navs.length ? navs[navs.length - 1].date : (f.navDate || '');
    const d = daysSince(lastDate);
    if (d != null && d >= cfg.staleDays) stale.push({ name: f.name, days: d, date: lastDate });
  });
  if (!stale.length) return null;
  stale.sort((a, b) => b.days - a.days);
  return { count: stale.length, max: stale[0].days, oldestDate: stale[0].date, staleDays: cfg.staleDays, names: stale.map(s => s.name) };
}

// 点汇总条 → 切到「投前跟踪」页签，直接看到这批基金
// （总览页也用这条预警条，所以先切页再点页签）
function jumpToTrackingStale() {
  if (typeof switchPage === 'function') switchPage('pe-fund');
  const tab = document.querySelector('#page-pe-fund .tabs .tab[data-tab="tracking"]');
  if (!tab) return;
  tab.closest('.tabs').querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  tab.classList.add('active');
  currentPETab = 'tracking';
  renderPEFund();
}

// 收起状态：只存内存，本次会话内保持（阈值保存触发重渲染时不会自己弹回来）
let alertBarCollapsed = false;

function alertBarHtml() {
  const alerts = computeAlerts();
  const trk = trackingStaleSummary();
  if (!alerts.length && !trk) return '';
  const dangerCount = alerts.filter(a => a.level === 'danger').length;
  const color = dangerCount ? 'var(--red)' : 'var(--yellow)';
  // 整块红底在深色下过重；改用常规卡片底 + 左侧色条表达严重性
  const bg = 'var(--bg2)';
  const border = dangerCount ? 'var(--red-line)' : 'var(--yellow-line)';

  // 每条压成一行：名称 / 类型标签 / 结论 / 补充信息（右对齐成一列）
  // 版式交给 CSS（.alert-bar-item / .alert-bar-body），宽屏走两列把中间空白填掉
  const items = alerts.map(a => `
    <div class="alert-bar-item" style="border-top:1px dashed ${border};">
      <span class="alert-dot" style="background:${a.level === 'danger' ? 'var(--red)' : 'var(--yellow)'};"></span>
      <span class="alert-name" onclick="openDetail('${a.fundId}')">${a.fundName}</span>
      <span class="alert-kind">${a.kind}</span>
      <span class="alert-text" style="color:${color};">${a.text}</span>
      <span class="alert-detail" title="${a.detail}">${a.detail}</span>
    </div>`).join('')
    + (trk ? `
    <div class="alert-bar-item" style="border-top:1px dashed ${border};">
      <span class="alert-dot" style="background:var(--yellow);"></span>
      <span class="alert-name" onclick="jumpToTrackingStale()" style="cursor:pointer;">跟踪基金</span>
      <span class="alert-kind">断更</span>
      <span class="alert-text" style="color:var(--yellow);">${trk.count} 只跟踪基金净值超 ${trk.staleDays} 天未更新（最久 ${trk.max} 天）</span>
      <span class="alert-detail" title="点击切到「投前跟踪」">${trk.oldestDate} 起未更新 · 点击查看 →</span>
    </div>` : '');

  return `<div class="alert-bar-card" style="background:${bg};border:1px solid ${border};border-left:3px solid ${color};border-radius:8px;padding:11px 15px;margin-bottom:14px;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
      <div style="font-size:13px;font-weight:600;color:${color};">
        ${icon('alert', 14)} ${alerts.length + (trk ? 1 : 0)} 条预警${dangerCount ? `（其中 ${dangerCount} 条严重）` : ''}
      </div>
      <div style="display:flex;gap:6px;">
        <button class="btn btn-sm btn-secondary" style="font-size:12px;padding:2px 10px;" onclick="openAlertsSetting()">阈值设置</button>
        <button class="btn btn-sm btn-secondary" style="font-size:12px;padding:2px 10px;" onclick="toggleAlertBar(this)">${alertBarCollapsed ? '展开' : '收起'}</button>
      </div>
    </div>
    <div class="alert-bar-body" style="margin-top:6px;${alertBarCollapsed ? 'display:none;' : ''}">${items}</div>
  </div>`;
}

function toggleAlertBar(btn) {
  const card = btn.closest('.alert-bar-card');
  if (!card) return;
  const body = card.querySelector('.alert-bar-body');
  if (!body) return;
  alertBarCollapsed = body.style.display !== 'none';
  body.style.display = alertBarCollapsed ? 'none' : '';
  btn.textContent = alertBarCollapsed ? '展开' : '收起';
}

function openAlertsSetting() {
  let overlay = document.getElementById('modal-alerts-cfg');
  const cfg = loadAlertsCfg();
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'modal-alerts-cfg';
    document.body.appendChild(overlay);
  }
  overlay.innerHTML = `<div class="modal" style="max-width:460px;">
    <div class="modal-header">
      <div class="modal-title">预警阈值设置</div>
      <button class="modal-close" onclick="closeModal('modal-alerts-cfg')">✕</button>
    </div>
    <div class="modal-body">
      <div style="font-size:12px;color:var(--text3);line-height:1.7;margin-bottom:14px;">
        只对「持仓中」的基金计算。触发后在总览页和基金页顶部提示。
      </div>
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:14px;">
        <input type="checkbox" id="alert-cfg-enabled" ${cfg.enabled ? 'checked' : ''} />
        启用预警
      </label>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <span style="font-size:13px;">当前回撤超过</span>
        <span><input type="number" id="alert-cfg-dd" value="${cfg.drawdownPct}" min="1" max="99" step="1"
          style="width:70px;padding:4px 8px;border:1px solid var(--border);border-radius:6px;font-size:13px;text-align:center;" /> %</span>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <span style="font-size:13px;">净值断更超过</span>
        <span><input type="number" id="alert-cfg-stale" value="${cfg.staleDays}" min="7" max="365" step="1"
          style="width:70px;padding:4px 8px;border:1px solid var(--border);border-radius:6px;font-size:13px;text-align:center;" /> 天</span>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
        <span style="font-size:13px;">近 30 天跌幅超过</span>
        <span><input type="number" id="alert-cfg-drop" value="${cfg.monthDropPct}" min="1" max="99" step="1"
          style="width:70px;padding:4px 8px;border:1px solid var(--border);border-radius:6px;font-size:13px;text-align:center;" /> %</span>
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        <button class="btn btn-secondary" onclick="closeModal('modal-alerts-cfg')">取消</button>
        <button class="btn btn-primary" onclick="onSaveAlertsCfg()">保存</button>
      </div>
    </div>
  </div>`;
  overlay.classList.add('open');
}

function onSaveAlertsCfg() {
  const cfg = {
    enabled: !!document.getElementById('alert-cfg-enabled')?.checked,
    drawdownPct: Number(document.getElementById('alert-cfg-dd')?.value) || ALERTS_DEFAULT_CFG.drawdownPct,
    staleDays: Number(document.getElementById('alert-cfg-stale')?.value) || ALERTS_DEFAULT_CFG.staleDays,
    monthDropPct: Number(document.getElementById('alert-cfg-drop')?.value) || ALERTS_DEFAULT_CFG.monthDropPct,
  };
  saveAlertsCfg(cfg);
  closeModal('modal-alerts-cfg');
  refreshAlertBars();
}

// 两处容器一起刷新
function refreshAlertBars() {
  const dash = document.getElementById('dashboard-content');
  if (dash && typeof currentPage !== 'undefined' && currentPage === 'overview') renderDashboard();
  const fundBar = document.getElementById('fund-alert-bar');
  if (fundBar) fundBar.innerHTML = alertBarHtml();
}
