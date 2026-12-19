// Beauty App · Purchase Behaviour — page builders (layout) and renderers (queries + charts)
import {
  DATA_START, DATA_END, AB, COUNTRIES, CHANNELS, PAID, CH_COLOR, PAY_ORDER, PAY_COLOR, fmt, esc, q, W, ranges, state, tok,
  ec, tipBox, base, axisCat, axisVal, eurAxis, pctAxis, card, $c, setHead, setLegend, setNote, table, setTable, deltaHtml,
  kpiTile, setKpi, bucketSql, buckets, bucketLabel, orderKpis, ratio, chg,
} from './core.js';

export const BUILD = {};
export const RENDER = {};
const mk = (root, cls) => { const d = document.createElement('div'); d.className = cls; root.appendChild(d); return d; };
const byKey = (rows, k, v) => Object.fromEntries(rows.map(r => [r[k], r[v]]));
const tiles = page => Object.fromEntries([...document.querySelectorAll(`#page-${page} .kpi`)].map(e => [e.dataset.k, e]));
const S = (bs, m) => bs.map(b => m[b] ?? 0);
const shiftedBucket = grain => bucketSql(grain, `(d + INTERVAL 1 YEAR)::DATE`);
// normal CDF for z-tests
const ncdf = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
export function propTest(x1, n1, x2, n2) {
  const p1 = x1 / n1, p2 = x2 / n2, p = (x1 + x2) / (n1 + n2);
  const se0 = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  const z = (p2 - p1) / se0;
  const se = Math.sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2);
  return { p1, p2, lift: p2 / p1 - 1, lo: (p2 - p1 - 1.96 * se) / p1, hi: (p2 - p1 + 1.96 * se) / p1, pval: 2 * (1 - ncdf(Math.abs(z))) };
}
function meanTest(m1, s1, n1, m2, s2, n2) {
  const se = Math.sqrt(s1 * s1 / n1 + s2 * s2 / n2), z = (m2 - m1) / se;
  return { p1: m1, p2: m2, lift: m2 / m1 - 1, lo: (m2 - m1 - 1.96 * se) / m1, hi: (m2 - m1 + 1.96 * se) / m1, pval: 2 * (1 - ncdf(Math.abs(z))) };
}
const hbarLabel = (t, fmtFn) => ({ show: true, position: 'right', color: t['ink-2'], fontSize: 11, formatter: p => fmtFn(p) });

// =============================================================================
// OVERVIEW
// =============================================================================
BUILD.overview = root => {
  const k = mk(root, 'kpis');
  kpiTile(k, { key: 'rev', label: 'Net revenue', tip: 'Item revenue after discounts, in EUR. Excludes cancelled and returned orders and shipping fees.' });
  kpiTile(k, { key: 'orders', label: 'Orders', tip: 'Paid orders, excluding cancelled ones.' });
  kpiTile(k, { key: 'aov', label: 'Avg order value', tip: 'Net revenue / completed orders.' });
  kpiTile(k, { key: 'buyers', label: 'Buyers', tip: 'Users with at least one paid order in the period.' });
  kpiTile(k, { key: 'cr', label: 'Conversion', tip: 'Session conversion: share of app sessions that end with a purchase.' });
  kpiTile(k, { key: 'active', label: 'Active users', tip: 'Users with at least one app session in the period.' });
  const g1 = mk(root, 'grid g21');
  card(g1, { id: 'ov-trend', title: 'Net revenue over time', h: 'tall' });
  card(g1, { id: 'ov-cat', title: 'Revenue by category', sub: 'Bar = net revenue · label = change vs same period last year', h: 'tall' });
  const g2 = mk(root, 'grid g2 mt');
  card(g2, { id: 'ov-country', title: 'Revenue by market', sub: 'Bar = net revenue · label = change vs same period last year' });
  card(g2, { id: 'ov-cr', title: 'Session conversion over time', sub: 'Share of sessions that end with a purchase' });
};
RENDER.overview = async () => {
  const R = ranges(), t = tok(), grain = R.grain, bs = buckets(R.cur, grain), labels = bs.map(b => bucketLabel(b, grain));
  const [cur, prev] = await Promise.all([orderKpis(R.cur), R.prev ? orderKpis(R.prev) : null]);
  const done = "status='completed'";
  const tr = await q(`SELECT ${bucketSql(grain)} AS b, sum(net_revenue_eur) AS rev, count(*) AS n FROM o ${W({ extra: [done] })} GROUP BY 1`);
  const trP = R.prev ? await q(`SELECT ${shiftedBucket(grain)} AS b, sum(net_revenue_eur) AS rev FROM o ${W({ range: R.prev, extra: [done] })} GROUP BY 1`) : [];
  const cr = await q(`SELECT ${bucketSql(grain)} AS b, avg(b::INT) AS cr, count(DISTINCT user_id) AS au FROM sess ${W()} GROUP BY 1`);
  const crP = R.prev ? await q(`SELECT ${shiftedBucket(grain)} AS b, avg(b::INT) AS cr FROM sess ${W({ range: R.prev })} GROUP BY 1`) : [];
  const revM = byKey(tr, 'b', 'rev'), revP = byKey(trP, 'b', 'rev'), nM = byKey(tr, 'b', 'n');
  const crM = byKey(cr, 'b', 'cr'), crPM = byKey(crP, 'b', 'cr'), auM = byKey(cr, 'b', 'au');

  const T = tiles('overview');
  setKpi(T.rev, { value: fmt.eur(cur.rev), delta: prev && chg(cur.rev, prev.rev), spark: S(bs, revM) });
  setKpi(T.orders, { value: fmt.num(cur.orders), delta: prev && chg(cur.orders, prev.orders), spark: S(bs, nM) });
  setKpi(T.aov, { value: fmt.eur(cur.aov), delta: prev && chg(cur.aov, prev.aov) });
  setKpi(T.buyers, { value: fmt.num(cur.buyers), delta: prev && chg(cur.buyers, prev.buyers) });
  setKpi(T.cr, { value: fmt.pct(cur.cr, 2), delta: prev && cur.cr - prev.cr, pp: true, spark: S(bs, crM) });
  setKpi(T.active, { value: fmt.num(cur.active), delta: prev && chg(cur.active, prev.active), spark: S(bs, auM) });

  // --- trend
  const partialIdx = -1;
  setHead('ov-trend', null, `${grain === 'month' ? 'Monthly' : 'Weekly'} · ${R.prev ? 'bars = this period, line = same period last year' : 'no prior-year data for this period'}`);
  setLegend('ov-trend', [{ name: 'Net revenue', color: t.primary }, ...(R.prev ? [{ name: 'Same period last year', color: t['compare-line'], line: true }] : [])]);
  ec($c('ov-trend', '.chart'), base(t, {
    tooltip: { ...base(t).tooltip, formatter: ps => tipBox(labels[ps[0].dataIndex] + (ps[0].dataIndex === partialIdx ? ' · partial' : ''),
      ps.map(p => ({ color: p.seriesIndex ? t['compare-line'] : t.primary, box: !p.seriesIndex, name: p.seriesName, value: fmt.eur(p.value) }))) },
    xAxis: axisCat(t, labels), yAxis: axisVal(t, { axisLabel: { color: t['ink-2'], formatter: eurAxis } }),
    series: [
      { name: 'Net revenue', type: 'bar', barMaxWidth: 26, barCategoryGap: '28%', itemStyle: { color: t.primary, borderRadius: [4, 4, 0, 0] },
        data: S(bs, revM).map((v, i) => ({ value: v, itemStyle: { opacity: i === partialIdx ? 0.45 : 1 } })) },
      ...(R.prev ? [{ name: 'Same period last year', type: 'line', data: S(bs, revP), symbol: 'circle', symbolSize: 5, z: 3,
        lineStyle: { width: 2, color: t['compare-line'] }, itemStyle: { color: t['compare-line'] } }] : []),
    ],
  }));
  setNote('ov-trend', '');
  setTable('ov-trend', [{ h: 'Period', k: 'p' }, { h: 'Net revenue', f: r => fmt.eur(r.v) }, { h: 'Last year', f: r => fmt.eur(r.ly) }, { h: 'Change', f: r => fmt.chg(chg(r.v, r.ly)) }],
    bs.map((b, i) => ({ p: labels[i], v: revM[b] ?? 0, ly: R.prev ? revP[b] ?? 0 : null })));

  // --- category
  const catQ = rng => q(`SELECT category_id, sum(net_eur) AS rev FROM oi ${W({ range: rng, extra: ["status='completed'"] })} GROUP BY 1`);
  const [cc, cp] = await Promise.all([catQ(R.cur), R.prev ? catQ(R.prev) : []]);
  const cpm = byKey(cp, 'category_id', 'rev');
  const cats = cc.map(r => ({ name: `Category ${r.category_id}`, rev: r.rev, yoy: R.prev ? chg(r.rev, cpm[r.category_id]) : null })).sort((a, b) => a.rev - b.rev);
  const best = R.prev ? cats.reduce((a, b) => (b.yoy > (a?.yoy ?? -9) ? b : a), null) : null;
  setLegend('ov-cat', best ? [{ name: 'Net revenue', color: t.primary }, { name: 'Fastest growing', color: t.highlight }] : []);
  ec($c('ov-cat', '.chart'), base(t, {
    grid: { left: 8, right: 64, top: 6, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: t.band } },
      formatter: ps => { const c = cats[ps[0].dataIndex]; return tipBox(c.name, [{ color: ps[0].color, box: true, name: 'net revenue', value: fmt.eur(c.rev) }, { color: 'transparent', name: 'vs last year', value: fmt.chg(c.yoy) }]); } },
    xAxis: axisVal(t, { axisLabel: { show: false }, splitLine: { show: false } }), yAxis: axisCat(t, cats.map(c => c.name)),
    series: [{ type: 'bar', barMaxWidth: 20, data: cats.map(c => ({ value: c.rev, itemStyle: { color: c === best ? t.highlight : t.primary, borderRadius: [0, 4, 4, 0] } })),
      label: hbarLabel(t, p => R.prev ? fmt.chg(cats[p.dataIndex].yoy) : fmt.eur(p.value)) }],
  }));
  setTable('ov-cat', [{ h: 'Category', k: 'name' }, { h: 'Net revenue', f: r => fmt.eur(r.rev) }, { h: 'vs LY', f: r => fmt.chg(r.yoy) }], [...cats].reverse());

  // --- country
  const coQ = rng => q(`SELECT country_code, sum(net_revenue_eur) AS rev FROM o ${W({ range: rng, extra: ["status='completed'"] })} GROUP BY 1`);
  const [kc, kp] = await Promise.all([coQ(R.cur), R.prev ? coQ(R.prev) : []]);
  const kpm = byKey(kp, 'country_code', 'rev');
  const cos = kc.map(r => ({ name: COUNTRIES[r.country_code], rev: r.rev, yoy: R.prev ? chg(r.rev, kpm[r.country_code]) : null })).sort((a, b) => a.rev - b.rev);
  ec($c('ov-country', '.chart'), base(t, {
    grid: { left: 8, right: 64, top: 6, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: t.band } },
      formatter: ps => { const c = cos[ps[0].dataIndex]; return tipBox(c.name, [{ color: t.primary, box: true, name: 'net revenue', value: fmt.eur(c.rev) }, { color: 'transparent', name: 'vs last year', value: fmt.chg(c.yoy) }]); } },
    xAxis: axisVal(t, { axisLabel: { show: false }, splitLine: { show: false } }), yAxis: axisCat(t, cos.map(c => c.name)),
    series: [{ type: 'bar', barMaxWidth: 18, itemStyle: { color: t.primary, borderRadius: [0, 4, 4, 0] }, data: cos.map(c => c.rev),
      label: hbarLabel(t, p => R.prev ? fmt.chg(cos[p.dataIndex].yoy) : fmt.eur(p.value)) }],
  }));
  setTable('ov-country', [{ h: 'Market', k: 'name' }, { h: 'Net revenue', f: r => fmt.eur(r.rev) }, { h: 'vs LY', f: r => fmt.chg(r.yoy) }], [...cos].reverse());

  // --- conversion
  setLegend('ov-cr', [{ name: 'This period', color: t.primary, line: true }, ...(R.prev ? [{ name: 'Same period last year', color: t['compare-line'], line: true }] : [])]);
  ec($c('ov-cr', '.chart'), base(t, {
    tooltip: { ...base(t).tooltip, formatter: ps => tipBox(labels[ps[0].dataIndex], ps.map(p => ({ color: p.seriesIndex ? t['compare-line'] : t.primary, name: p.seriesName, value: fmt.pct(p.value, 2) }))) },
    xAxis: axisCat(t, labels, { boundaryGap: false }), yAxis: axisVal(t, { scale: true, axisLabel: { color: t['ink-2'], formatter: v => (v * 100).toFixed(1) + '%' } }),
    series: [
      { name: 'This period', type: 'line', data: S(bs, crM), symbol: 'circle', symbolSize: 6, lineStyle: { width: 2, color: t.primary }, itemStyle: { color: t.primary } },
      ...(R.prev ? [{ name: 'Same period last year', type: 'line', data: S(bs, crPM), symbol: 'none', lineStyle: { width: 2, color: t['compare-line'] }, itemStyle: { color: t['compare-line'] } }] : []),
    ],
  }));
  setTable('ov-cr', [{ h: 'Period', k: 'p' }, { h: 'Conversion', f: r => fmt.pct(r.v, 2) }, { h: 'Last year', f: r => fmt.pct(r.ly, 2) }],
    bs.map((b, i) => ({ p: labels[i], v: crM[b], ly: crPM[b] })));
};

