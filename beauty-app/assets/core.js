// Beauty App · Purchase Behaviour — core: database, filters, formatting, chart helpers
// All queries run in the browser with DuckDB-WASM over the Parquet files in /data.
import * as duckdb from 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.33.1-dev57.0/+esm';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
export const DATA_START = '2025-01-01';
export const DATA_END = '2026-11-30';
export const AB = { start: '2026-09-01', end: '2026-10-15', name: 'Product card v2' };
export const COUNTRIES = { DE: 'Germany', FR: 'France', IT: 'Italy', ES: 'Spain', PL: 'Poland', NL: 'Netherlands', HU: 'Hungary', SE: 'Sweden' };
export const CHANNELS = ['Organic', 'Google Ads', 'Meta', 'TikTok', 'Influencers', 'Referral', 'Email', 'Unattributed'];
export const PAID = ['Google Ads', 'Meta', 'TikTok', 'Influencers', 'Referral', 'Email'];
export const CH_COLOR = { 'Organic': 'c1', 'Google Ads': 'c2', 'Meta': 'c3', 'TikTok': 'c4', 'Influencers': 'c5', 'Referral': 'c6', 'Email': 'c7', 'Unattributed': 'c-other' };
export const PAY_ORDER = ['Card', 'PayPal', 'Wallet', 'Klarna', 'iDEAL', 'BLIK'];
export const PAY_COLOR = { Card: 'c2', PayPal: 'c3', Wallet: 'c1', Klarna: 'c4', iDEAL: 'c6', BLIK: 'c5' };
export const PERIODS = [
  { k: 'ytd26', label: '2026 YTD (Jan–Nov)', from: '2026-01-01', to: DATA_END },
  { k: 'l12m', label: 'Last 12 months', from: '2025-12-01', to: DATA_END },
  { k: 'l3m', label: 'Last 3 months', from: '2026-09-01', to: DATA_END },
  { k: 'l1m', label: 'November 2026', from: '2026-11-01', to: DATA_END },
  { k: 'y25', label: 'Full year 2025', from: '2025-01-01', to: '2025-12-31' },
  { k: 'all', label: 'All data (2025–2026)', from: DATA_START, to: DATA_END },
];
export const PAGES = [
  { id: 'overview', label: 'Overview', title: 'Overview', sub: 'Revenue, orders and conversion at a glance' },
  { id: 'funnel', label: 'Funnel', title: 'Purchase funnel', sub: 'Where sessions drop off between product view and payment' },
  { id: 'cohorts', label: 'Cohorts', title: 'Cohorts & retention', sub: 'How long users stay active after installing the app' },
  { id: 'marketing', label: 'Marketing', title: 'Marketing efficiency', sub: 'Cost, quality and payback of each acquisition channel' },
  { id: 'products', label: 'Products', title: 'Products & categories', sub: 'What sells, what grows and when gift sets peak' },
  { id: 'customers', label: 'Customers', title: 'Customers & repeat purchase', sub: 'New vs returning buyers, segments and replenishment' },
  { id: 'geo', label: 'Geo & Payments', title: 'Markets & payments', sub: 'Country performance and how people pay' },
  { id: 'ab', label: 'Product Card Test', title: 'Product card test · shade swatches & ratings', sub: 'Does showing shade swatches and ratings on the product card make people add more to cart?' },
];

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = {
  eur(v, d) {
    if (v == null || isNaN(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e6) return '€' + (v / 1e6).toFixed(d ?? 2) + 'M';
    if (a >= 1e4) return '€' + (v / 1e3).toFixed(d ?? 1) + 'k';
    if (a >= 100) return '€' + Math.round(v).toLocaleString('en-US');
    return '€' + v.toFixed(d ?? 2);
  },
  num(v, d) {
    if (v == null || isNaN(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e6) return (v / 1e6).toFixed(d ?? 2) + 'M';
    if (a >= 1e4) return (v / 1e3).toFixed(d ?? 1) + 'k';
    return Math.round(v).toLocaleString('en-US');
  },
  int: v => v == null ? '—' : Math.round(v).toLocaleString('en-US'),
  pct(v, d = 1) { return v == null || isNaN(v) ? '—' : (v * 100).toFixed(d) + '%'; },
  pp(v, d = 1) { return v == null || isNaN(v) ? '—' : (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(d) + ' pp'; },
  chg(v, d = 1) { return v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(d) + '%'; },
  month(s) { const [y, m] = s.split('-'); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1] + ' ' + y.slice(2); },
  day(s) { const d = new Date(s + 'T00:00:00Z'); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); },
  dayY(s) { const d = new Date(s + 'T00:00:00Z'); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); },
};
export const ratio = (a, b) => (b ? a / b : null);
export const chg = (a, b) => (b ? a / b - 1 : null);

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------
let conn;
let queue = Promise.resolve();
export function q(sql) {
  const run = queue.then(async () => {
    const res = await conn.query(sql);
    return res.toArray().map(r => {
      const o = r.toJSON();
      for (const k in o) if (typeof o[k] === 'bigint') o[k] = Number(o[k]);
      return o;
    });
  });
  queue = run.catch(() => {});
  return run;
}

