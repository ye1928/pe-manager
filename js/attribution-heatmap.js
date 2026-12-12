// ============================================================
// 月度收益热力图
// ------------------------------------------------------------
// 行=基金，列=年月，格子=当月收益率，红涨绿跌（A股惯例）。
// 口径：用「累计净值」算月度收益，与 calcPerformance 的处理保持一致
//      （有 cumNav 用 cumNav；type=cumulative 直接用 nav；否则 nav + 已派股息）。
// 首月没有上月基准，显示为空，不计入。
// ============================================================
let hmYear = 'all';

// 返回 { months: ['2024-01', ...], rows: [{ fund, byMonth: {ym: ret}, yearRet: {2024: r} }] }
function hmBuildData() {
  // 必须按当前客户账套过滤：与「周期收益」列表（renderPeriodAnalysis 用 getActiveFunds）同源。
  // 原样读全局 funds 时，客户视图下会把别的客户的基金也画进热力图，行数和胜率都被放大。
  const src = (typeof getActiveFunds === 'function')
    ? getActiveFunds()
    : (typeof funds !== 'undefined' ? funds : []);
  const list = src.filter(f => (f.navHistory || []).length >= 2);
  const monthSet = new Set();
  const rows = [];

  list.forEach(f => {
    const navs = (f.navHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    // 每月取最后一个净值点
    const monthEnd = {};
    navs.forEach(p => {
      const ym = p.date.slice(0, 7);
      monthEnd[ym] = { date: p.date, value: cumNavValue(f, p) };
    });
    const months = Object.keys(monthEnd).sort();
    months.forEach(m => monthSet.add(m));

    const byMonth = {};
    for (let i = 1; i < months.length; i++) {
      const prev = monthEnd[months[i - 1]].value;
      const cur = monthEnd[months[i]].value;
      if (prev > 0 && cur > 0) byMonth[months[i]] = cur / prev - 1;
    }

    // 年度收益 = 该年最后一个月 / 上一年最后一个月 - 1
    const yearRet = {};
    const years = [...new Set(months.map(m => m.slice(0, 4)))].sort();
    years.forEach(y => {
      const inYear = months.filter(m => m.startsWith(y));
      if (!inYear.length) return;
      const lastM = inYear[inYear.length - 1];
      const priorMonths = months.filter(m => m < y + '-01');
      const baseM = priorMonths.length ? priorMonths[priorMonths.length - 1] : null;
      if (baseM) {
        const b = monthEnd[baseM].value, e = monthEnd[lastM].value;
        if (b > 0 && e > 0) yearRet[y] = e / b - 1;
      }
    });

    rows.push({ fund: f, byMonth, yearRet, months });
  });

  return { months: [...monthSet].sort(), rows };
}

function hmColor(v) {
  // 语义色 + 透明度叠加：深色主题叠出暗红，浅色主题叠出淡红，两套都成立
  if (v == null || !isFinite(v)) return 'transparent';
  const a = Math.min(Math.abs(v), 0.10) / 0.10;
  // 开方映射：小幅波动也能看出颜色差异，否则一片灰
  const alpha = Math.round((0.09 + Math.pow(a, 0.65) * 0.58) * 255).toString(16).padStart(2, '0');
  return cv(v >= 0 ? '--red' : '--green') + alpha;
}

function hmTextColor(v) {
  if (v == null || !isFinite(v)) return cv('--text3');
  const a = Math.min(Math.abs(v), 0.10) / 0.10;
  // 文字色必须与底色明暗相反，否则「红字压红底」读不出来。
  // 深色主题：底色永远是暗的（半透明叠在深底上）→ 一律用浅色字
  if (getTheme() === 'dark') return a > 0.5 ? '#FFFFFF' : cv('--text');
  // 浅色主题：浅底用深红/深绿，深底换白字
  return a > 0.55 ? '#FFFFFF' : cv(v >= 0 ? '--red' : '--green');
}

function hmSetYear(y) {
  hmYear = y;
  renderMonthlyHeatmap();
}

function renderMonthlyHeatmap() {
  const host = document.getElementById('period-heatmap');
  if (!host) return;

  const { months, rows } = hmBuildData();
  if (!rows.length || !months.length) {
    host.innerHTML = `<div class="section-title">月度收益热力图</div>
      <div class="alert-box">暂无足够净值数据。至少需要一只基金有 3 个月以上的净值记录。</div>`;
    return;
  }

  const years = [...new Set(months.map(m => m.slice(0, 4)))].sort();
  const shownMonths = hmYear === 'all' ? months : months.filter(m => m.startsWith(hmYear));

  const yearBtns = ['all', ...years].map(y => {
    const on = hmYear === y;
    return `<button class="btn btn-sm ${on ? 'btn-primary' : 'btn-secondary'}" style="font-size:12px;padding:3px 10px;"
      onclick="hmSetYear('${y}')">${y === 'all' ? '全部' : y + '年'}</button>`;
  }).join('');

  // 表头：先一行年份分组，再一行月份，避免跨年后「01月」重复造成误读
  const shownYears = [...new Set(shownMonths.map(m => m.slice(0, 4)))];
  const yearRow = `<tr>
    <th style="position:sticky;left:0;background:var(--bg2);z-index:1;border-bottom:1px solid var(--border);"></th>
    ${shownYears.map(y => {
      const cnt = shownMonths.filter(m => m.startsWith(y)).length;
      return `<th colspan="${cnt}" style="padding:4px 6px;border-bottom:1px solid var(--border);border-left:1px solid var(--border);font-size:11px;font-weight:600;color:var(--text2);text-align:center;white-space:nowrap;">${y} 年</th>`;
    }).join('')}
    <th colspan="3" style="padding:4px 6px;border-bottom:1px solid var(--border);border-left:1px solid var(--border);font-size:11px;font-weight:600;color:var(--text2);text-align:center;">汇总</th>
  </tr>`;

  const head = yearRow + `<tr>
    <th style="padding:6px 8px;border-bottom:1px solid var(--border);font-size:12px;text-align:left;position:sticky;left:0;background:var(--bg2);z-index:1;">基金</th>
    ${shownMonths.map((m, i) => {
      const [, mm] = m.split('-');
      const isYearStart = i === 0 || m.slice(0, 4) !== shownMonths[i - 1].slice(0, 4);
      return `<th style="padding:6px 4px;border-bottom:1px solid var(--border);font-size:11px;font-weight:500;color:var(--text3);text-align:center;white-space:nowrap;${isYearStart ? 'border-left:1px solid var(--border);' : ''}">${mm}月</th>`;
    }).join('')}
    <th style="padding:6px 8px;border-bottom:1px solid var(--border);font-size:12px;text-align:right;white-space:nowrap;border-left:1px solid var(--border);">年度</th>
    <th style="padding:6px 8px;border-bottom:1px solid var(--border);font-size:12px;text-align:right;white-space:nowrap;">最佳</th>
    <th style="padding:6px 8px;border-bottom:1px solid var(--border);font-size:12px;text-align:right;white-space:nowrap;">最差</th>
  </tr>`;

  // 只有一年的数据时，年度列就是该年收益
  const yearForRow = hmYear === 'all' ? null : hmYear;

  const body = rows.map(r => {
    const vals = shownMonths.map(m => r.byMonth[m]).filter(v => v != null);
    const best = vals.length ? Math.max(...vals) : null;
    const worst = vals.length ? Math.min(...vals) : null;

    const cells = shownMonths.map((m, i) => {
      const v = r.byMonth[m];
      const txt = v == null ? '' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1);
      const isYearStart = i === 0 || m.slice(0, 4) !== shownMonths[i - 1].slice(0, 4);
      return `<td title="${m}：${v == null ? '无数据' : (v * 100).toFixed(2) + '%'}"
        style="padding:6px 4px;border-bottom:1px solid var(--border);font-size:12px;text-align:center;white-space:nowrap;
        background:${hmColor(v)};color:${hmTextColor(v)};font-variant-numeric:tabular-nums;${isYearStart ? 'border-left:1px solid var(--border);' : ''}">${txt}</td>`;
    }).join('');

    // 年度列：选定了年份就显示该年，否则显示「全部区间」的合计
    let yearCell = '--';
    if (yearForRow) {
      const yv = r.yearRet[yearForRow];
      yearCell = yv == null ? '--'
        : `<span style="color:${yv >= 0 ? 'var(--red)' : 'var(--green)'};font-weight:600;">${(yv >= 0 ? '+' : '') + (yv * 100).toFixed(2)}%</span>`;
    } else {
      const allM = r.months;
      if (allM.length >= 2) {
        const first = allM[0];
        const last = allM[allM.length - 1];
        // 用首末月收益连乘还原区间总收益
        let acc = 1, ok = false;
        allM.slice(1).forEach(m => { if (r.byMonth[m] != null) { acc *= (1 + r.byMonth[m]); ok = true; } });
        if (ok) {
          const tot = acc - 1;
          yearCell = `<span style="color:${tot >= 0 ? 'var(--red)' : 'var(--green)'};font-weight:600;">${(tot >= 0 ? '+' : '') + (tot * 100).toFixed(2)}%</span>`;
        }
      }
    }

    return `<tr>
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);font-size:12px;white-space:nowrap;max-width:170px;overflow:hidden;text-overflow:ellipsis;
        position:sticky;left:0;background:var(--bg2);z-index:1;" title="${r.fund.name}">
        <span style="cursor:pointer;color:var(--accent);" onclick="openDetail('${r.fund.id}')">${r.fund.name.length > 10 ? r.fund.name.slice(0, 10) + '…' : r.fund.name}</span>
      </td>
      ${cells}
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);font-size:12px;text-align:right;white-space:nowrap;border-left:1px solid var(--border);">${yearCell}</td>
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);font-size:12px;text-align:right;white-space:nowrap;color:var(--red);">${best == null ? '--' : '+' + (best * 100).toFixed(1) + '%'}</td>
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);font-size:12px;text-align:right;white-space:nowrap;color:var(--green);">${worst == null ? '--' : (worst * 100).toFixed(1) + '%'}</td>
    </tr>`;
  }).join('');

  // 统计：所有基金所有月份的胜率
  const allVals = [];
  rows.forEach(r => shownMonths.forEach(m => { if (r.byMonth[m] != null) allVals.push(r.byMonth[m]); }));
  const winCount = allVals.filter(v => v > 0).length;
  const winRate = allVals.length ? (winCount / allVals.length * 100).toFixed(1) : '--';

  host.innerHTML = `
    <div class="card-header" style="padding-bottom:0;">
      <div class="card-title">月度收益热力图</div>
      <div style="font-size:12px;color:var(--text3);">红=上涨 绿=下跌 · 颜色越深幅度越大 · 悬停看精确值</div>
    </div>
    <div style="display:flex;gap:6px;align-items:center;padding:12px;flex-wrap:wrap;">
      ${yearBtns}
      <span style="font-size:12px;color:var(--text3);margin-left:12px;">
        共 ${allVals.length} 个「基金×月份」观测，上涨 ${winCount} 个，胜率 <b style="color:${winCount / (allVals.length || 1) >= 0.5 ? 'var(--red)' : 'var(--green)'};">${winRate}%</b>
      </span>
    </div>
    <div style="overflow-x:auto;padding:0 12px 12px;max-height:520px;overflow-y:auto;">
      <table style="width:100%;border-collapse:collapse;">
        <thead>${head}</thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <div style="padding:0 12px 12px;font-size:11px;color:var(--text3);line-height:1.7;">
      * 月度收益 = 当月末累计净值 ÷ 上月末累计净值 − 1，已含期间分红再投效果。<br>
      * 首月无上月基准故留空；某月无净值记录则该格为空，不计入胜率。<br>
      * 年度列：选定年份时为该自然年收益；「全部」时为区间内各月收益连乘结果。
    </div>`;
}