// =============================================================================
// FUNNEL
// =============================================================================
const STEPS = [['n', 'Sessions'], ['v', 'Viewed a product'], ['a', 'Added to cart'], ['c', 'Started checkout'], ['p', 'Entered payment'], ['b', 'Purchased']];
let funnelDim = 'platform';
BUILD.funnel = root => {
  const g = mk(root, 'grid g2');
  card(g, { id: 'fu-main', title: 'Session funnel', sub: 'Share of all sessions reaching each step · drop-off = share of the previous step that leaves', h: 'tall' });
  const c = card(g, { id: 'fu-break', title: 'Conversion by segment', sub: 'Step conversion · cells coloured vs the overall rate' });
  c.querySelector('.chart').remove();
  const seg = document.createElement('div');
  seg.className = 'seg'; seg.style.margin = '4px 0 8px';
  seg.innerHTML = ['platform:Platform', 'country:Market', 'channel:Channel'].map(s => { const [k, l] = s.split(':'); return `<button type="button" data-k="${k}" aria-pressed="${k === funnelDim}">${l}</button>`; }).join('');
  seg.addEventListener('click', e => { const k = e.target.dataset.k; if (!k) return; funnelDim = k; seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k)); RENDER.funnel(true); });
  c.insertBefore(seg, c.querySelector('.legend'));
  c.querySelector('.tview').style.display = 'block';
  c.querySelector('.tbl-btn').remove();
  const g2 = mk(root, 'grid g21 mt');
  card(g2, { id: 'fu-pay', title: 'Payment success by week', sub: 'Payment → purchase rate · red = weeks well below the market’s usual rate', h: 'tall' });
  card(g2, { id: 'fu-cart', title: 'Checkout rate by cart value', sub: 'Sessions with a filled cart that started checkout · free shipping from €25', h: 'tall' });
};
RENDER.funnel = async (onlyBreak) => {
  const R = ranges(), t = tok();
  const fq = rng => q(`SELECT count(*) AS n, sum(v::INT) AS v, sum(a::INT) AS a, sum(c::INT) AS c, sum(p::INT) AS p, sum(b::INT) AS b FROM sess ${W({ range: rng })}`);
  if (!onlyBreak) {
    const [[f], fp] = await Promise.all([fq(R.cur), R.prev ? fq(R.prev) : [null]]);
    const prevF = fp?.[0] ?? fp;
    const rows = STEPS.map(([k, l], i) => ({
      step: l, n: f[k], share: f[k] / f.n, stepConv: i ? f[k] / f[STEPS[i - 1][0]] : 1,
      lyShare: prevF ? prevF[k] / prevF.n : null,
    }));
    const el = $c('fu-main', '.chart');
    const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    const stageCols = dark ? ['#6d3a4a', '#7a4152', '#87495b', '#945064', '#a05a67', t.highlight] : ['#6b2741', '#7d3550', '#90435d', '#a3566c', '#b4677a', t.highlight];
    const mix = (hex, w) => { const n = parseInt(hex.slice(1), 16); const ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v + (255 - v) * w)); return '#' + ch.map(v => v.toString(16).padStart(2, '0')).join(''); };
    const lum = hex => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
    const H = el.clientHeight || 380, TOP = 34, BOT = 8, GAP = 5, N = rows.length;
    const h = (H - TOP - BOT - GAP * (N - 1)) / N;
    const cy = i => TOP + i * (h + GAP) + h / 2, by = i => TOP + i * (h + GAP) - GAP / 2;
    const worstI = rows.slice(1).reduce((a, r, i) => (r.stepConv < rows[a].stepConv ? i + 1 : a), 1);
    const graphic = [
      { type: 'text', right: '73%', top: 8, style: { text: 'STEP', fill: t['ink-2'], fontSize: 10.5, fontWeight: 700 } },
      { type: 'text', left: '84%', top: 8, style: { text: 'DROP-OFF', fill: t['ink-2'], fontSize: 10.5, fontWeight: 700 } },
      ...rows.map((r, i) => ({ type: 'text', right: '73%', top: cy(i) - 8, style: { text: r.step, fill: t.ink, fontSize: 12.5, fontWeight: 700 } })),
      ...rows.slice(1).map((r, k) => { const i = k + 1, bad = i === worstI; return { type: 'group', left: '84%', top: by(i) - 11, children: [
        { type: 'text', style: { text: '−' + fmt.pct(1 - r.stepConv, 0), fill: bad ? t.highlight : t.ink, fontSize: 14, fontWeight: 900 } },
        ...(bad ? [{ type: 'text', top: 17, style: { text: 'biggest drop', fill: t.highlight, fontSize: 10 } }] : []) ] }; }),
    ];
    ec(el, base(t, {
      grid: { show: false },
      tooltip: { trigger: 'item', confine: true, backgroundColor: t.surface, borderColor: t.rule, textStyle: { color: t.ink, fontSize: 12 }, formatter: p => { const r = rows[p.dataIndex]; return tipBox(r.step, [
        { color: stageCols[p.dataIndex], box: true, name: 'of all sessions', value: fmt.pct(r.share, 1) }, { color: 'transparent', name: 'sessions', value: fmt.int(r.n) },
        ...(p.dataIndex ? [{ color: 'transparent', name: 'dropped off since previous step', value: fmt.pct(1 - r.stepConv, 1) }] : []),
        ...(r.lyShare != null ? [{ color: 'transparent', name: 'share vs last year', value: fmt.pp(r.share - r.lyShare, 2) }] : [])]); } },
      graphic,
      series: [{ type: 'funnel', sort: 'none', left: '29%', width: '52%', top: TOP, bottom: BOT, gap: GAP, min: 0, max: 1, minSize: '30%', maxSize: '100%', funnelAlign: 'center',
        data: rows.map((r, i) => ({ name: r.step, value: r.share, itemStyle: { borderWidth: 0, color: { type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: stageCols[i] }, { offset: 0.5, color: mix(stageCols[i], 0.16) }, { offset: 1, color: stageCols[i] }] } },
        })),
        label: { show: true, position: 'inside', formatter: p => `{${lum(stageCols[p.dataIndex]) > 0.6 ? 'vd' : 'v'}|${fmt.pct(rows[p.dataIndex].share, 1)}}\n{${lum(stageCols[p.dataIndex]) > 0.6 ? 'sd' : 's'}|${fmt.num(rows[p.dataIndex].n)} sessions}`,
          rich: { v: { color: '#ffffff', fontSize: 15, fontWeight: 900, lineHeight: 18 }, s: { color: 'rgba(255,255,255,.85)', fontSize: 10.5, lineHeight: 14 },
                  vd: { color: '#2a1d21', fontSize: 15, fontWeight: 900, lineHeight: 18 }, sd: { color: '#2a1d21', fontSize: 10.5, lineHeight: 14 } } },
        emphasis: { label: { show: true } } }],
    }));
    const worst = rows.slice(1).reduce((a, r) => (r.stepConv < a.stepConv ? r : a));
    setNote('fu-main', `Biggest drop-off: before <b>${esc(worst.step.toLowerCase())}</b> — ${fmt.pct(1 - worst.stepConv, 0)} of sessions leave at this step.`);
    setTable('fu-main', [{ h: 'Step', k: 'step' }, { h: 'Sessions', f: r => fmt.int(r.n) }, { h: '% of sessions', f: r => fmt.pct(r.share, 2) }, { h: 'Drop-off', f: r => r.step === 'Sessions' ? '—' : fmt.pct(1 - r.stepConv, 1) }, { h: 'vs LY', f: r => r.lyShare == null ? '—' : fmt.pp(r.share - r.lyShare, 2) }], rows);
  }

  // --- breakdown
  const dim = funnelDim === 'country' ? 'country_code' : funnelDim;
  const br = await q(`SELECT ${dim} AS k, count(*) AS n, sum(v::INT) AS v, sum(a::INT) AS a, sum(c::INT) AS c, sum(p::INT) AS p, sum(b::INT) AS b FROM sess ${W()} GROUP BY 1 ORDER BY n DESC`);
  const brP = R.prev ? byKey(await q(`SELECT ${dim} AS k, avg(b::INT) AS cr FROM sess ${W({ range: R.prev })} GROUP BY 1`), 'k', 'cr') : {};
  const tot = br.reduce((a, r) => { for (const k of ['n', 'v', 'a', 'c', 'p', 'b']) a[k] += r[k]; return a; }, { n: 0, v: 0, a: 0, c: 0, p: 0, b: 0 });
  const rate = (r, k, pk) => r[k] / r[pk];
  const tint = (v, ref) => { if (v == null || ref == null) return ''; const d = v / ref - 1; const a = Math.min(Math.abs(d) / 0.25, 1) * 0.55; return `background:color-mix(in srgb,${d < 0 ? t['div-neg'] : t['div-pos']} ${Math.round(a * 100)}%,transparent)`; };
  const cols = [
    { h: funnelDim === 'country' ? 'Market' : funnelDim === 'platform' ? 'Platform' : 'Channel', f: r => esc(funnelDim === 'country' ? COUNTRIES[r.k] : r.k), cls: 'l' },
    { h: 'Sessions', f: r => fmt.num(r.n) },
    ...[['v', 'n', 'View'], ['a', 'v', 'Cart'], ['c', 'a', 'Checkout'], ['p', 'c', 'Payment'], ['b', 'p', 'Purchase']].map(([k, pk, h]) => ({
      h, title: `${h} / previous step`, f: r => `<span style="padding:2px 6px;border-radius:3px;${tint(rate(r, k, pk), rate(tot, k, pk))}">${fmt.pct(rate(r, k, pk), 1)}</span>` })),
    { h: 'Overall', f: r => `<b>${fmt.pct(r.b / r.n, 2)}</b>` },
    { h: 'vs LY', f: r => brP[r.k] != null ? deltaHtml(r.b / r.n - brP[r.k], { pp: true }) : '—' },
  ];
  $c('fu-break', '.tview').innerHTML = table(cols, [...br, { ...tot, k: 'All selected', total: true }]).replace(/<tr>(<td class="l">All selected)/, '<tr style="font-weight:700">$1');
  setNote('fu-break', 'Teal = above the overall rate for that step, red = below. Darker = bigger gap.');
  if (onlyBreak) return;

  // --- payment success heatmap
  const pay = await q(`SELECT strftime(date_trunc('week', d), '%Y-%m-%d') AS w, country_code AS k, sum(p::INT) AS att, sum(b::INT) AS ok
    FROM sess ${W({ skip: [], extra: ['p'] })} GROUP BY 1, 2`);
  const base0 = {};
  for (const r of pay) (base0[r.k] ||= []).push(r.ok / r.att);
  const med = Object.fromEntries(Object.entries(base0).map(([k, a]) => { const s = [...a].sort((x, y) => x - y); return [k, s[Math.floor(s.length / 2)]]; }));
  const weeks = [...new Set(pay.map(r => r.w))].sort();
  const ks = Object.keys(med).sort((a, b) => COUNTRIES[a].localeCompare(COUNTRIES[b]));
  const cells = pay.filter(r => r.att >= 3).map(r => [weeks.indexOf(r.w), ks.indexOf(r.k), +(r.ok / r.att - med[r.k]).toFixed(4), r.ok / r.att, r.att]);
  ec($c('fu-pay', '.chart'), base(t, {
    grid: { left: 8, right: 12, top: 8, bottom: 52, containLabel: true },
    tooltip: { trigger: 'item', confine: true, backgroundColor: t.surface, borderColor: t.rule, textStyle: { color: t.ink, fontSize: 12 },
      formatter: p => tipBox(`${COUNTRIES[ks[p.value[1]]]} · week of ${fmt.day(weeks[p.value[0]])}`, [
        { color: 'transparent', name: 'payments succeeded', value: fmt.pct(p.value[3], 1) }, { color: 'transparent', name: 'vs usual', value: fmt.pp(p.value[2], 1) }, { color: 'transparent', name: 'payment attempts', value: fmt.int(p.value[4]) }]) },
    xAxis: axisCat(t, weeks.map(w => fmt.day(w)), { splitArea: { show: false }, axisLabel: { color: t['ink-2'], fontSize: 10, interval: Math.max(0, Math.ceil(weeks.length / 12) - 1) } }),
    yAxis: axisCat(t, ks.map(k => COUNTRIES[k]), { splitArea: { show: false } }),
    visualMap: { type: 'continuous', min: -0.3, max: 0.05, dimension: 2, orient: 'horizontal', left: 'center', bottom: 0, itemHeight: 140, itemWidth: 10, calculable: false,
      text: ['as usual', '−30 pp'], textStyle: { color: t['ink-2'], fontSize: 11 }, inRange: { color: [t['div-neg'], t['div-mid'], t['div-mid']] } },
    series: [{ type: 'heatmap', data: cells, itemStyle: { borderColor: t.surface, borderWidth: 1.5, borderRadius: 2 }, emphasis: { itemStyle: { borderColor: t.ink, borderWidth: 1 } } }],
  }));
  const worstCell = cells.reduce((a, c) => (c[2] < (a?.[2] ?? 0) ? c : a), null);
  setNote('fu-pay', worstCell && worstCell[2] < -0.12 ? `Lowest week: <b>${COUNTRIES[ks[worstCell[1]]]}, week of ${fmt.dayY(weeks[worstCell[0]])}</b> — ${fmt.pct(worstCell[3], 0)} of payments succeeded (usually ${fmt.pct(med[ks[worstCell[1]]], 0)}).` : 'No week fell more than 12 pp below its market’s usual payment success rate.');
  setTable('fu-pay', [{ h: 'Week', k: 'w' }, { h: 'Market', f: r => COUNTRIES[r.k] }, { h: 'Attempts', f: r => fmt.int(r.att) }, { h: 'Success', f: r => fmt.pct(r.ok / r.att, 1) }, { h: 'vs usual', f: r => fmt.pp(r.ok / r.att - med[r.k]) }],
    [...pay].sort((a, b) => (a.ok / a.att - med[a.k]) - (b.ok / b.att - med[b.k])).slice(0, 60));

  // --- cart value bands
  const bands = await q(`SELECT CASE WHEN cart_eur < 10 THEN 0 WHEN cart_eur < 18 THEN 1 WHEN cart_eur < 25 THEN 2 WHEN cart_eur < 35 THEN 3 ELSE 4 END AS band,
      count(*) AS n, avg(c::INT) AS co FROM sess ${W({ extra: ['a'] })} GROUP BY 1 ORDER BY 1`);
  const BL = ['< €10', '€10–18', '€18–25', '€25–35', '€35+'];
  const bm = byKey(bands, 'band', 'co'), bn = byKey(bands, 'band', 'n');
  ec($c('fu-cart', '.chart'), base(t, {
    grid: { left: 8, right: 10, top: 34, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: t.band } }, formatter: ps => tipBox(`Cart value ${BL[ps[0].dataIndex]}`, [{ color: ps[0].color, box: true, name: 'started checkout', value: fmt.pct(ps[0].value, 1) }, { color: 'transparent', name: 'sessions with a cart', value: fmt.int(bn[ps[0].dataIndex]) }]) },
    xAxis: axisCat(t, BL.map((b, i) => i === 2 ? b + '\njust below free shipping' : b), { axisLabel: { color: t['ink-2'], fontSize: 11, interval: 0 } }), yAxis: axisVal(t, { max: 1, axisLabel: { color: t['ink-2'], formatter: pctAxis } }),
    series: [{ type: 'bar', barMaxWidth: 46, data: BL.map((_, i) => ({ value: bm[i] ?? 0, itemStyle: { color: i === 2 ? t.highlight : t.primary, borderRadius: [4, 4, 0, 0] } })),
      label: { show: true, position: 'top', color: t.ink, fontWeight: 700, fontSize: 12, formatter: p => fmt.pct(p.value, 0) }
    }],
  }));
  const others = [0, 1, 3, 4].map(i => bm[i]).filter(x => x != null);
  const avgO = others.reduce((a, b) => a + b, 0) / (others.length || 1);
  setNote('fu-cart', bm[2] != null ? `Carts just below the free-shipping threshold start checkout ${fmt.pp(bm[2] - avgO, 0).replace('+', '+')} vs other carts.` : '');
  setTable('fu-cart', [{ h: 'Cart value', f: r => BL[r.band] }, { h: 'Sessions', f: r => fmt.int(r.n) }, { h: 'Checkout rate', f: r => fmt.pct(r.co, 1) }], bands);
};

