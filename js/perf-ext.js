// ============================================================
// 绩效扩展：周期胜率统计
// ------------------------------------------------------------
// 参考私募排排网的「胜率统计」，但口径写清楚：
//   绝对胜率 —— 周期收益 > 0 的周期占全部周期的比例
//   超额胜率 —— 周期收益跑赢基准的周期占比
//
// 为什么单独一个文件：calcPerformance 已经在算逐段收益，但胜率需要
// 按「自然周期」（周/月/季/年）重采样，逻辑独立，不宜塞进 calc.js。
//
// 关键约束：
//   1. 基金净值可能是月频、基准是日频 → 先各自按周期取「周期末最后一个观测」，
//      再按周期键对齐；不能按数组索引对齐。
//   2. 周期收益 = 本周期末值 ÷ 上周期末值 − 1。上周期不存在或不相邻时，
//      该周期不参与统计（否则会算成跨期收益，把胜率带偏）。
//   3. 第一个有观测的周期一定不参与（它没有前值，且区间不完整）。
// ============================================================

// 基金累计净值序列（与 calcPerformance 内部口径保持一致，含分红累加）
function fundCumSeries(fund) {
  const navs = (fund.navHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const divs = fund.dividends || [];
  return navs.map(p => {
    if (p.cumNav != null) return { date: p.date, nav: p.cumNav };
    if (p.type === 'cumulative') return { date: p.date, nav: p.nav };
    let v = p.nav;
    divs.forEach(d => { if (d.date <= p.date) v += d.perShare; });
    return { date: p.date, nav: v };
  }).filter(p => p.nav > 0 && isFinite(p.nav));
}

// 给定日期，返回所属自然周期的键（可排序）
function periodKeyOf(dateStr, type) {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (type === 'year') return String(y);
  if (type === 'quarter') return `${y}-Q${Math.ceil(m / 3)}`;
  if (type === 'month') return `${y}-${String(m).padStart(2, '0')}`;
  // ISO 周：把日期移到本周四再算序数，跨年不会错
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - wd);
  const yStart = Date.UTC(dt.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((dt.getTime() - yStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

// 周期序数，用于判断「相邻」；周频改用日期差判断，不用这个
function periodOrdinal(key, type) {
  const parts = key.split('-');
  if (type === 'year') return Number(parts[0]);
  const v = Number(String(parts[1] || '').replace(/\D/g, ''));
  if (type === 'quarter') return Number(parts[0]) * 4 + v - 1;
  if (type === 'month') return Number(parts[0]) * 12 + v - 1;
  return NaN;
}

// 按周期重采样：每个周期只留该周期内最后一个观测
function periodEnds(series, type) {
  const map = new Map();
  series.forEach(p => {
    const k = periodKeyOf(p.date, type);
    const cur = map.get(k);
    if (!cur || p.date > cur.date) map.set(k, { key: k, date: p.date, nav: p.nav });
  });
  return Array.from(map.values()).sort((a, b) => (a.key < b.key ? -1 : 1));
}

// 判断前后两个周期是否相邻（相邻才算「单周期收益」）
function isAdjacent(prev, cur, type) {
  if (type === 'week') {
    const d = (new Date(cur.date) - new Date(prev.date)) / 86400000;
    return d > 0 && d <= 14; // 单周跨度 7 天，留出节假日余量
  }
  return periodOrdinal(cur.key, type) - periodOrdinal(prev.key, type) === 1;
}

/**
 * 计算周期胜率
 * @param {object} fund 基金对象
 * @param {Array|null} benchNavs 基准净值序列 [{date, nav}]
 * @returns {object} { week|month|quarter|year: { periods, absWin, absLose, absRate,
 *                     exPeriods, exWin, exLose, exRate, avgDays, tooSparse } }
 */
function calcWinRateStats(fund, benchNavs = null) {
  const fSeries = fundCumSeries(fund);
  const bSeries = (benchNavs || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const out = {};

  // 净值平均间隔，用于判断「这个周期维度是否撑得起来」
  let avgDays = null;
  if (fSeries.length >= 2) {
    avgDays = (new Date(fSeries[fSeries.length - 1].date) - new Date(fSeries[0].date))
      / 86400000 / (fSeries.length - 1);
  }

  ['week', 'month', 'quarter', 'year'].forEach(type => {
    const fP = periodEnds(fSeries, type);
    const bP = bSeries.length >= 2 ? periodEnds(bSeries, type) : [];

    // ---- 绝对胜率：基金自身的周期收益 ----
    let absWin = 0, absLose = 0, absPeriods = 0;
    const fRet = new Map(); // key -> 周期收益
    for (let i = 1; i < fP.length; i++) {
      if (!isAdjacent(fP[i - 1], fP[i], type)) continue;
      const r = fP[i].nav / fP[i - 1].nav - 1;
      if (!isFinite(r)) continue;
      fRet.set(fP[i].key, r);
      absPeriods++;
      if (r > 0) absWin++; else if (r < 0) absLose++;
    }

    // ---- 超额胜率：同一周期内基金收益 vs 基准收益 ----
    let exWin = 0, exLose = 0, exPeriods = 0;
    if (bP.length >= 2) {
      const bRet = new Map();
      for (let i = 1; i < bP.length; i++) {
        if (!isAdjacent(bP[i - 1], bP[i], type)) continue;
        const r = bP[i].nav / bP[i - 1].nav - 1;
        if (isFinite(r)) bRet.set(bP[i].key, r);
      }
      // 只统计「两边都有该周期收益」的周期，缺一边不算
      fRet.forEach((fr, key) => {
        if (!bRet.has(key)) return;
        const br = bRet.get(key);
        exPeriods++;
        if (fr > br) exWin++; else if (fr < br) exLose++;
      });
    }

    // 周期太密（比如周频要求，但净值是月频）时提示，不硬编一个好看的数
    // 阈值要给自然月长度留余量：月频数据平均间隔约 30.4 天，卡 30 会误判成「太稀」
    const need = { week: 10, month: 36, quarter: 100, year: 370 }[type];
    const tooSparse = avgDays != null && avgDays > need;

    out[type] = {
      absPeriods,
      absWin,
      absLose,
      absRate: absPeriods > 0 ? absWin / absPeriods : null,
      exPeriods,
      exWin,
      exLose,
      exRate: exPeriods > 0 ? exWin / exPeriods : null,
      avgDays,
      tooSparse,
    };
  });

  return out;
}
