// UTILS
// ============================================================
function uuid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('open');
}

function fmt(num, digits = 2) {
  if (num === null || num === undefined || isNaN(num)) return '--';
  return Number(num).toFixed(digits);
}

function fmtWan(num) {
  if (!num && num !== 0) return '--';
  return fmt(num, 2) + '万';
}

function fmtPct(num) {
  if (num === null || num === undefined || isNaN(num)) return '--';
  const sign = num >= 0 ? '+' : '';
  return sign + fmt(num * 100, 2) + '%';
}

function pnlClass(val) {
  if (!val && val !== 0) return '';
  if (val > 0) return 'pnl-positive'; // 正收益红色（A股惯例）
  if (val < 0) return 'pnl-negative'; // 负收益绿色
  return '';
}

// AI 请求失败时，把底层报错翻译成可读原因 + 处理办法
// 返回的文本已做 HTML 转义，可直接插入 innerHTML
function describeAiError(err, url) {
  const raw = (err && err.message) ? String(err.message) : String(err || '未知错误');
  const escapeText = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const isHttps = location.protocol === 'https:';
  const isLoopback = /^http:\/\/(localhost|127\.0\.0\.1)(:|\/)/i.test(url || '');
  let text;
  if (isHttps && isLoopback) {
    text = '当前是线上（https）页面，浏览器会拦截对本机 http 服务的请求（混合内容限制），所以 AI 分析在线上不可用。\n\n'
         + '解决办法：在电脑上启动本地 AI 代理（worker/local-server.js），然后用本地文件方式打开本系统使用 AI 分析功能。';
  } else if (/failed to fetch|networkerror|load failed|network request failed|err_connection_refused/i.test(raw)) {
    text = '连不上本地 AI 代理（' + (url || 'localhost:8787').replace(/\/api\/.*$/, '') + '）。\n\n'
         + '请确认：① 已在项目目录执行 node worker/local-server.js；② 已设置环境变量 DEEPSEEK_API_KEY；③ 代理端口 8787 未被占用。';
  } else {
    text = raw;
  }
  return escapeText(text);
}