// =============================================================================
// COHORTS
// =============================================================================
let cohortMetric = 'active';
BUILD.cohorts = root => {
  const c = card(root, { id: 'co-heat', title: 'Monthly install cohorts', sub: '', h: 'tall' });
  const seg = document.createElement('div');
  seg.className = 'seg'; seg.style.margin = '4px 0 6px';
  seg.innerHTML = [['active', 'Active users %'], ['buyers', 'Buyers % (cumulative)'], ['rev', 'Revenue per user (cumulative)']].map(([k, l]) => `<button type="button" data-k="${k}" aria-pressed="${k === cohortMetric}">${l}</button>`).join('');
  seg.addEventListener('click', e => { const k = e.target.dataset.k; if (!k) return; cohortMetric = k; seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k)); RENDER.cohorts(); });
  c.insertBefore(seg, c.querySelector('.legend'));
  c.querySelector('.chart').style.height = '460px';
  const g = mk(root, 'grid g2 mt');
  card(g, { id: 'co-curve', title: 'Retention curve', sub: 'Share of each cohort active N months after install' });
  card(g, { id: 'co-bf', title: 'Black Friday buyers come back less', sub: 'Share of first-time buyers who place a 2nd order within N days · first orders Oct–Dec 2025' });
};
RENDER.cohorts = async () => {
  const R = ranges(), t = tok();
  const from = R.cur.from < DATA_START ? DATA_START : R.cur.from;
  const uw = W({ d: 'install_date', range: { from, to: R.cur.to } });
  const rows = await q(`
    WITH c AS (SELECT user_id, date_trunc('month', install_date) AS cm FROM u ${uw}),
    sz AS (SELECT cm, count(*) AS n FROM c GROUP BY 1),
    act AS (SELECT DISTINCT s.user_id, c.cm, date_diff('month', c.cm, date_trunc('month', s.d)) AS k FROM sess s JOIN c USING(user_id)),
    a AS (SELECT cm, k, count(*) AS users FROM act WHERE k BETWEEN 0 AND 12 GROUP BY 1, 2),
    fo AS (SELECT o.user_id, c.cm, min(date_diff('month', c.cm, date_trunc('month', o.d))) AS k FROM o JOIN c USING(user_id) WHERE o.status <> 'cancelled' GROUP BY 1, 2),
    b AS (SELECT cm, k, count(*) AS buyers FROM fo WHERE k BETWEEN 0 AND 12 GROUP BY 1, 2),
    r AS (SELECT c.cm, date_diff('month', c.cm, date_trunc('month', o.d)) AS k, sum(o.net_revenue_eur) AS rev FROM o JOIN c USING(user_id) WHERE o.status = 'completed' GROUP BY 1, 2)
    SELECT strftime(sz.cm, '%Y-%m') AS cohort, sz.n, g.k, coalesce(a.users, 0) AS users, coalesce(b.buyers, 0) AS buyers, coalesce(r.rev, 0) AS rev
    FROM sz CROSS JOIN range(0, 13) g(k) LEFT JOIN a ON a.cm = sz.cm AND a.k = g.k LEFT JOIN b ON b.cm = sz.cm AND b.k = g.k LEFT JOIN r ON r.cm = sz.cm AND r.k = g.k
    ORDER BY 1, 3`);
  const lastFull = '2026-11';
  const cohorts = [...new Set(rows.map(r => r.cohort))];
  const addM = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return d.toISOString().slice(0, 7); };
  const grid = {};
  for (const c of cohorts) {
    let cb = 0, cr = 0;
    for (const r of rows.filter(x => x.cohort === c)) {
      cb += r.buyers; cr += r.rev;
      if (addM(c, r.k) > lastFull) continue;
      const v = cohortMetric === 'active' ? r.users / r.n : cohortMetric === 'buyers' ? cb / r.n : cr / r.n;
      (grid[c] ||= {})[r.k] = { v, n: r.n };
    }
  }
  for (let i = cohorts.length - 1; i >= 0; i--) if (!grid[cohorts[i]] || !Object.keys(grid[cohorts[i]]).length) cohorts.splice(i, 1);
  const data = [];
  cohorts.forEach((c, yi) => Object.entries(grid[c] || {}).forEach(([k, o]) => data.push([+k, yi, o.v, o.n])));
  const vals = data.filter(d => !(cohortMetric === 'active' && d[0] === 0)).map(d => d[2]);
  const vmax = Math.max(...vals, 0.0001);
  const f = v => cohortMetric === 'rev' ? fmt.eur(v, 0) : Math.round(v * 100) + '%';
  setHead('co-heat', null, `Rows = month of install (${cohorts.length} cohorts in the selected period) · columns = months since install · darker = higher.`);
  ec($c('co-heat', '.chart'), base(t, {
    grid: { left: 8, right: 12, top: 26, bottom: 46, containLabel: true },
    tooltip: { trigger: 'item', confine: true, backgroundColor: t.surface, borderColor: t.rule, textStyle: { color: t.ink, fontSize: 12 },
      formatter: p => tipBox(`Installed ${fmt.month(cohorts[p.value[1]])} · month ${p.value[0]}`, [{ color: 'transparent', name: cohortMetric === 'active' ? 'of cohort active' : cohortMetric === 'buyers' ? 'of cohort have bought' : 'net revenue per installed user', value: f(p.value[2]) }, { color: 'transparent', name: 'users in cohort', value: fmt.int(p.value[3]) }]) },
    xAxis: axisCat(t, [...Array(13).keys()].map(k => 'M' + k), { position: 'top', splitArea: { show: false }, axisLine: { show: false } }),
    yAxis: axisCat(t, cohorts.map(fmt.month), { inverse: true, splitArea: { show: false } }),
    visualMap: { min: 0, max: vmax, show: true, orient: 'horizontal', left: 'center', bottom: 0, itemHeight: 160, itemWidth: 10, calculable: false, dimension: 2,
      text: [f(vmax), f(0)], textStyle: { color: t['ink-2'], fontSize: 11 }, inRange: { color: [t['seq-0'], t['seq-1'], t['seq-2'], t['seq-3'], t['seq-4'], t['seq-5']] } },
    series: [{ type: 'heatmap', data, itemStyle: { borderColor: t.surface, borderWidth: 2, borderRadius: 2 },
      label: { show: cohorts.length <= 18, fontSize: 10, formatter: p => `{${p.value[2] > vmax * 0.55 ? 'w' : 'd'}|${f(p.value[2])}}`, rich: { w: { color: '#fff', fontSize: 10 }, d: { color: t.ink, fontSize: 10 } } },
      emphasis: { itemStyle: { borderColor: t.ink, borderWidth: 1 } } }],
  }));
  setTable('co-heat', [{ h: 'Cohort', f: r => fmt.month(r.c) }, { h: 'Users', f: r => fmt.int(r.n) }, ...[...Array(13).keys()].map(k => ({ h: 'M' + k, f: r => r.g[k] ? f(r.g[k].v) : '' }))],
    cohorts.map(c => ({ c, n: rows.find(r => r.cohort === c)?.n, g: grid[c] || {} })));

  // curve: weighted average active share by month offset (only active metric)
  const curve = [...Array(13).keys()].map(k => {
    let num = 0, den = 0;
    for (const c of cohorts) { const r = rows.find(x => x.cohort === c && x.k === k); if (r && addM(c, k) <= lastFull) { num += r.users; den += r.n; } }
    return den ? num / den : null;
  });
  ec($c('co-curve', '.chart'), base(t, {
    tooltip: { ...base(t).tooltip, formatter: ps => tipBox(`Month ${ps[0].dataIndex} after install`, [{ color: t.primary, name: 'active', value: fmt.pct(ps[0].value, 1) }]) },
    xAxis: axisCat(t, curve.map((_, k) => 'M' + k), { boundaryGap: false }), yAxis: axisVal(t, { max: 1, axisLabel: { color: t['ink-2'], formatter: pctAxis } }),
    series: [{ type: 'line', data: curve, symbol: 'circle', symbolSize: 6, lineStyle: { width: 2, color: t.primary }, itemStyle: { color: t.primary },
      areaStyle: { color: t['primary-soft'], opacity: 0.6 },
      label: { show: true, fontSize: 11, color: t.ink, formatter: p => [1, 3, 6, 12].includes(p.dataIndex) && p.value != null ? fmt.pct(p.value, 0) : '' } }],
  }));
  setNote('co-curve', 'Month 0 is the install month, so it is always 100%.');
  setTable('co-curve', [{ h: 'Month', f: r => 'M' + r.k }, { h: 'Active', f: r => fmt.pct(r.v, 1) }], curve.map((v, k) => ({ k, v })));

  // Black Friday repeat curve (fixed window, respects country/platform/channel)
  const bf = await q(`
    WITH f AS (SELECT user_id, d AS fd, d BETWEEN DATE '2025-11-27' AND DATE '2025-12-01' AS bf FROM o
               ${W({ range: { from: '2025-10-01', to: '2025-12-15' }, extra: ['is_first_order', "status <> 'cancelled'"] })}),
    s AS (SELECT f.user_id, f.bf, min(o.d) - f.fd AS days FROM f LEFT JOIN o ON o.user_id = f.user_id AND o.d > f.fd AND o.status <> 'cancelled' GROUP BY 1, 2, f.fd)
    SELECT bf, count(*) AS n, ${[30, 60, 90, 120, 150, 180].map(x => `avg(coalesce(days <= ${x}, false)::INT) AS d${x}`).join(', ')} FROM s GROUP BY 1`);
  const D = [30, 60, 90, 120, 150, 180];
  const bfr = bf.find(r => r.bf), oth = bf.find(r => !r.bf);
  setLegend('co-bf', [{ name: 'First order on Black Friday weekend', color: t.highlight, line: true }, { name: 'Other first orders, Oct–mid Dec', color: t.primary, line: true }]);
  ec($c('co-bf', '.chart'), base(t, {
    tooltip: { ...base(t).tooltip, formatter: ps => tipBox(`Within ${D[ps[0].dataIndex]} days`, ps.map(p => ({ color: p.color, name: p.seriesName, value: fmt.pct(p.value, 1) }))) },
    xAxis: axisCat(t, D.map(x => x + ' d'), { boundaryGap: false }), yAxis: axisVal(t, { axisLabel: { color: t['ink-2'], formatter: pctAxis } }),
    series: [
      { name: 'Black Friday', type: 'line', data: bfr ? D.map(x => bfr['d' + x]) : [], symbol: 'circle', symbolSize: 6, lineStyle: { width: 2, color: t.highlight }, itemStyle: { color: t.highlight },
        endLabel: { show: true, color: t.ink, fontSize: 11, formatter: p => fmt.pct(p.value, 0) } },
      { name: 'Other', type: 'line', data: oth ? D.map(x => oth['d' + x]) : [], symbol: 'circle', symbolSize: 6, lineStyle: { width: 2, color: t.primary }, itemStyle: { color: t.primary },
        endLabel: { show: true, color: t.ink, fontSize: 11, formatter: p => fmt.pct(p.value, 0) } },
    ],
    grid: { left: 8, right: 44, top: 18, bottom: 6, containLabel: true },
  }));
  setNote('co-bf', bfr && oth ? `${fmt.int(bfr.n)} Black Friday first-time buyers vs ${fmt.int(oth.n)} others. This chart ignores the period filter.` : 'Not enough buyers in this selection.');
  setTable('co-bf', [{ h: 'Group', f: r => r.bf ? 'Black Friday' : 'Other' }, { h: 'Buyers', f: r => fmt.int(r.n) }, ...D.map(x => ({ h: `≤${x}d`, f: r => fmt.pct(r['d' + x], 1) }))], bf);
};