function progress(p, msg) {
  document.getElementById('ld-bar').style.width = Math.round(p * 100) + '%';
  if (msg) document.getElementById('ld-msg').textContent = msg;
}

async function fetchWithProgress(url, onBytes) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const reader = r.body.getReader();
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); n += value.length; onBytes(value.length);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

async function decodeEmbedded(b64) {
  const bin = atob(b64.trim());
  const gz = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function initDb() {
  progress(0.02, 'Starting DuckDB-WASM');
  const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
  const workerUrl = URL.createObjectURL(new Blob([`importScripts("${bundle.mainWorker}");`], { type: 'text/javascript' }));
  const db = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING), new Worker(workerUrl));
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  URL.revokeObjectURL(workerUrl);
  await db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true, castTimestampToDate: true } });
  conn = await db.connect();
  progress(0.12, 'Downloading the dashboard database (≈12 MB, cached after the first visit)');
  const EXPECTED = 11.8e6;
  let got = 0;
  const emb = document.getElementById('db-embedded');
  const buf = emb ? await decodeEmbedded(emb.textContent) // single-file build: database is embedded in the page
    : await fetchWithProgress('data/dashboard.duckdb', b => { got += b; progress(0.12 + 0.8 * Math.min(got / EXPECTED, 1)); });
  progress(0.95, 'Opening database');
  await db.registerFileBuffer('dashboard.duckdb', buf);
  await conn.query("ATTACH 'dashboard.duckdb' AS dash (READ_ONLY); USE dash;");
  progress(1, 'Ready');
}

// ---------------------------------------------------------------------------
// Filter state
// ---------------------------------------------------------------------------
export const DEFAULT = { period: 'ytd26', from: '2026-01-01', to: DATA_END, countries: [], platforms: [], channels: [] };
export const state = { ...structuredClone(DEFAULT), page: 'overview' };

export function shiftYear(s, n = -1) { const [y, m, d] = s.split('-'); let dd = d; if (m === '02' && d === '29') dd = '28'; return `${+y + n}-${m}-${dd}`; }
export function ranges(f = state) {
  const cur = { from: f.from, to: f.to };
  const pf = shiftYear(f.from), pt = shiftYear(f.to);
  const prev = pf >= DATA_START ? { from: pf, to: pt } : null;
  const days = (Date.parse(f.to) - Date.parse(f.from)) / 864e5 + 1;
  return { cur, prev, days, grain: days <= 120 ? 'week' : 'month' };
}
export const list = a => a.map(x => `'${String(x).replace(/'/g, "''")}'`).join(',');
/** WHERE clause for the current filters. opts: d (date column), range, skip: ['platform'|'channel'|'country'|'date'] */
export function W(opts = {}) {
  const { d = 'd', range = ranges().cur, skip = [], extra = [], f = state } = opts;
  const c = [...extra];
  if (!skip.includes('date') && range) c.push(`${d} BETWEEN DATE '${range.from}' AND DATE '${range.to}'`);
  if (!skip.includes('country') && f.countries.length) c.push(`country_code IN (${list(f.countries)})`);
  if (!skip.includes('platform') && f.platforms.length) c.push(`platform IN (${list(f.platforms)})`);
  if (!skip.includes('channel') && f.channels.length) c.push(`channel IN (${list(f.channels)})`);
  return c.length ? 'WHERE ' + c.join(' AND ') : '';
}

