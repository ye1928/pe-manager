/* ==========================================================================
   UI KIT —— 图标系统 + 主题切换
   线性图标统一 stroke 1.5 / currentColor / 24×24 viewBox。
   图标名与 pageConfig.icon 对应，避免各处手写 SVG。
   ========================================================================== */

const UI_ICONS = {
  /* --- 导航 --- */
  grid:      '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>',
  landmark:  '<path d="M2.5 9.5 12 4l9.5 5.5"/><path d="M4.5 21h15"/><path d="M6.5 21v-8.5"/><path d="M10.3 21v-8.5"/><path d="M13.7 21v-8.5"/><path d="M17.5 21v-8.5"/>',
  trending:  '<polyline points="3 17 9 11 13 15 21 6.5"/><polyline points="15.5 6.5 21 6.5 21 12"/>',
  box:       '<path d="M20.5 8.2 12 3.4 3.5 8.2v7.6L12 20.6l8.5-4.8z"/><path d="M3.5 8.2 12 13l8.5-4.8"/><path d="M12 13v7.6"/>',
  newspaper: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7 9h5.5"/><path d="M7 13h10"/><path d="M7 16.5h10"/>',
  target:    '<circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="3.6"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  calendar:  '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3 10h18"/>',
  users:     '<circle cx="9.2" cy="8" r="3.3"/><path d="M2.8 20c0-3.5 2.9-5.9 6.4-5.9s6.4 2.4 6.4 5.9"/><path d="M16.6 5.1a3.3 3.3 0 0 1 0 5.8"/><path d="M18.2 14.3c2 .7 3.3 2.4 3.3 5.7"/>',
  book:      '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 0 4 23.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20"/>',

  /* --- 操作 --- */
  download:  '<path d="M12 3v12"/><polyline points="7 10.5 12 15.5 17 10.5"/><path d="M4 20.5h16"/>',
  upload:    '<path d="M12 16V4"/><polyline points="7 8.5 12 3.5 17 8.5"/><path d="M4 20.5h16"/>',
  plus:      '<path d="M12 5v14"/><path d="M5 12h14"/>',
  sparkles:  '<path d="M12 3.2 13.9 9 19.7 11l-5.8 2-1.9 5.8-1.9-5.8L4.3 11l5.8-2z"/><path d="M18.6 17.2 19.3 19l1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  sun:       '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2"/><path d="M12 19.5v2"/><path d="M2.5 12h2"/><path d="M19.5 12h2"/><path d="m5.1 5.1 1.4 1.4"/><path d="m17.5 17.5 1.4 1.4"/><path d="m18.9 5.1-1.4 1.4"/><path d="m6.5 17.5-1.4 1.4"/>',
  moon:      '<path d="M20.5 14.8A8.6 8.6 0 0 1 9.2 3.5a8.6 8.6 0 1 0 11.3 11.3z"/>',
  search:    '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4.5 4.5"/>',
  chevron:   '<polyline points="9 6 15 12 9 18"/>',
  alert:     '<path d="M12 3.5 21.5 20H2.5z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none"/>',
  check:     '<polyline points="4.5 12.5 9.5 17.5 19.5 6.5"/>',
  refresh:   '<path d="M20.5 11a8.5 8.5 0 1 0-2.2 6.4"/><polyline points="20.5 5 20.5 11 14.5 11"/>',
  report:    '<path d="M6 2.5h8.5L20 8v13.5H6z"/><polyline points="14 2.5 14 8 20 8"/><path d="M9 12.5h8"/><path d="M9 16h5.5"/>',
  gear:      '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5v.2a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H2a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H8a1.7 1.7 0 0 0 1-1.5V2a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V8a1.7 1.7 0 0 0 1.5 1h.2a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.6 1z"/>',
  trash:     '<path d="M4 6.5h16"/><path d="M9 6.5V4h6v2.5"/><path d="M6.5 6.5 7.5 21h9l1-14.5"/><path d="M10.5 10.5v6"/><path d="M13.5 10.5v6"/>',
  edit:      '<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17f-1 3-1 3z"/>',
  close:     '<path d="M6 6 18 18"/><path d="M18 6 6 18"/>',
  filter:    '<path d="M3 5h18l-7 8.2V21l-4-2.2v-5.6z"/>',
  layers:    '<path d="m12 3 9 4.8-9 4.8-9-4.8z"/><path d="m3 12.5 9 4.8 9-4.8"/><path d="m3 17 9 4.8 9-4.8"/>',
  pie:       '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.6A9 9 0 0 1 20.4 9H15z"/>',
  clock:     '<circle cx="12" cy="12" r="8.5"/><polyline points="12 7 12 12.3 15.8 14.4"/>',
  shield:    '<path d="M12 3 20 6v6c0 4.6-3.2 7.9-8 9.4C7.2 19.9 4 16.6 4 12V6z"/><polyline points="8.8 12 11 14.2 15.4 9.8"/>',
  wallet:    '<rect x="2.5" y="5.5" width="19" height="13.5" rx="2.5"/><path d="M2.5 10h19"/><circle cx="17.2" cy="14.8" r="1.2"/>',
  coins:     '<ellipse cx="12" cy="6.5" rx="7" ry="3"/><path d="M5 6.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/><path d="M5 11.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
};