// =============================================================================
// MARKETING
// =============================================================================
BUILD.marketing = root => {
  const k = mk(root, 'kpis');
  kpiTile(k, { key: 'spend', label: 'Ad spend', tip: 'Paid media + referral rewards + email costs. Spend is not split by platform.' });
  kpiTile(k, { key: 'inst', label: 'Installs (ad platforms)', tip: 'Installs reported by the ad platforms, incl. users who declined tracking.' });
  kpiTile(k, { key: 'cpi', label: 'Cost per install', tip: 'Ad spend / platform-reported installs.' });
  kpiTile(k, { key: 'cac', label: 'Cost per new buyer', tip: 'Ad spend / first-time buyers acquired via paid channels (attributed).' });
  kpiTile(k, { key: 'unattr', label: 'Unattributed installs', tip: 'Users who declined tracking (GDPR consent). Their channel is unknown in app data.' });
  const g = mk(root, 'grid g12');
  card(g, { id: 'mk-scatter', title: 'Cost vs value by channel', sub: 'x = cost per install · y = net revenue per user in first 90 days · bubble = installs', h: 'tall' });
  const c = card(g, { id: 'mk-table', title: 'Channel scorecard', sub: 'Users who installed in the selected period' });
  c.querySelector('.chart').remove(); c.querySelector('.tview').style.display = 'block'; c.querySelector('.tbl-btn').remove();
  const g2 = mk(root, 'grid g2 mt');
  card(g2, { id: 'mk-gap', title: 'Attribution gap', sub: 'Installs reported by ad platforms vs installs the app can attribute (tracking consent)' });
  card(g2, { id: 'mk-d30', title: '30-day retention by channel', sub: 'Share of installs still active 30+ days after install' });
};
async function channelStats(rng) {
  const R = { cur: rng };
  const end = rng.to, cut = new Date(Date.parse(end) - 90 * 864e5).toISOString().slice(0, 10);
  const uw = W({ d: 'install_date', range: rng });
  const users = await q(`
    WITH c AS (SELECT user_id, channel, install_date FROM u ${uw}),
    ret AS (SELECT c.user_id, max(s.d >= c.install_date + 30)::INT AS r30 FROM c JOIN sess s USING(user_id) GROUP BY 1),
    rev AS (SELECT c.user_id, sum(o.net_revenue_eur) FILTER (WHERE o.d < c.install_date + 90 AND o.status='completed') AS r90,
                   max(o.is_first_order::INT) FILTER (WHERE o.d BETWEEN DATE '${R.cur.from}' AND DATE '${R.cur.to}' AND o.status<>'cancelled') AS nb
            FROM c JOIN o USING(user_id) GROUP BY 1)
    SELECT channel, count(*) AS users,
      avg(r30) FILTER (WHERE install_date <= DATE '${end}' - 30) AS d30,
      sum(coalesce(r90, 0)) FILTER (WHERE install_date <= DATE '${cut}') / nullif(count(*) FILTER (WHERE install_date <= DATE '${cut}'), 0) AS rpu90,
      count(*) FILTER (WHERE install_date <= DATE '${cut}') AS n90,
      coalesce(sum(nb), 0) AS new_buyers
    FROM c LEFT JOIN ret USING(user_id) LEFT JOIN rev USING(user_id) GROUP BY 1`);
  const sp = await q(`SELECT channel, sum(spend_eur) AS spend, sum(installs_reported) AS inst, sum(clicks) AS clicks, sum(impressions) AS imp FROM sp ${W({ range: rng, skip: ['platform'] })} GROUP BY 1`);
  const spm = Object.fromEntries(sp.map(r => [r.channel, r]));
  return CHANNELS.map(ch => {
    const u0 = users.find(r => r.channel === ch) || { users: 0 };
    const s0 = spm[ch] || {};
    return { channel: ch, ...u0, spend: s0.spend ?? null, inst: s0.inst ?? null, cpi: s0.spend != null ? s0.spend / s0.inst : null,
      roas: s0.spend && u0.rpu90 != null ? (u0.rpu90 * (s0.inst || 0)) / s0.spend : null };
  }).filter(r => r.users > 0 || r.spend);
}
RENDER.marketing = async () => {
  const R = ranges(), t = tok();
  const [cs, csP] = await Promise.all([channelStats(R.cur), R.prev ? channelStats(R.prev) : null]);
  const sum = (a, k, f = () => true) => a.filter(f).reduce((s, r) => s + (r[k] || 0), 0);
  const paid = r => PAID.includes(r.channel);
  const agg = a => a && ({ spend: sum(a, 'spend'), inst: sum(a, 'inst'), nb: sum(a, 'new_buyers', paid), un: sum(a, 'users', r => r.channel === 'Unattributed'), all: sum(a, 'users') });
  const A = agg(cs), P = agg(csP);
  const T = tiles('marketing');
  setKpi(T.spend, { value: fmt.eur(A.spend), delta: P && chg(A.spend, P.spend), invert: true });
  setKpi(T.inst, { value: fmt.num(A.inst), delta: P && chg(A.inst, P.inst) });
  setKpi(T.cpi, { value: fmt.eur(A.spend / A.inst), delta: P && chg(A.spend / A.inst, P.spend / P.inst), invert: true });
  setKpi(T.cac, { value: fmt.eur(A.spend / A.nb), delta: P && chg(A.spend / A.nb, P.spend / P.nb), invert: true });
  setKpi(T.unattr, { value: fmt.pct(A.un / A.all, 1), delta: P && (A.un / A.all - P.un / P.all), pp: true, invert: true });
  const platNote = state.platforms.length ? ' Spend and platform-reported installs are not split by platform, so they ignore the platform filter.' : '';

  // scatter
  const pts = cs.filter(r => r.cpi != null && r.rpu90 != null);
  const maxX = Math.max(...pts.map(p => p.cpi), 1) * 1.15, maxY = Math.max(...pts.map(p => p.rpu90), 1) * 1.15;
  const maxI = Math.max(...pts.map(p => p.inst), 1);
  ec($c('mk-scatter', '.chart'), base(t, {
    grid: { left: 8, right: 84, top: 24, bottom: 26, containLabel: true },
    tooltip: { trigger: 'item', confine: true, backgroundColor: t.surface, borderColor: t.rule, textStyle: { color: t.ink, fontSize: 12 },
      formatter: p => { const r = pts[p.dataIndex]; return r ? tipBox(r.channel, [{ color: 'transparent', name: 'cost per install', value: fmt.eur(r.cpi) }, { color: 'transparent', name: '90-day revenue per user', value: fmt.eur(r.rpu90) }, { color: 'transparent', name: 'installs', value: fmt.int(r.inst) }, { color: 'transparent', name: '90-day ROAS', value: r.roas != null ? r.roas.toFixed(1) + '×' : '—' }]) : ''; } },
    xAxis: axisVal(t, { name: 'Cost per install', nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: t['ink-2'] }, max: +maxX.toFixed(1), axisLabel: { color: t['ink-2'], formatter: v => '€' + v } }),
    yAxis: axisVal(t, { name: '90-day revenue / user', nameTextStyle: { color: t['ink-2'], align: 'left' }, max: Math.ceil(maxY), axisLabel: { color: t['ink-2'], formatter: v => '€' + v } }),
    series: [{ type: 'scatter', data: pts.map(r => ({ value: [r.cpi, r.rpu90], symbolSize: 12 + 34 * Math.sqrt(r.inst / maxI),
        itemStyle: { color: t[CH_COLOR[r.channel]], opacity: 0.85, borderColor: t.surface, borderWidth: 2 } })),
      label: { show: true, position: 'right', color: t.ink, fontSize: 11.5, fontWeight: 700, formatter: p => pts[p.dataIndex].channel },
      labelLayout: { moveOverlap: 'shiftY' },
      markLine: { silent: true, symbol: 'none', lineStyle: { color: t['compare-line'], width: 1, type: 'solid' }, label: { formatter: 'revenue = cost per install', color: t['compare-line'], fontSize: 10, position: 'insideEndTop' },
        data: [[{ coord: [0, 0] }, { coord: [Math.min(maxX, maxY), Math.min(maxX, maxY)] }]] } }],
  }));
  setNote('mk-scatter', 'Top-left is best: cheap installs that spend a lot. Revenue counts the first 90 days after install, so the last 90 days of installs are excluded.' + platNote);
  setTable('mk-scatter', [{ h: 'Channel', k: 'channel' }, { h: 'CPI', f: r => fmt.eur(r.cpi) }, { h: '90d rev/user', f: r => fmt.eur(r.rpu90) }, { h: 'Installs', f: r => fmt.int(r.inst) }], pts);

  // scorecard
  const mx = Math.max(...cs.map(r => r.users));
  $c('mk-table', '.tview').innerHTML = table([
    { h: 'Channel', cls: 'l', f: r => `<span style="display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:7px;background:${t[CH_COLOR[r.channel]]}"></span>${esc(r.channel)}` },
    { h: 'Installs (app)', title: 'Installs attributed in app data', f: r => `<div class="bar-cell">${fmt.num(r.users)}<span class="b" style="width:${Math.round(50 * r.users / mx)}px"></span></div>` },
    { h: 'Spend', f: r => r.spend != null ? fmt.eur(r.spend) : '—' },
    { h: 'CPI', f: r => r.cpi != null ? fmt.eur(r.cpi) : '—' },
    { h: 'D30 ret.', f: r => fmt.pct(r.d30, 0) },
    { h: '90d rev/user', f: r => fmt.eur(r.rpu90) },
    { h: '90d ROAS', title: '90-day revenue of reported installs / spend', f: r => r.roas != null ? `<b style="color:${r.roas >= 1 ? t.pos : t.neg}">${r.roas.toFixed(1)}×</b>` : '—' },
  ], cs);
  setNote('mk-table', 'Organic and Unattributed users have no media cost. ROAS uses platform-reported installs × 90-day revenue per attributed user.' + platNote);

  // attribution gap
  const gap = cs.filter(r => PAID.includes(r.channel));
  setLegend('mk-gap', [{ name: 'Reported by ad platform', color: t.compare }, { name: 'Attributed in app', color: t.primary }]);
  ec($c('mk-gap', '.chart'), base(t, {
    tooltip: { ...base(t).tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: t.band } }, formatter: ps => { const r = gap[ps[0].dataIndex]; return tipBox(r.channel, [{ color: t.compare, box: true, name: 'reported', value: fmt.int(r.inst) }, { color: t.primary, box: true, name: 'attributed', value: fmt.int(r.users) }, { color: 'transparent', name: 'not attributable', value: fmt.pct(1 - r.users / r.inst, 0) }]); } },
    xAxis: axisCat(t, gap.map(r => r.channel), { axisLabel: { color: t['ink-2'], fontSize: 10.5, interval: 0 } }), yAxis: axisVal(t, { axisLabel: { color: t['ink-2'], formatter: v => fmt.num(v) } }),
    series: [
      { name: 'Reported', type: 'bar', barMaxWidth: 22, barGap: '8%', data: gap.map(r => r.inst), itemStyle: { color: t.compare, borderRadius: [4, 4, 0, 0] } },
      { name: 'Attributed', type: 'bar', barMaxWidth: 22, data: gap.map(r => r.users), itemStyle: { color: t.primary, borderRadius: [4, 4, 0, 0] },
        label: { show: true, position: 'top', fontSize: 10.5, color: t['ink-2'], formatter: p => '−' + fmt.pct(1 - gap[p.dataIndex].users / gap[p.dataIndex].inst, 0) } },
    ],
  }));
  setNote('mk-gap', 'Labels show the share of installs the app cannot attribute because the user declined tracking.' + platNote);
  setTable('mk-gap', [{ h: 'Channel', k: 'channel' }, { h: 'Reported', f: r => fmt.int(r.inst) }, { h: 'Attributed', f: r => fmt.int(r.users) }, { h: 'Gap', f: r => fmt.pct(1 - r.users / r.inst, 0) }], gap);

  // D30 by channel
  const d30 = cs.filter(r => r.d30 != null).sort((a, b) => a.d30 - b.d30);
  const avg = cs.reduce((a, r) => a + (r.d30 || 0) * r.users, 0) / cs.reduce((a, r) => a + (r.d30 != null ? r.users : 0), 0);
  ec($c('mk-d30', '.chart'), base(t, {
    grid: { left: 8, right: 48, top: 24, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: t.band } }, formatter: ps => tipBox(d30[ps[0].dataIndex].channel, [{ color: ps[0].color, box: true, name: 'active after 30 days', value: fmt.pct(ps[0].value, 1) }]) },
    xAxis: axisVal(t, { max: 1, axisLabel: { show: false }, splitLine: { show: false } }), yAxis: axisCat(t, d30.map(r => r.channel)),
    series: [{ type: 'bar', barMaxWidth: 18, data: d30.map(r => ({ value: r.d30, itemStyle: { color: r.d30 < avg * 0.8 ? t.highlight : t.primary, borderRadius: [0, 4, 4, 0] } })),
      label: hbarLabel(t, p => fmt.pct(p.value, 0)),
      markLine: { silent: true, symbol: 'none', lineStyle: { color: t['ink-2'], type: 'solid' }, label: { formatter: `avg ${fmt.pct(avg, 0)}`, color: t['ink-2'], fontSize: 11 }, data: [{ xAxis: avg }] } }],
  }));
  setTable('mk-d30', [{ h: 'Channel', k: 'channel' }, { h: 'D30 retention', f: r => fmt.pct(r.d30, 1) }, { h: 'Installs', f: r => fmt.int(r.users) }], [...d30].reverse());
};