// ---------------------------------------------------------------------------
// Theme tokens & ECharts helpers
// ---------------------------------------------------------------------------
export function tok() {
  const cs = getComputedStyle(document.documentElement);
  const g = n => cs.getPropertyValue('--' + n).trim();
  const names = ['surface', 'ink', 'ink-2', 'ink-3', 'rule', 'grid', 'axis', 'band', 'primary', 'primary-soft', 'compare', 'compare-line', 'highlight', 'pos', 'neg',
    'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c-other', 'seq-0', 'seq-1', 'seq-2', 'seq-3', 'seq-4', 'seq-5', 'div-neg', 'div-mid', 'div-pos', 'risk', 'opp', 'watch'];
  const t = {};
  for (const n of names) t[n] = g(n);
  return t;
}
export const charts = new Map();
export function ec(el, option) {
  let c = charts.get(el);
  if (!c) { c = echarts.init(el, null, { renderer: 'svg' }); charts.set(el, c); }
  c.setOption(option, true);
  return c;
}
window.addEventListener('resize', () => charts.forEach(c => c.resize()));

export function tipBox(title, rows) {
  // rows: [{color, name, value, line}]
  const r = rows.map(x => `<div style="display:flex;align-items:center;gap:8px;margin-top:3px">
      <i style="width:12px;height:${x.box ? 10 : 2}px;border-radius:1px;background:${x.color};display:inline-block"></i>
      <b style="font-size:13px">${esc(x.value)}</b><span style="opacity:.75">${esc(x.name)}</span></div>`).join('');
  return `<div style="font-size:11px;opacity:.8;margin-bottom:2px">${esc(title)}</div>${r}`;
}
export function base(t, extra = {}) {
  return Object.assign({
    animationDuration: 350,
    textStyle: { fontFamily: 'Lato, Segoe UI, Arial, sans-serif', color: t['ink-2'] },
    grid: { left: 8, right: 18, top: 18, bottom: 6, containLabel: true },
    tooltip: {
      trigger: 'axis', confine: true, backgroundColor: t.surface, borderColor: t.rule, borderWidth: 1,
      textStyle: { color: t.ink, fontSize: 12 }, extraCssText: 'box-shadow:0 6px 18px rgba(0,0,0,.14);border-radius:6px;',
      axisPointer: { type: 'line', lineStyle: { color: t.axis, width: 1 }, shadowStyle: { color: t.band } },
    },
  }, extra);
}
export const axisCat = (t, data, o = {}) => Object.assign({
  type: 'category', data, axisLine: { lineStyle: { color: t.axis } }, axisTick: { show: false },
  axisLabel: { color: t['ink-2'], fontSize: 11 },
}, o);
export const axisVal = (t, o = {}) => Object.assign({
  type: 'value', splitLine: { lineStyle: { color: t.grid } }, axisLine: { show: false }, axisTick: { show: false },
  axisLabel: { color: t['ink-2'], fontSize: 11 },
}, o);
export const eurAxis = v => fmt.eur(v, 0);
export const pctAxis = v => Math.round(v * 100) + '%';