/**
 * 返回内联 SVG 字符串。
 * @param {string} name  UI_ICONS 的键
 * @param {number} size  像素尺寸，默认 16
 */
function icon(name, size) {
  const body = UI_ICONS[name];
  if (!body) return '';
  const s = size || 16;
  return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none"
    stroke="currentColor" stroke-width="1.5" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:-0.15em;">${body}</svg>`;
}

/* ---------- 主题 ---------- */
const THEME_KEY = 'ui_theme';

function getTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch (e) {
    return 'light';
  }
}

function applyTheme(t) {
  const theme = t === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* 隐私模式忽略 */ }

  // 同步按钮图标与提示
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    // 显示「将切换到」的目标图标：深色态显示太阳（点了变浅色）
    btn.innerHTML = icon(theme === 'dark' ? 'sun' : 'moon', 15);
    btn.title = theme === 'dark' ? '切换到浅色主题' : '切换到深色主题';
    btn.setAttribute('aria-label', btn.title);
  }

  // 图表颜色是创建时固化的，主题变了必须重放渲染
  if (typeof Chart !== 'undefined') {
    try {
      Chart.defaults.color = cv('--text3') || '#667085';
      Chart.defaults.borderColor = cv('--border') || '#E5E7EB';
    } catch (e) { /* 图表未就绪时忽略 */ }
  }
  // 等样式变量生效后再重绘
  if (typeof window.__onThemeChange === 'function') { try { window.__onThemeChange(); } catch (e) {} }
  if (typeof refreshForTheme === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(() => { try { refreshForTheme(); } catch (e) {} }));
  }
  return theme;
}

function toggleTheme() {
  applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

/** 页面级图标：把 pageConfig.icon 从 emoji 换成 SVG 名 */
function setPageIcon(name, size) {
  const el = document.getElementById('page-icon');
  if (!el) return;
  // 传入的若已是 SVG 名则渲染，否则原样输出（兼容旧 emoji 配置）
  el.innerHTML = UI_ICONS[name] ? icon(name, size || 17) : (name || '');
}

// 暴露到全局，供内联 onclick 使用
window.icon = icon;
window.toggleTheme = toggleTheme;
window.applyTheme = applyTheme;
window.getTheme = getTheme;
window.setPageIcon = setPageIcon;

/* ---------- 自动接线 ----------
   用 data-icon / data-icon-left 声明式挂图标，避免逐个改 JS 模板字符串。
   ui-kit.js 在 body 末尾引入，此时 DOM 已就绪。 */
function hydrateIcons(root) {
  const scope = root || document;

  // 独占图标位：<span data-icon="grid">
  scope.querySelectorAll('[data-icon]').forEach(el => {
    const name = el.getAttribute('data-icon');
    if (!name || el.dataset.iconDone === '1') return;
    el.innerHTML = icon(name, parseInt(el.getAttribute('data-icon-size'), 10) || 16);
    el.dataset.iconDone = '1';
  });

  // 按钮前置图标：<button data-icon-left="plus">新增</button>
  scope.querySelectorAll('[data-icon-left]').forEach(el => {
    const name = el.getAttribute('data-icon-left');
    if (!name || el.dataset.iconDone === '1') return;
    el.insertAdjacentHTML('afterbegin', icon(name, 14));
    el.dataset.iconDone = '1';
  });
}
window.hydrateIcons = hydrateIcons;

function initUI() {
  applyTheme(getTheme());
  hydrateIcons();

  const btn = document.getElementById('theme-toggle');
  if (btn && btn.dataset.bound !== '1') {
    btn.addEventListener('click', toggleTheme);
    btn.dataset.bound = '1';
  }

  // 默认固定浅色，不跟随系统深色偏好：办公软件（Excel / 同花顺 / 排排网）都是这个行为，
  // 免得白天在办公室打开却掉进深色界面。用户手动切换过一次即记住，不覆盖用户选择。
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initUI);
} else {
  initUI();
}

/* ---------- 图表取色 ----------
   Chart.js 只接受实际色值，不能吃 var()。
   统一从 CSS 变量读，主题切换后重建图表即可跟随。 */