// =============================================================================
// PRODUCTS
// =============================================================================
let prodSort = { k: 'rev', dir: -1 };
BUILD.products = root => {
  const g = mk(root, 'grid g2');
  card(g, { id: 'pr-cat', title: 'Category scorecard', sub: 'Bar = net revenue · label = change vs same period last year' });
  card(g, { id: 'pr-grow', title: 'Fastest-growing category', sub: '' });
  const g2 = mk(root, 'grid g21 mt');
  const c = card(g2, { id: 'pr-top', title: 'Product leaderboard', sub: 'Click a column to sort · NEW = launched in the last 12 months' });
  c.querySelector('.chart').remove(); const tv = c.querySelector('.tview'); tv.style.display = 'block'; tv.style.maxHeight = '420px'; c.querySelector('.tbl-btn').remove();
  tv.addEventListener('click', e => { const th = e.target.closest('th'); if (!th) return; const k = ['name', 'cat', 'views', 'atc', 'units', 'rev', 'yoy'][th.dataset.i]; prodSort = { k, dir: prodSort.k === k ? -prodSort.dir : -1 }; RENDER.products(true); });
  card(g2, { id: 'pr-gift', title: 'Gift sets: seasonal peaks', sub: 'Category 8 (gift sets) share of revenue, weekly', h: 'tall' });
};
let prodCache = null;
RENDER.products = async (onlySort) => {
  const R = ranges(), t = tok();
  if (!onlySort || !prodCache) {
    const pq = rng => q(`SELECT product_id, sum(net_eur) FILTER (WHERE status='completed') AS rev, sum(quantity) FILTER (WHERE status<>'cancelled') AS units FROM oi ${W({ range: rng })} GROUP BY 1`);
    const vq = rng => q(`SELECT product_id, sum(views) AS views, sum(atc) AS atc FROM pev ${W({ range: rng })} GROUP BY 1`);
    const [pc, pp, pv] = await Promise.all([pq(R.cur), R.prev ? pq(R.prev) : [], vq(R.cur)]);
    const prods = await q(`SELECT product_id, product_name, category_id, launch_date::VARCHAR AS launch FROM dim_product`);
    const ppm = byKey(pp, 'product_id', 'rev'), pvm = Object.fromEntries(pv.map(r => [r.product_id, r]));
    const newCut = new Date(Date.parse(R.cur.to) - 365 * 864e5).toISOString().slice(0, 10);
    prodCache = prods.map(p => {
      const c = pc.find(r => r.product_id === p.product_id) || {};
      const v = pvm[p.product_id] || {};
      return { id: p.product_id, name: p.product_name, cat: p.category_id, isNew: p.launch > newCut && p.launch <= R.cur.to, launch: p.launch,
        rev: c.rev || 0, units: c.units || 0, views: v.views || 0, atc: v.views ? v.atc / v.views : null, yoy: R.prev && ppm[p.product_id] ? chg(c.rev || 0, ppm[p.product_id]) : null };
    }).filter(p => p.launch <= R.cur.to);
  }
  // leaderboard
  const k = prodSort.k;
  const rows = [...prodCache].sort((a, b) => ((a[k] ?? -1e9) > (b[k] ?? -1e9) ? 1 : -1) * prodSort.dir).slice(0, 40);
  const mx = Math.max(...prodCache.map(p => p.rev), 1);
  const arrow = key => (prodSort.k === key ? (prodSort.dir < 0 ? ' ↓' : ' ↑') : '');
  $c('pr-top', '.tview').innerHTML = table([
    { h: 'Product' + arrow('name'), cls: 'l', f: r => `${esc(r.name)} ${r.isNew ? '<span class="badge new">New</span>' : ''}` },
    { h: 'Category' + arrow('cat'), cls: 'l', f: r => `Category ${r.cat}` },
    { h: 'Views' + arrow('views'), f: r => fmt.num(r.views) },
    { h: 'View → cart' + arrow('atc'), f: r => fmt.pct(r.atc, 1) },
    { h: 'Units' + arrow('units'), f: r => fmt.num(r.units) },
    { h: 'Net revenue' + arrow('rev'), f: r => `<div class="bar-cell">${fmt.eur(r.rev)}<span class="b" style="width:${Math.round(60 * r.rev / mx)}px"></span></div>` },
    { h: 'vs LY' + arrow('yoy'), f: r => r.isNew && r.yoy == null ? '<span class="badge new">New</span>' : deltaHtml(r.yoy) },
  ], rows, { sortable: true });
  if (onlySort) return;

  // category scorecard
  const cq = rng => q(`SELECT category_id AS c, sum(net_eur) FILTER (WHERE status='completed') AS rev FROM oi ${W({ range: rng })} GROUP BY 1`);
  const [cc, cp] = await Promise.all([cq(R.cur), R.prev ? cq(R.prev) : []]);
  const cpm = byKey(cp, 'c', 'rev');
  const cats = cc.map(r => ({ c: r.c, name: `Category ${r.c}`, rev: r.rev, yoy: R.prev ? chg(r.rev, cpm[r.c]) : null })).sort((a, b) => a.c - b.c);
  const best = R.prev ? cats.reduce((a, b) => (b.yoy > (a?.yoy ?? -9) ? b : a), null) : cats.reduce((a, b) => (b.rev > (a?.rev ?? -1) ? b : a), null);
  const META = { 1: 'shades', 2: 'shades', 3: 'shades', 4: 'care · 45-day cycle', 5: 'care · 60-day cycle', 6: '90-day cycle', 7: 'care · 40-day cycle', 8: 'gift sets' };
  ec($c('pr-cat', '.chart'), base(t, {
    grid: { left: 8, right: 64, top: 6, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: t.band } }, formatter: ps => { const c = cats[ps[0].dataIndex]; return tipBox(`${c.name} · ${META[c.c]}`, [{ color: ps[0].color, box: true, name: 'net revenue', value: fmt.eur(c.rev) }, { color: 'transparent', name: 'vs last year', value: fmt.chg(c.yoy) }]); } },
    xAxis: axisVal(t, { axisLabel: { show: false }, splitLine: { show: false } }),
    yAxis: axisCat(t, cats.map(c => c.name), { inverse: true, axisLabel: { color: t['ink-2'], fontSize: 11, formatter: (v, i) => `{a|${v}}\n{b|${META[cats[i].c]}}`, rich: { a: { color: t.ink, fontSize: 11.5, fontWeight: 700 }, b: { color: t['compare-line'], fontSize: 10 } } } }),
    series: [{ type: 'bar', barMaxWidth: 16, data: cats.map(c => ({ value: c.rev, itemStyle: { color: c === best && R.prev ? t.highlight : t.primary, borderRadius: [0, 4, 4, 0] } })),
      label: hbarLabel(t, p => R.prev ? fmt.chg(cats[p.dataIndex].yoy) : fmt.eur(p.value)) }],
  }));
  setTable('pr-cat', [{ h: 'Category', k: 'name' }, { h: 'Type', f: r => META[r.c] }, { h: 'Net revenue', f: r => fmt.eur(r.rev) }, { h: 'vs LY', f: r => fmt.chg(r.yoy) }], cats);

  // fastest growing: monthly revenue split new vs core products
  if (best) {
    const newCut = new Date(Date.parse(R.cur.to) - 365 * 864e5).toISOString().slice(0, 10);
    const grain = R.grain, bs = buckets(R.cur, grain), labels = bs.map(b => bucketLabel(b, grain));
    const m = await q(`SELECT ${bucketSql(grain, 'oi.d')} AS b, (p.launch_date > DATE '${newCut}') AS nw, sum(net_eur) AS rev
      FROM oi JOIN dim_product p USING(product_id, category_id) ${W({ d: 'oi.d', extra: [`oi.category_id = ${best.c}`, "status='completed'"] })} GROUP BY 1, 2`);
    const mP = R.prev ? await q(`SELECT ${bucketSql(grain, '(oi.d + INTERVAL 1 YEAR)::DATE')} AS b, sum(net_eur) AS rev FROM oi ${W({ d: 'oi.d', range: R.prev, extra: [`oi.category_id = ${best.c}`, "status='completed'"] })} GROUP BY 1`) : [];
    const core = Object.fromEntries(m.filter(r => !r.nw).map(r => [r.b, r.rev])), nw = Object.fromEntries(m.filter(r => r.nw).map(r => [r.b, r.rev])), ly = byKey(mP, 'b', 'rev');
    const hasNew = Object.keys(nw).length > 0;
    setHead('pr-grow', R.prev ? `Fastest-growing: ${best.name} (${fmt.chg(best.yoy)} vs LY)` : `Largest category: ${best.name}`,
      hasNew ? `Stacked: core range vs products launched in the last 12 months${R.prev ? ' · line = last year' : ''}` : `Monthly net revenue${R.prev ? ' · line = last year' : ''}`);
    setLegend('pr-grow', [{ name: 'Core range', color: t.primary }, ...(hasNew ? [{ name: 'New products', color: t.highlight }] : []), ...(R.prev ? [{ name: 'Last year (total)', color: t['compare-line'], line: true }] : [])]);
    ec($c('pr-grow', '.chart'), base(t, {
      tooltip: { ...base(t).tooltip, formatter: ps => tipBox(labels[ps[0].dataIndex], ps.map(p => ({ color: p.color, box: p.seriesType === 'bar', name: p.seriesName, value: fmt.eur(p.value) }))) },
      xAxis: axisCat(t, labels), yAxis: axisVal(t, { axisLabel: { color: t['ink-2'], formatter: eurAxis } }),
      series: [
        { name: 'Core range', type: 'bar', stack: 'r', barMaxWidth: 24, data: S(bs, core), itemStyle: { color: t.primary, borderRadius: hasNew ? 0 : [4, 4, 0, 0] } },
        ...(hasNew ? [{ name: 'New products', type: 'bar', stack: 'r', data: S(bs, nw), itemStyle: { color: t.highlight, borderRadius: [4, 4, 0, 0] } }] : []),
        ...(R.prev ? [{ name: 'Last year', type: 'line', data: S(bs, ly), symbol: 'none', lineStyle: { width: 2, color: t['compare-line'] }, itemStyle: { color: t['compare-line'] } }] : []),
      ],
    }));
    const newNames = prodCache.filter(p => p.cat === best.c && p.isNew).map(p => p.name);
    setNote('pr-grow', hasNew ? `New in ${best.name}: ${newNames.map(esc).join(', ')}.` : '');
    setTable('pr-grow', [{ h: 'Period', k: 'p' }, { h: 'Core', f: r => fmt.eur(r.c) }, { h: 'New', f: r => fmt.eur(r.n) }, { h: 'Last year', f: r => fmt.eur(r.l) }], bs.map((b, i) => ({ p: labels[i], c: core[b] || 0, n: nw[b] || 0, l: ly[b] })));
  }

  // gift seasonality (weekly)
  const gw = await q(`SELECT strftime(date_trunc('week', d), '%Y-%m-%d') AS w, sum(net_eur) FILTER (WHERE category_id = 8) / sum(net_eur) AS share, sum(net_eur) AS rev
    FROM oi ${W({ extra: ["status='completed'"] })} GROUP BY 1 ORDER BY 1`);
  const md = await q(`SELECT min(mothers_day_2025)::VARCHAR AS a25, max(mothers_day_2025)::VARCHAR AS b25, min(mothers_day_2026)::VARCHAR AS a26, max(mothers_day_2026)::VARCHAR AS b26 FROM dim_country ${state.countries.length ? W({ skip: ['date', 'platform', 'channel'] }) : ''}`);
  const wk = gw.map(r => r.w);
  const near = s => { let best = null; for (const w of wk) if (w <= s) best = w; return best ?? wk[0]; };
  const back = (s, n) => new Date(Date.parse(s) - n * 864e5).toISOString().slice(0, 10);
  const areas = [];
  const add = (name, a, b) => { if (b < R.cur.from || a > R.cur.to || !wk.length) return; areas.push([{ name, xAxis: fmt.day(near(a < R.cur.from ? R.cur.from : a)) }, { xAxis: fmt.day(near(b > R.cur.to ? R.cur.to : b)) }]); };
  for (const y of [2025, 2026]) {
    add('Valentine’s', `${y}-02-01`, `${y}-02-14`);
    const m = md[0]; add('Mother’s Day', back(m['a' + String(y).slice(2)], 12), m['b' + String(y).slice(2)]);
    add('Holidays', y === 2025 ? '2025-11-27' : '2026-11-26', `${y}-12-22`);
  }
  ec($c('pr-gift', '.chart'), base(t, {
    grid: { left: 8, right: 40, top: 30, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, formatter: ps => tipBox('Week of ' + fmt.dayY(wk[ps[0].dataIndex]), [{ color: t.c4, name: 'gift-set share of revenue', value: fmt.pct(ps[0].value, 1) }]) },
    xAxis: axisCat(t, wk.map(w => fmt.day(w)), { boundaryGap: false, axisLabel: { color: t['ink-2'], fontSize: 10, interval: Math.max(0, Math.ceil(wk.length / 7) - 1) } }),
    yAxis: axisVal(t, { axisLabel: { color: t['ink-2'], formatter: pctAxis } }),
    series: [{ type: 'line', data: gw.map(r => r.share), symbol: 'none', lineStyle: { width: 2, color: t.c4 }, itemStyle: { color: t.c4 },
      markArea: { silent: true, itemStyle: { color: t.band, opacity: 1 }, label: { color: t['ink-2'], fontSize: 10, position: 'top', distance: 2 }, data: areas } }],
  }));
  setNote('pr-gift', 'Shaded = seasonal windows. Mother’s Day falls on different dates by market (early May in ES/HU, mid-May in DE/IT/NL, 26 May in PL, end of May in FR/SE).');
  setTable('pr-gift', [{ h: 'Week', k: 'w' }, { h: 'Gift share', f: r => fmt.pct(r.share, 1) }, { h: 'Revenue', f: r => fmt.eur(r.rev) }], gw);
};