// ---------------------------------------------------------------------------
// Card / KPI builders
// ---------------------------------------------------------------------------
export function card(parent, { id, title, sub = '', cls = '', h = '' }) {
  const el = document.createElement('div');
  el.className = 'card ' + cls;
  el.id = id;
  el.innerHTML = `<div class="card-h"><div><h3>${esc(title)}</h3><div class="s">${sub}</div></div>
    <div class="card-tools"><button type="button" class="tbl-btn" aria-pressed="false" title="Show the data as a table">Table</button></div></div>
    <div class="legend"></div><div class="chart ${h}"></div><div class="tview"></div><div class="note"></div>`;
  el.querySelector('.tbl-btn').addEventListener('click', e => {
    const on = el.classList.toggle('show-table');
    e.currentTarget.setAttribute('aria-pressed', on);
    if (!on) charts.get(el.querySelector('.chart'))?.resize();
  });
  parent.appendChild(el);
  return el;
}
export const $c = (id, sel) => document.querySelector(`#${id} ${sel}`);
export function setHead(id, title, sub) {
  if (title != null) $c(id, '.card-h h3').textContent = title;
  if (sub != null) $c(id, '.card-h .s').innerHTML = sub;
}
export function setLegend(id, items) {
  $c(id, '.legend').innerHTML = items.map(i => `<span><i class="${i.line ? 'line' : ''}" style="background:${i.color}"></i>${esc(i.name)}</span>`).join('');
}
export function setNote(id, html) { $c(id, '.note').innerHTML = html || ''; }
export function table(cols, rows, { sortable = false, onSort } = {}) {
  const th = cols.map((c, i) => `<th class="${sortable && c.sort !== false ? 'sortable' : ''}" data-i="${i}" ${c.title ? `title="${esc(c.title)}"` : ''}>${esc(c.h)}</th>`).join('');
  const tr = rows.map(r => '<tr>' + cols.map(c => {
    const v = c.f ? c.f(r) : esc(r[c.k]);
    return `<td class="${c.cls || ''}">${v}</td>`;
  }).join('') + '</tr>').join('');
  return `<table class="t"><thead><tr>${th}</tr></thead><tbody>${tr || `<tr><td colspan="${cols.length}" class="l">No data for this selection</td></tr>`}</tbody></table>`;
}
export function setTable(id, cols, rows) { $c(id, '.tview').innerHTML = table(cols, rows); }
export function deltaHtml(v, { pp = false, invert = false, none = 'no prior-year data' } = {}) {
  if (v == null || !isFinite(v)) return `<span class="delta flat" title="${none}">—</span>`;
  const good = invert ? v < 0 : v > 0;
  const cls = Math.abs(v) < (pp ? 0.0005 : 0.005) ? 'flat' : good ? 'up' : 'down';
  const arrow = v > 0 ? '▲' : v < 0 ? '▼' : '';
  return `<span class="delta ${cls}">${arrow} ${pp ? fmt.pp(v) : fmt.chg(v)}</span>`;
}
export function kpiTile(parent, { key, label, tip }) {
  const el = document.createElement('div');
  el.className = 'kpi';
  el.dataset.k = key;
  el.innerHTML = `<div class="l"><span>${esc(label)}</span>${tip ? `<span class="tip" title="${esc(tip)}">ⓘ</span>` : ''}</div>
    <div class="v">—</div><div class="d"></div><div class="spark"></div>`;
  parent.appendChild(el);
  return el;
}
export function setKpi(el, { value, delta, pp, invert, spark, color }) {
  el.querySelector('.v').textContent = value;
  const R = ranges();
  el.querySelector('.d').innerHTML = deltaHtml(delta, { pp, invert }) + `<span>${R.prev ? 'vs last year' : 'no LY data'}</span>`;
  const sp = el.querySelector('.spark');
  if (spark && spark.length > 1) {
    const t = tok();
    ec(sp, {
      animation: false, grid: { left: 0, right: 0, top: 3, bottom: 1 },
      xAxis: { type: 'category', show: false, data: spark.map((_, i) => i) }, yAxis: { type: 'value', show: false, scale: true },
      series: [{ type: 'line', data: spark, symbol: 'none', smooth: 0.3, lineStyle: { width: 1.6, color: color || t.primary },
        areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: (color || t.primary) + '33' }, { offset: 1, color: (color || t.primary) + '00' }] } } }],
    });
  }
}

// ---------------------------------------------------------------------------
// Shared query helpers
// ---------------------------------------------------------------------------
export function bucketSql(grain, col = 'd') { return `strftime(date_trunc('${grain}', ${col}), '%Y-%m-%d')`; }
export function buckets(range, grain) {
  const out = [];
  let d = new Date(range.from + 'T00:00:00Z');
  if (grain === 'month') d.setUTCDate(1);
  else { const wd = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - wd); }
  const end = new Date(range.to + 'T00:00:00Z');
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    if (grain === 'month') d.setUTCMonth(d.getUTCMonth() + 1); else d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}
export const bucketLabel = (b, grain) => grain === 'month' ? fmt.month(b) : fmt.day(b);

export async function orderKpis(range) {
  const [r] = await q(`SELECT
      sum(net_revenue_eur) FILTER (WHERE status='completed') AS rev,
      count(*) FILTER (WHERE status<>'cancelled') AS orders,
      count(*) FILTER (WHERE status='completed') AS completed,
      count(DISTINCT user_id) FILTER (WHERE status<>'cancelled') AS buyers,
      count(DISTINCT user_id) FILTER (WHERE status<>'cancelled' AND is_first_order) AS new_buyers,
      count(*) FILTER (WHERE status='returned') AS returned
    FROM o ${W({ range })}`);
  const [s] = await q(`SELECT count(*) AS sessions, sum(b::INT) AS conv, count(DISTINCT user_id) AS active FROM sess ${W({ range })}`);
  return { ...r, ...s, aov: ratio(r.rev, r.completed), cr: ratio(s.conv, s.sessions) };
}