function cv(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** 图表主调色板 */
function chartPalette() {
  return {
    accent:  cv('--accent'),
    accent2: cv('--accent2'),
    red:     cv('--red'),
    green:   cv('--green'),
    yellow:  cv('--yellow'),
    purple:  cv('--purple'),
    cyan:    cv('--cyan'),
    text2:   cv('--text2'),
    text3:   cv('--text3'),
    border:  cv('--border'),
    bg2:     cv('--bg2'),
    bg3:     cv('--bg3'),
  };
}

/** 图表通用基础配置：字体、网格、提示框 */
function chartBase() {
  const p = chartPalette();
  return {
    color: p.text3,
    font: { family: '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif', size: 11 },
    grid: p.border,
    tooltip: {
      backgroundColor: p.bg3,
      borderColor: p.border,
      borderWidth: 1,
      titleColor: p.text2,
      bodyColor: p.text2,
      padding: 10,
      cornerRadius: 6,
      displayColors: true,
      boxPadding: 4,
    },
  };
}

window.cv = cv;
window.chartPalette = chartPalette;
window.chartBase = chartBase;

/* ---------- 主题切换后的重绘 ----------
   Chart.js 把颜色固化进 dataset，主题变了必须重建才会跟色。
   这里按当前页分发到已有渲染函数，不引入新逻辑，只重放一次。 */
function refreshForTheme() {
  const page = (typeof currentPage !== 'undefined' && currentPage) ? currentPage : 'overview';
  const call = fn => { try { if (typeof window[fn] === 'function') window[fn](); } catch (e) {} };

  switch (page) {
    case 'overview':
      call('renderDashboard');
      break;
    case 'pe-fund':
      call('renderPEFund');
      break;
    case 'attribution': {
      const tab = (typeof currentAttrTab !== 'undefined') ? currentAttrTab : 'pnl';
      if (tab === 'pnl') call('renderAttribution');
      else if (tab === 'correlation') call('renderCorrelation');
      else if (tab === 'navfit') call('renderNavFit');
      else if (tab === 'portfolio') call('renderPortfolioSim');
      else if (tab === 'period') call('renderPeriodAnalysis');
      else if (tab === 'compare') call('renderCompareTab');
      break;
    }
    case 'stock':
      call('renderStockStats'); call('renderStockList');
      break;
    case 'futures':
      call('renderFuturesStats'); call('renderFuturesList');
      break;
    case 'news':
      call('renderNewsView');
      break;
    case 'calendar':
      call('renderCalendar');
      break;
    case 'vote':
      call('renderVotePage');
      break;
    case 'knowledge':
      call('renderKnowledgePage');
      break;
  }
}
window.refreshForTheme = refreshForTheme;

/* ========== 统一提示 ==========
   原生 alert 会阻塞整个页面（弹窗期间无法切页、无法读图表），样式也不跟主题走。
   这里提供一个全局 toast：短消息用它，长说明（多行 / 超过 60 字）仍走原生 alert，
   因为 toast 两秒就消失，多行文字来不及读。 */
const __rawAlert = window.alert.bind(window);
let __toastTimer = null;

function showToast(msg, type) {
  const old = document.getElementById('app-toast');
  if (old) old.remove();
  if (__toastTimer) { clearTimeout(__toastTimer); __toastTimer = null; }

  const borderMap = { success: '#34D399', warn: '#E3B341', error: '#F26D6D' };
  const t = document.createElement('div');
  t.id = 'app-toast';
  t.textContent = String(msg == null ? '' : msg);
  t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%) translateY(6px);'
    + 'background:#24292F;color:#fff;padding:9px 18px;border-radius:8px;font-size:13px;line-height:1.5;'
    + 'z-index:10001;opacity:0;transition:opacity .18s,transform .18s;box-shadow:0 6px 20px rgba(0,0,0,.18);'
    + 'max-width:70vw;white-space:pre-line;'
    + (borderMap[type] ? 'border-left:3px solid ' + borderMap[type] + ';' : '');
  document.body.appendChild(t);
  requestAnimationFrame(function () {
    t.style.opacity = '1';
    t.style.transform = 'translateX(-50%) translateY(0)';
  });
  __toastTimer = setTimeout(function () {
    t.style.opacity = '0';
    t.style.transform = 'translateX(-50%) translateY(6px)';
    setTimeout(function () { t.remove(); }, 250);
  }, 2400);
}

// 替换 alert() 的统一入口：短消息 toast，长/多行说明保留原生弹窗
function uiAlert(msg, type) {
  const s = String(msg == null ? '' : msg);
  if (s.length > 60 || s.indexOf('\n') >= 0) { __rawAlert(s); return; }
  showToast(s, type);
}