// =============================================================================
// CUSTOMERS
// =============================================================================
const SEGMENTS = [
  ['Champions', 'Bought 3+ times, last order within 60 days', 'Early access to launches; ask for reviews and referrals'],
  ['Loyal', 'Bought 2+ times, last order within 120 days', 'Cross-sell a second category; bundle offers'],
  ['New', 'First order within the last 60 days', 'Onboarding series; nudge the 2nd order within 30 days'],
  ['At risk', 'Bought 2+ times, nothing for 120+ days', 'Win-back offer with a personal recommendation'],
  ['Lapsed one-timers', 'Single order, more than 60 days ago', 'Low-cost reminder; replenishment prompt if a care product'],
];
BUILD.customers = root => {
  const k = mk(root, 'kpis');
  kpiTile(k, { key: 'buyers', label: 'Buyers', tip: 'Users with a paid order in the period.' });
  kpiTile(k, { key: 'new', label: 'New buyers', tip: 'Users whose first-ever order is in the period.' });
  kpiTile(k, { key: 'repeat', label: 'Repeat buyers', tip: 'Buyers with 2+ orders in the period.' });
  kpiTile(k, { key: 'opb', label: 'Orders per buyer' });
  kpiTile(k, { key: 'ret', label: 'Revenue from returning', tip: 'Share of net revenue from orders that are not the customer’s first.' });
  const g = mk(root, 'grid g2');
  card(g, { id: 'cu-nr', title: 'New vs returning revenue', sub: 'Net revenue by first vs repeat orders' });
  card(g, { id: 'cu-repl', title: 'Replenishment window', sub: 'First-time buyers of care products: did they come back within the product cycle + 14 days?' });
  const c = card(root, { id: 'cu-rfm', title: 'Customer segments (RFM)', sub: 'Buyers in the period, segmented at the end of the period by recency and frequency', cls: 'mt' });
  c.querySelector('.chart').remove(); c.querySelector('.tview').style.display = 'block'; c.querySelector('.tbl-btn').remove();
};
RENDER.customers = async () => {
  const R = ranges(), t = tok();
  const kq = async rng => {
    const [r] = await q(`SELECT count(DISTINCT user_id) AS buyers, count(DISTINCT user_id) FILTER (WHERE is_first_order) AS nb, count(*) AS orders,
      sum(net_revenue_eur) FILTER (WHERE status='completed') AS rev, sum(net_revenue_eur) FILTER (WHERE status='completed' AND NOT is_first_order) AS rrev
      FROM o ${W({ range: rng, extra: ["status<>'cancelled'"] })}`);
    const [x] = await q(`SELECT count(*) AS rep FROM (SELECT user_id FROM o ${W({ range: rng, extra: ["status<>'cancelled'"] })} GROUP BY 1 HAVING count(*) >= 2)`);
    return { ...r, ...x };
  };
  const [a, b] = await Promise.all([kq(R.cur), R.prev ? kq(R.prev) : null]);
  const T = tiles('customers');
  setKpi(T.buyers, { value: fmt.num(a.buyers), delta: b && chg(a.buyers, b.buyers) });
  setKpi(T.new, { value: fmt.num(a.nb), delta: b && chg(a.nb, b.nb) });
  setKpi(T.repeat, { value: fmt.pct(a.rep / a.buyers, 1), delta: b && (a.rep / a.buyers - b.rep / b.buyers), pp: true });
  setKpi(T.opb, { value: (a.orders / a.buyers).toFixed(2), delta: b && chg(a.orders / a.buyers, b.orders / b.buyers) });
  setKpi(T.ret, { value: fmt.pct(a.rrev / a.rev, 1), delta: b && (a.rrev / a.rev - b.rrev / b.rev), pp: true });

  // new vs returning
  const grain = R.grain, bs = buckets(R.cur, grain), labels = bs.map(x => bucketLabel(x, grain));
  const nr = await q(`SELECT ${bucketSql(grain)} AS b, is_first_order AS f, sum(net_revenue_eur) AS rev FROM o ${W({ extra: ["status='completed'"] })} GROUP BY 1, 2`);
  const nM = Object.fromEntries(nr.filter(r => r.f).map(r => [r.b, r.rev])), rM = Object.fromEntries(nr.filter(r => !r.f).map(r => [r.b, r.rev]));
  setLegend('cu-nr', [{ name: 'Returning customers', color: t.primary }, { name: 'First orders', color: t.c3 }]);
  ec($c('cu-nr', '.chart'), base(t, {
    tooltip: { ...base(t).tooltip, formatter: ps => tipBox(labels[ps[0].dataIndex], ps.map(p => ({ color: p.color, box: true, name: p.seriesName, value: fmt.eur(p.value) }))) },
    xAxis: axisCat(t, labels), yAxis: axisVal(t, { axisLabel: { color: t['ink-2'], formatter: eurAxis } }),
    series: [
      { name: 'Returning', type: 'bar', stack: 'x', barMaxWidth: 26, data: S(bs, rM), itemStyle: { color: t.primary, borderColor: t.surface, borderWidth: 1 } },
      { name: 'First orders', type: 'bar', stack: 'x', data: S(bs, nM), itemStyle: { color: t.c3, borderRadius: [4, 4, 0, 0], borderColor: t.surface, borderWidth: 1 } },
    ],
  }));
  setTable('cu-nr', [{ h: 'Period', k: 'p' }, { h: 'Returning', f: r => fmt.eur(r.r) }, { h: 'First orders', f: r => fmt.eur(r.n) }], bs.map((x, i) => ({ p: labels[i], r: rM[x] || 0, n: nM[x] || 0 })));

  // replenishment (first care-product order in period, with enough follow-up)
  const rp = await q(`
    WITH f AS (SELECT o.user_id, o.d AS fd, max(c.repurchase_cycle_days) AS cyc
               FROM o JOIN oi USING(order_id) JOIN dim_category c USING(category_id)
               ${W({ d: 'o.d', extra: ['o.is_first_order', "o.status<>'cancelled'", 'c.repurchase_cycle_days IS NOT NULL'] }).replace(/country_code/g, 'o.country_code').replace(/platform IN/g, 'o.platform IN').replace(/channel IN/g, 'o.channel IN')}
               GROUP BY 1, 2),
    x AS (SELECT f.user_id, f.cyc,
            max((o.d > f.fd AND o.d <= f.fd + (f.cyc + 14)::INT)::INT) AS ontime,
            max((o.d > f.fd + (f.cyc + 14)::INT)::INT) AS later
          FROM f LEFT JOIN o ON o.user_id = f.user_id AND o.status <> 'cancelled' AND o.d <= DATE '${DATA_END}'
          WHERE f.fd + (f.cyc + 74)::INT <= DATE '${DATA_END}' GROUP BY 1, 2)
    SELECT count(*) AS n, avg(ontime) AS ontime, avg(later) FILTER (WHERE ontime = 1) AS later_on, avg(later) FILTER (WHERE ontime = 0) AS later_off,
           count(*) FILTER (WHERE ontime = 0) AS n_off FROM x`);
  const r0 = rp[0];
  const bars = [{ k: 'Came back on time', v: r0.later_on }, { k: 'Did not come back on time', v: r0.later_off }];
  ec($c('cu-repl', '.chart'), base(t, {
    grid: { left: 8, right: 10, top: 34, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: t.band } }, formatter: ps => tipBox(bars[ps[0].dataIndex].k, [{ color: ps[0].color, box: true, name: 'order again later', value: fmt.pct(ps[0].value, 1) }]) },
    xAxis: axisCat(t, bars.map(b => b.k)), yAxis: axisVal(t, { axisLabel: { color: t['ink-2'], formatter: pctAxis } }),
    series: [{ type: 'bar', barMaxWidth: 70, data: bars.map((b, i) => ({ value: b.v, itemStyle: { color: i ? t.highlight : t.primary, borderRadius: [4, 4, 0, 0] } })),
      label: { show: true, position: 'top', color: t.ink, fontWeight: 900, fontSize: 14, formatter: p => fmt.pct(p.value, 0) } }],
  }));
  setHead('cu-repl', null, `${fmt.pct(r0.ontime, 0)} of ${fmt.int(r0.n)} first-time care buyers came back within cycle + 14 days. Bars show how many of each group ever order again later.`);
  setNote('cu-repl', 'Care cycles: Category 4 = 45 days, 5 = 60, 6 = 90, 7 = 40. Buyers with less than cycle + 74 days of follow-up are excluded.');
  setTable('cu-repl', [{ h: 'Group', k: 'k' }, { h: 'Order again later', f: r => fmt.pct(r.v, 1) }], bars);

  // RFM
  const rfm = await q(`
    WITH x AS (SELECT user_id, count(*) AS f, max(d) AS last, sum(net_revenue_eur) FILTER (WHERE status='completed') AS m, bool_or(is_first_order) AS nw
               FROM o ${W({ extra: ["status<>'cancelled'"] })} GROUP BY 1),
    s AS (SELECT *, DATE '${R.cur.to}' - last AS rec,
          CASE WHEN f >= 3 AND DATE '${R.cur.to}' - last <= 60 THEN 'Champions'
               WHEN f >= 2 AND DATE '${R.cur.to}' - last <= 120 THEN 'Loyal'
               WHEN f = 1 AND DATE '${R.cur.to}' - last <= 60 THEN 'New'
               WHEN f >= 2 THEN 'At risk' ELSE 'Lapsed one-timers' END AS seg FROM x)
    SELECT seg, count(*) AS n, sum(coalesce(m, 0)) AS rev, avg(f) AS f, avg(rec) AS rec FROM s GROUP BY 1`);
  const tn = rfm.reduce((a, r) => a + r.n, 0), tr = rfm.reduce((a, r) => a + r.rev, 0);
  const rows = SEGMENTS.map(([name, def, act]) => ({ name, def, act, ...(rfm.find(r => r.seg === name) || { n: 0, rev: 0 }) }));
  const mx = Math.max(...rows.map(r => r.n), 1);
  $c('cu-rfm', '.tview').innerHTML = table([
    { h: 'Segment', cls: 'l', f: r => `<b>${esc(r.name)}</b><div style="color:var(--ink-3);font-size:11px;white-space:normal">${esc(r.def)}</div>` },
    { h: 'Customers', f: r => `<div class="bar-cell">${fmt.num(r.n)}<span class="b" style="width:${Math.round(70 * r.n / mx)}px"></span></div>` },
    { h: '% of buyers', f: r => fmt.pct(r.n / tn, 0) },
    { h: '% of revenue', f: r => fmt.pct(r.rev / tr, 0) },
    { h: 'Avg orders', f: r => r.f ? r.f.toFixed(1) : '—' },
    { h: 'Days since last', f: r => r.rec != null ? Math.round(r.rec) : '—' },
    { h: 'Suggested action', cls: 'l', f: r => `<span style="white-space:normal;display:inline-block;max-width:280px">${esc(r.act)}</span>` },
  ], rows);
};

// =============================================================================
// GEO & PAYMENTS
// =============================================================================
BUILD.geo = root => {
  const c = card(root, { id: 'geo-table', title: 'Market scorecard', sub: 'Selected period · change vs same period last year' });
  c.querySelector('.chart').remove(); c.querySelector('.tview').style.display = 'block'; c.querySelector('.tbl-btn').remove();
  const g = mk(root, 'grid g2 mt');
  card(g, { id: 'geo-mix', title: 'How each market pays', sub: 'Share of orders by payment method', h: 'tall' });
  card(g, { id: 'geo-aov', title: 'Average order value by payment method', sub: 'All selected markets · Klarna highlighted', h: 'tall' });
};
RENDER.geo = async () => {
  const R = ranges(), t = tok();
  const gq = rng => q(`SELECT country_code AS k, sum(net_revenue_eur) FILTER (WHERE status='completed') AS rev, count(*) FILTER (WHERE status<>'cancelled') AS orders,
      count(*) FILTER (WHERE status='completed') AS comp, avg((status='returned')::INT) AS ret FROM o ${W({ range: rng })} GROUP BY 1`);
  const sq = rng => q(`SELECT country_code AS k, avg(b::INT) AS cr, count(DISTINCT user_id) AS au FROM sess ${W({ range: rng })} GROUP BY 1`);
  const [g, gp, s, sp2] = await Promise.all([gq(R.cur), R.prev ? gq(R.prev) : [], sq(R.cur), R.prev ? sq(R.prev) : []]);
  const bnpl = byKey(await q(`SELECT country_code AS k, bnpl_available AS b FROM dim_country`), 'k', 'b');
  const P = Object.fromEntries(gp.map(r => [r.k, r])), Sx = Object.fromEntries(s.map(r => [r.k, r])), SP = Object.fromEntries(sp2.map(r => [r.k, r]));
  const rows = g.map(r => ({ ...r, aov: r.rev / r.comp, cr: Sx[r.k]?.cr, au: Sx[r.k]?.au, yoy: P[r.k] ? chg(r.rev, P[r.k].rev) : null,
    crd: SP[r.k] ? Sx[r.k]?.cr - SP[r.k].cr : null, aovd: P[r.k] ? chg(r.rev / r.comp, P[r.k].rev / P[r.k].comp) : null })).sort((a, b) => b.rev - a.rev);
  const mx = Math.max(...rows.map(r => r.rev), 1);
  $c('geo-table', '.tview').innerHTML = table([
    { h: 'Market', cls: 'l', f: r => `<b>${COUNTRIES[r.k]}</b>` },
    { h: 'Net revenue', f: r => `<div class="bar-cell">${fmt.eur(r.rev)}<span class="b" style="width:${Math.round(90 * r.rev / mx)}px"></span></div>` },
    { h: 'vs LY', f: r => deltaHtml(r.yoy) },
    { h: 'Orders', f: r => fmt.num(r.orders) },
    { h: 'AOV', f: r => fmt.eur(r.aov) },
    { h: 'AOV vs LY', f: r => deltaHtml(r.aovd) },
    { h: 'Session conv.', f: r => fmt.pct(r.cr, 2) },
    { h: 'Conv. vs LY', f: r => deltaHtml(r.crd, { pp: true }) },
    { h: 'Return rate', f: r => fmt.pct(r.ret, 1) },
    { h: 'BNPL', title: 'Buy now, pay later (Klarna) offered at checkout', f: r => bnpl[r.k] ? '<span class="badge sig">Klarna</span>' : '<span style="color:var(--ink-3)">—</span>' },
  ], rows);

  // payment mix
  const mix = await q(`SELECT country_code AS k, payment_method AS m, count(*) AS n FROM o ${W({ extra: ["status<>'cancelled'"] })} GROUP BY 1, 2`);
  const ks = [...new Set(mix.map(r => r.k))].sort((a, b) => COUNTRIES[b].localeCompare(COUNTRIES[a]));
  const tot = Object.fromEntries(ks.map(k => [k, mix.filter(r => r.k === k).reduce((a, r) => a + r.n, 0)]));
  const methods = PAY_ORDER.filter(m => mix.some(r => r.m === m));
  setLegend('geo-mix', methods.map(m => ({ name: m === 'Klarna' ? 'Klarna (BNPL)' : m === 'Wallet' ? 'Apple / Google Pay' : m, color: t[PAY_COLOR[m]] })));
  ec($c('geo-mix', '.chart'), base(t, {
    grid: { left: 8, right: 12, top: 6, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: t.band } }, formatter: ps => tipBox(COUNTRIES[ks[ps[0].dataIndex]], ps.filter(p => p.value > 0).map(p => ({ color: p.color, box: true, name: p.seriesName, value: fmt.pct(p.value, 0) }))) },
    xAxis: axisVal(t, { max: 1, axisLabel: { color: t['ink-2'], formatter: pctAxis } }), yAxis: axisCat(t, ks.map(k => COUNTRIES[k])),
    series: methods.map(m => ({ name: m, type: 'bar', stack: 'p', barMaxWidth: 24, itemStyle: { color: t[PAY_COLOR[m]], borderColor: t.surface, borderWidth: 2 },
      data: ks.map(k => (mix.find(r => r.k === k && r.m === m)?.n || 0) / tot[k]),
      label: { show: true, color: m === 'Wallet' || m === 'PayPal' ? '#2a1d21' : '#fff', fontSize: 10.5, fontWeight: 700, formatter: p => (p.value >= 0.12 ? Math.round(p.value * 100) + '%' : '') } })),
  }));
  setTable('geo-mix', [{ h: 'Market', f: r => COUNTRIES[r.k] }, ...methods.map(m => ({ h: m, f: r => fmt.pct((mix.find(x => x.k === r.k && x.m === m)?.n || 0) / tot[r.k], 0) }))], ks.map(k => ({ k })));

  // AOV by method
  const am = await q(`SELECT payment_method AS m, count(*) AS n, sum(net_revenue_eur) / count(*) AS aov FROM o ${W({ extra: ["status='completed'"] })} GROUP BY 1 ORDER BY aov`);
  const kl = await q(`SELECT payment_method = 'Klarna' AS k, avg(net_revenue_eur) AS aov FROM o ${W({ skip: ['country'], extra: ["status='completed'", "country_code IN ('DE','NL','SE')"] })} GROUP BY 1`);
  const bn = kl.find(r => r.k), restAvg = kl.find(r => !r.k)?.aov;
  ec($c('geo-aov', '.chart'), base(t, {
    grid: { left: 8, right: 56, top: 6, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: t.band } }, formatter: ps => { const r = am[ps[0].dataIndex]; return tipBox(r.m, [{ color: ps[0].color, box: true, name: 'avg order value', value: fmt.eur(r.aov) }, { color: 'transparent', name: 'orders', value: fmt.int(r.n) }]); } },
    xAxis: axisVal(t, { axisLabel: { show: false }, splitLine: { show: false } }), yAxis: axisCat(t, am.map(r => r.m === 'Wallet' ? 'Apple / Google Pay' : r.m === 'Klarna' ? 'Klarna (BNPL)' : r.m)),
    series: [{ type: 'bar', barMaxWidth: 20, data: am.map(r => ({ value: r.aov, itemStyle: { color: r.m === 'Klarna' ? t.highlight : t.primary, borderRadius: [0, 4, 4, 0] } })), label: hbarLabel(t, p => fmt.eur(p.value)) }],
  }));
  setNote('geo-aov', bn && restAvg ? `In Germany, the Netherlands and Sweden — the only markets offering it — Klarna orders are ${fmt.chg(bn.aov / restAvg - 1, 0)} larger than orders paid with other methods.` : 'Klarna (buy now, pay later) is offered only in Germany, the Netherlands and Sweden — none is in the current selection.');
  setTable('geo-aov', [{ h: 'Method', k: 'm' }, { h: 'Orders', f: r => fmt.int(r.n) }, { h: 'AOV', f: r => fmt.eur(r.aov) }], [...am].reverse());
};

// =============================================================================
// A/B TEST
// =============================================================================
export async function abStats() {
  const w = W({ skip: ['date'], extra: ['ab IS NOT NULL'] });
  const users = await q(`SELECT variant AS v, count(*) AS n FROM abu ${W({ skip: ['date'] })} GROUP BY 1 ORDER BY 1`);
  const atc = await q(`SELECT ab AS v, c.has_shades AS sh, sum(views) AS views, sum(atc) AS atc FROM pev JOIN dim_product USING(product_id) JOIN dim_category c USING(category_id) ${w} GROUP BY 1, 2`);
  const atcCat = await q(`SELECT ab AS v, category_id AS c, sum(views) AS views, sum(atc) AS atc FROM pev JOIN dim_product USING(product_id) ${w} GROUP BY 1, 2`);
  const conv = await q(`SELECT ab AS v, count(*) AS n, sum(b::INT) AS b FROM sess ${w} GROUP BY 1`);
  const ord = await q(`SELECT ab_variant AS v, count(*) AS n, avg(net_revenue_eur) AS aov, stddev(net_revenue_eur) AS sd, sum((status='returned')::INT) AS ret
      FROM o ${W({ skip: ['date'], extra: ['ab_variant IS NOT NULL', "status<>'cancelled'"] })} GROUP BY 1`);
  const daily = await q(`SELECT d::VARCHAR AS d, ab AS v, sum(views) AS views, sum(atc) AS atc FROM pev JOIN dim_product USING(product_id) JOIN dim_category c USING(category_id) ${w} AND c.has_shades GROUP BY 1, 2 ORDER BY 1`);
  const g = (rows, v, f = () => true) => rows.find(r => r.v === v && f(r)) || {};
  const res = {
    users: { A: g(users, 'A').n || 0, B: g(users, 'B').n || 0 },
    shade: propTest(g(atc, 'A', r => r.sh).atc, g(atc, 'A', r => r.sh).views, g(atc, 'B', r => r.sh).atc, g(atc, 'B', r => r.sh).views),
    other: propTest(g(atc, 'A', r => !r.sh).atc, g(atc, 'A', r => !r.sh).views, g(atc, 'B', r => !r.sh).atc, g(atc, 'B', r => !r.sh).views),
    conv: propTest(g(conv, 'A').b, g(conv, 'A').n, g(conv, 'B').b, g(conv, 'B').n),
    aov: meanTest(g(ord, 'A').aov, g(ord, 'A').sd, g(ord, 'A').n, g(ord, 'B').aov, g(ord, 'B').sd, g(ord, 'B').n),
    ret: propTest(g(ord, 'A').ret, g(ord, 'A').n, g(ord, 'B').ret, g(ord, 'B').n),
    atcCat, daily, atcRaw: atc, convRaw: conv, ordRaw: ord,
  };
  const n = res.users.A + res.users.B, chi = n ? ((res.users.A - n / 2) ** 2 + (res.users.B - n / 2) ** 2) / (n / 2) : 0;
  res.srm = { chi, p: 1 - (function (x) { return 2 * ncdf(Math.sqrt(x)) - 1; })(chi) };
  return res;
}
BUILD.ab = root => {
  const v = mk(root, 'verdict'); v.id = 'ab-verdict';
  const g0 = mk(root, 'grid g12');
  const c0 = card(g0, { id: 'ab-setup', title: 'Test setup', sub: '' });
  c0.querySelector('.chart').remove(); c0.querySelector('.tbl-btn').remove(); c0.querySelector('.tview').style.display = 'block';
  const c1 = card(g0, { id: 'ab-results', title: 'Results', sub: 'B vs A · 95% confidence interval · two-sided test' });
  c1.querySelector('.chart').remove(); c1.querySelector('.tbl-btn').remove(); c1.querySelector('.tview').style.display = 'block';
  const g = mk(root, 'grid g2 mt');
  card(g, { id: 'ab-cat', title: 'Add-to-cart lift by category', sub: 'B vs A, with 95% confidence interval', h: 'tall' });
  card(g, { id: 'ab-daily', title: 'Add-to-cart rate over the test, shade categories', sub: 'Cumulative rate by day', h: 'tall' });
};
RENDER.ab = async () => {
  const t = tok(), s = await abStats();
  const sig = r => r.pval < 0.05;
  const shadeWin = sig(s.shade) && s.shade.lift > 0, otherFlat = !sig(s.other);
  const vd = document.getElementById('ab-verdict');
  vd.style.borderLeftColor = shadeWin ? t.opp : t.watch;
  vd.innerHTML = `<div style="font-size:26px;line-height:1">${shadeWin ? '✓' : '…'}</div><div>
    <div class="flabel" style="margin-bottom:4px">Recommendation</div>
    <h3>${shadeWin && otherFlat ? 'Roll out variant B to categories with shades (1–3) only' : shadeWin ? 'Roll out variant B — it wins in shade categories' : 'No clear winner in this selection'}</h3>
    <p>${shadeWin ? `In shade categories, B lifts add-to-cart by <b>${fmt.chg(s.shade.lift)}</b> (95% CI ${fmt.chg(s.shade.lo)} to ${fmt.chg(s.shade.hi)}). ` : `Shade categories: ${fmt.chg(s.shade.lift)} (p = ${s.shade.pval.toFixed(2)}). `}
    ${otherFlat ? `In other categories there is no measurable effect (${fmt.chg(s.other.lift)}, p = ${s.other.pval.toFixed(2)}), so extra UI there adds no value.` : `Other categories: ${fmt.chg(s.other.lift)} (p = ${s.other.pval.toFixed(3)}).`}</p></div>`;

  const n = s.users.A + s.users.B;
  $c('ab-setup', '.tview').innerHTML = `
    <div class="variants" style="margin-bottom:12px">
      <div class="mock"><b>A · current</b><div class="img"></div>Product 104<br><b>€12.49</b><div class="btn">Add to cart</div></div>
      <div class="mock"><b>B · new</b><div class="img"></div>Product 104 · ★ 4.6 (128)<div class="sw"><i style="background:#c98e7b"></i><i style="background:#a5654f"></i><i style="background:#7b4535"></i><i style="background:#e4b8a3"></i></div><b>€12.49</b> <span class="badge new">Bestseller</span><div class="btn">Add to cart</div></div>
    </div>` + table([{ h: 'Setting', k: 'k', cls: 'l' }, { h: 'Value', f: r => r.v }], [
      { k: 'Dates', v: `${fmt.dayY(AB.start)} – ${fmt.dayY(AB.end)}` },
      { k: 'Split', v: '50 / 50 by user' },
      { k: 'Users A / B', v: `${fmt.int(s.users.A)} / ${fmt.int(s.users.B)}` },
      { k: 'Sample ratio check', v: s.srm.p > 0.01 ? `<span class="badge sig">OK</span> p = ${s.srm.p.toFixed(2)}` : `<span class="badge neg">Mismatch</span> p = ${s.srm.p.toFixed(3)}` },
    ]);
  setNote('ab-setup', `Uses the test window only — the period filter does not apply here. Country, platform and channel filters do.${n < 2000 ? ' <b>Small sample in this selection: results are less reliable.</b>' : ''}`);

  const rows = [
    { m: 'Add-to-cart · shade cat. 1–3', r: s.shade, f: v => fmt.pct(v, 2), primary: true },
    { m: 'Add-to-cart · other cat.', r: s.other, f: v => fmt.pct(v, 2) },
    { m: 'Session conversion', r: s.conv, f: v => fmt.pct(v, 2) },
    { m: 'Average order value', r: s.aov, f: v => fmt.eur(v) },
    { m: 'Return rate', r: s.ret, f: v => fmt.pct(v, 2), invert: true },
  ];
  $c('ab-results', '.tview').innerHTML = table([
    { h: 'Metric', cls: 'l', f: r => r.primary ? `<b>${esc(r.m)}</b>` : esc(r.m) },
    { h: 'A', f: r => r.f(r.r.p1) }, { h: 'B', f: r => r.f(r.r.p2) },
    { h: 'Lift', f: r => deltaHtml(r.r.lift, { invert: r.invert }) },
    { h: '95% CI', f: r => `<span style="color:var(--ink-2)">${fmt.chg(r.r.lo, 0)} to ${fmt.chg(r.r.hi, 0)}</span>` },
    { h: 'p', title: 'p-value', f: r => r.r.pval < 0.001 ? '<0.001' : r.r.pval.toFixed(3) },
    { h: 'Result', f: r => sig(r.r) ? ((r.r.lift > 0) !== !!r.invert ? '<span class="badge sig">B better</span>' : '<span class="badge neg">B worse</span>') : '<span class="badge ns">No difference</span>' },
  ], rows);
  setNote('ab-results', 'Primary metric in bold. Add-to-cart rate = add-to-cart events / product views. The test is run on views; repeat views by one user are not independent, so treat p-values near 0.05 with care.');

  // lift by category
  const cats = [1, 2, 3, 4, 5, 6, 7, 8].map(c => {
    const a = s.atcCat.find(r => r.v === 'A' && r.c === c) || {}, b = s.atcCat.find(r => r.v === 'B' && r.c === c) || {};
    return { c, ...(a.views && b.views ? propTest(a.atc, a.views, b.atc, b.views) : { lift: null }) };
  });
  setLegend('ab-cat', [{ name: 'Categories with shades', color: t.primary }, { name: 'Other categories', color: t.compare }]);
  ec($c('ab-cat', '.chart'), base(t, {
    grid: { left: 8, right: 16, top: 16, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: t.band } }, formatter: ps => { const r = cats[ps[0].dataIndex]; return tipBox(`Category ${r.c}`, [{ color: ps[0].color, box: true, name: 'lift', value: fmt.chg(r.lift) }, { color: 'transparent', name: '95% CI', value: `${fmt.chg(r.lo)} … ${fmt.chg(r.hi)}` }, { color: 'transparent', name: 'p-value', value: r.pval?.toFixed(3) }]); } },
    xAxis: axisCat(t, cats.map(r => `Cat ${r.c}`)), yAxis: axisVal(t, { axisLabel: { color: t['ink-2'], formatter: v => (v > 0 ? '+' : '') + Math.round(v * 100) + '%' } }),
    series: [
      { type: 'bar', barMaxWidth: 30, data: cats.map(r => ({ value: r.lift, itemStyle: { color: r.c <= 3 ? t.primary : t.compare, borderRadius: r.lift >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4] } })),
        markLine: { silent: true, symbol: 'none', lineStyle: { color: t.axis, type: 'solid' }, label: { show: false }, data: [{ yAxis: 0 }] } },
      { type: 'custom', renderItem: (params, api) => {
          const r = cats[params.dataIndex]; if (r.lo == null) return null;
          const x = api.coord([params.dataIndex, 0])[0], y1 = api.coord([params.dataIndex, r.lo])[1], y2 = api.coord([params.dataIndex, r.hi])[1];
          const st = { stroke: t.ink, lineWidth: 1.5 };
          return { type: 'group', children: [{ type: 'line', shape: { x1: x, y1, x2: x, y2 }, style: st }, { type: 'line', shape: { x1: x - 5, y1, x2: x + 5, y2: y1 }, style: st }, { type: 'line', shape: { x1: x - 5, y1: y2, x2: x + 5, y2 }, style: st }] };
        }, data: cats.map((r, i) => [i, r.hi]), z: 5, tooltip: { show: false } },
    ],
  }));
  setNote('ab-cat', 'Whiskers show the 95% confidence interval. If a whisker crosses 0, the difference is not significant.');
  setTable('ab-cat', [{ h: 'Category', f: r => 'Category ' + r.c }, { h: 'A', f: r => fmt.pct(r.p1, 2) }, { h: 'B', f: r => fmt.pct(r.p2, 2) }, { h: 'Lift', f: r => fmt.chg(r.lift) }, { h: 'p-value', f: r => r.pval?.toFixed(3) }], cats);

  // cumulative daily
  const days = [...new Set(s.daily.map(r => r.d))];
  const cum = v => { let a = 0, w = 0; return days.map(d => { const r = s.daily.find(x => x.d === d && x.v === v); if (r) { a += r.atc; w += r.views; } return w ? a / w : null; }); };
  setLegend('ab-daily', [{ name: 'A · current card', color: t.compare, line: true }, { name: 'B · new card', color: t.primary, line: true }]);
  ec($c('ab-daily', '.chart'), base(t, {
    grid: { left: 8, right: 52, top: 16, bottom: 6, containLabel: true },
    tooltip: { ...base(t).tooltip, formatter: ps => tipBox(fmt.dayY(days[ps[0].dataIndex]), ps.map(p => ({ color: p.color, name: p.seriesName, value: fmt.pct(p.value, 2) }))) },
    xAxis: axisCat(t, days.map(fmt.day), { boundaryGap: false }), yAxis: axisVal(t, { scale: true, axisLabel: { color: t['ink-2'], formatter: v => (v * 100).toFixed(1) + '%' } }),
    series: [
      { name: 'A · current', type: 'line', data: cum('A'), symbol: 'none', lineStyle: { width: 2, color: t.compare }, itemStyle: { color: t.compare }, endLabel: { show: true, formatter: p => 'A ' + fmt.pct(p.value, 1), color: t['ink-2'], fontSize: 11 } },
      { name: 'B · new', type: 'line', data: cum('B'), symbol: 'none', lineStyle: { width: 2.5, color: t.primary }, itemStyle: { color: t.primary }, endLabel: { show: true, formatter: p => 'B ' + fmt.pct(p.value, 1), color: t.ink, fontSize: 11, fontWeight: 700 } },
    ],
  }));
  setNote('ab-daily', 'Early days are noisy; the lines settle after about two weeks — a reason not to stop tests early.');
  setTable('ab-daily', [{ h: 'Day', k: 'd' }, { h: 'A', f: r => fmt.pct(r.a, 2) }, { h: 'B', f: r => fmt.pct(r.b, 2) }], days.map((d, i) => ({ d, a: cum('A')[i], b: cum('B')[i] })));
};
