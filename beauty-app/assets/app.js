// Beauty App · Purchase Behaviour — app shell: tabs, filters, rendering, insights panel
import { initDb, state, PAGES, PERIODS, COUNTRIES, CHANNELS, DATA_START, DATA_END, DEFAULT, ranges, fmt, esc } from './core.js';
import { BUILD, RENDER } from './pages.js';
import { runInsights } from './insights.js';

const SEV_LABEL = { risk: '⚠ Risk', opportunity: '↗ Opportunity', watch: 'Good to know' };
let version = 0;
const rendered = {};

// ---------------------------------------------------------------------------
// URL state (shareable links)
// ---------------------------------------------------------------------------
function toHash() {
  const p = new URLSearchParams();
  if (state.period !== DEFAULT.period) p.set('period', state.period);
  if (state.period === 'custom') { p.set('from', state.from); p.set('to', state.to); }
  if (state.countries.length) p.set('country', state.countries.join(','));
  if (state.platforms.length) p.set('platform', state.platforms.join(','));
  if (state.channels.length) p.set('channel', state.channels.join(','));
  const s = p.toString();
  history.replaceState(null, '', '#' + state.page + (s ? '?' + s : ''));
}
function fromHash() {
  const [page, qs] = location.hash.slice(1).split('?');
  if (PAGES.some(p => p.id === page)) state.page = page;
  const p = new URLSearchParams(qs || '');
  const per = p.get('period');
  if (per === 'custom' && p.get('from') && p.get('to')) Object.assign(state, { period: 'custom', from: p.get('from'), to: p.get('to') });
  else if (per && PERIODS.find(x => x.k === per)) { const x = PERIODS.find(y => y.k === per); Object.assign(state, { period: x.k, from: x.from, to: x.to }); }
  state.countries = (p.get('country') || '').split(',').filter(c => COUNTRIES[c]);
  state.platforms = (p.get('platform') || '').split(',').filter(c => ['iOS', 'Android'].includes(c));
  state.channels = (p.get('channel') || '').split(',').filter(c => CHANNELS.includes(c));
}

// ---------------------------------------------------------------------------
// Tabs & pages
// ---------------------------------------------------------------------------
function buildShell() {
  const tabs = document.getElementById('tabs');
  tabs.innerHTML = PAGES.map(p => `<button class="tab" role="tab" id="tab-${p.id}" data-p="${p.id}" aria-controls="page-${p.id}">${esc(p.label)}</button>`).join('');
  tabs.addEventListener('click', e => { const b = e.target.closest('.tab'); if (b) go(b.dataset.p); });
  const root = document.getElementById('pages');
  for (const p of PAGES) {
    const sec = document.createElement('section');
    sec.className = 'page'; sec.id = 'page-' + p.id; sec.setAttribute('role', 'tabpanel');
    sec.innerHTML = `<div class="page-head"><h2>${esc(p.title)}</h2><p>${esc(p.sub)}</p></div>`;
    root.appendChild(sec);
    BUILD[p.id](sec);
    const g = document.createElement('div'); g.className = 'gtk'; g.id = 'gtk-' + p.id; sec.appendChild(g);
  }
}
function go(page) {
  state.page = page;
  document.querySelectorAll('.tab').forEach(t => t.setAttribute('aria-selected', t.dataset.p === page));
  document.querySelectorAll('.page').forEach(s => s.classList.toggle('active', s.id === 'page-' + page));
  toHash();
  renderPage();
  paintInsights();
}
async function renderPage(force) {
  const page = state.page, v = version;
  if (!force && rendered[page] === v) return;
  const sec = document.getElementById('page-' + page);
  sec.querySelectorAll('.card').forEach(c => c.classList.add('loading'));
  try { await RENDER[page](); rendered[page] = v; }
  catch (e) { console.error(e); }
  finally { sec.querySelectorAll('.card').forEach(c => c.classList.remove('loading')); }
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------
const months = (() => { const out = []; for (let y = 2025; y <= 2026; y++) for (let m = 1; m <= 12; m++) out.push(`${y}-${String(m).padStart(2, '0')}`); return out; })();
const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); return d > DATA_END ? DATA_END : d; };

function dropdown(el, { label, render }) {
  el.innerHTML = `<button type="button" aria-haspopup="true" aria-expanded="false"></button><div class="menu" role="menu"></div>`;
  const btn = el.querySelector('button'), menu = el.querySelector('.menu');
  btn.addEventListener('click', e => { e.stopPropagation(); const open = !el.classList.contains('open'); closeAll(); if (open) { render(menu); el.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); } });
  menu.addEventListener('click', e => e.stopPropagation());
  return { setLabel: (t, active) => { btn.textContent = t; btn.classList.toggle('active', !!active); } };
}
function closeAll() { document.querySelectorAll('.dd.open').forEach(d => { d.classList.remove('open'); d.querySelector('button').setAttribute('aria-expanded', 'false'); }); }
document.addEventListener('click', closeAll);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); });

let ddPeriod, ddCountry, ddChannel;
function buildFilters() {
  ddPeriod = dropdown(document.getElementById('dd-period'), {
    render(menu) {
      menu.innerHTML = PERIODS.map(p => `<div class="opt" role="menuitemradio" tabindex="0" data-k="${p.k}"><span class="chk">${state.period === p.k ? '✓' : ''}</span>${esc(p.label)}</div>`).join('') +
        `<hr><div class="custom">Custom <select id="cm-from">${months.map(m => `<option value="${m}" ${state.from.slice(0, 7) === m ? 'selected' : ''}>${fmt.month(m)}</option>`).join('')}</select>–
         <select id="cm-to">${months.map(m => `<option value="${m}" ${state.to.slice(0, 7) === m ? 'selected' : ''}>${fmt.month(m)}</option>`).join('')}</select></div>
         <div class="mfoot"><span></span><button type="button" id="cm-apply">Apply custom range</button></div>`;
      menu.querySelectorAll('.opt').forEach(o => {
        const pick = () => { const p = PERIODS.find(x => x.k === o.dataset.k); Object.assign(state, { period: p.k, from: p.from, to: p.to }); closeAll(); changed(); };
        o.addEventListener('click', pick); o.addEventListener('keydown', e => { if (e.key === 'Enter') pick(); });
      });
      menu.querySelector('#cm-apply').addEventListener('click', () => {
        let a = menu.querySelector('#cm-from').value, b = menu.querySelector('#cm-to').value;
        if (a > b) [a, b] = [b, a];
        Object.assign(state, { period: 'custom', from: a + '-01', to: monthEnd(b) }); closeAll(); changed();
      });
    },
  });
  const multi = (el, items, key, labelAll, labelOf) => dropdown(el, {
    render(menu) {
      menu.innerHTML = items.map(([v, l]) => `<label><input type="checkbox" value="${esc(v)}" ${state[key].includes(v) ? 'checked' : ''}> ${esc(l)}</label>`).join('') +
        `<hr><div class="mfoot"><button type="button" data-a="all">All</button><button type="button" data-a="apply">Apply</button></div>`;
      menu.querySelector('[data-a=all]').addEventListener('click', () => { state[key] = []; closeAll(); changed(); });
      menu.querySelector('[data-a=apply]').addEventListener('click', () => {
        const sel = [...menu.querySelectorAll('input:checked')].map(i => i.value);
        state[key] = sel.length === items.length ? [] : sel; closeAll(); changed();
      });
    },
  });
  ddCountry = multi(document.getElementById('dd-country'), Object.entries(COUNTRIES).sort((a, b) => a[1].localeCompare(b[1])), 'countries');
  ddChannel = multi(document.getElementById('dd-channel'), CHANNELS.map(c => [c, c]), 'channels');
  const seg = document.getElementById('seg-platform');
  seg.innerHTML = ['All', 'iOS', 'Android'].map(p => `<button type="button" data-p="${p}">${p}</button>`).join('');
  seg.addEventListener('click', e => { const p = e.target.dataset.p; if (!p) return; state.platforms = p === 'All' ? [] : [p]; changed(); });
  document.getElementById('reset-btn').addEventListener('click', () => { Object.assign(state, structuredClone(DEFAULT)); changed(); });
}
function syncFilterUi() {
  const per = PERIODS.find(p => p.k === state.period);
  ddPeriod.setLabel(per ? per.label : `${fmt.month(state.from.slice(0, 7))} – ${fmt.month(state.to.slice(0, 7))}`, state.period !== DEFAULT.period);
  ddCountry.setLabel(!state.countries.length ? 'All markets' : state.countries.length <= 2 ? state.countries.map(c => COUNTRIES[c]).join(', ') : `${state.countries.length} markets`, state.countries.length);
  ddChannel.setLabel(!state.channels.length ? 'All channels' : state.channels.length <= 2 ? state.channels.join(', ') : `${state.channels.length} channels`, state.channels.length);
  document.querySelectorAll('#seg-platform button').forEach(b => b.setAttribute('aria-pressed', (b.dataset.p === 'All' && !state.platforms.length) || state.platforms[0] === b.dataset.p));
  const R = ranges();
  document.getElementById('compare-note').textContent = `${fmt.dayY(R.cur.from)} – ${fmt.dayY(R.cur.to)}` + (R.prev ? ` · compared with ${fmt.dayY(R.prev.from)} – ${fmt.dayY(R.prev.to)}` : ' · no earlier data to compare');
  const dirty = JSON.stringify([state.period, state.countries, state.platforms, state.channels]) !== JSON.stringify([DEFAULT.period, [], [], []]);
  document.getElementById('reset-btn').style.visibility = dirty ? 'visible' : 'hidden';
}
let insightsTimer;
function changed() {
  version++;
  syncFilterUi();
  toHash();
  renderPage();
  clearTimeout(insightsTimer);
  insightsTimer = setTimeout(refreshInsights, 50);
}

// ---------------------------------------------------------------------------
// Insights panel
// ---------------------------------------------------------------------------
let insights = [], prevKeys = new Set(), insightsVersion = -1;
async function refreshInsights() {
  const v = version;
  document.getElementById('ins-list').style.opacity = 0.5;
  const res = await runInsights();
  if (v !== version) return;
  const keys = new Set(res.map(r => r.id + '|' + r.text));
  res.forEach(r => { r.fresh = insightsVersion >= 0 && !prevKeys.has(r.id + '|' + r.text); });
  prevKeys = keys; insights = res; insightsVersion = v;
  document.getElementById('ins-list').style.opacity = 1;
  paintInsights();
}
function paintInsights() {
  const list = document.getElementById('ins-list');
  const page = state.page;
  // panel: only this page's opportunities and risks (opportunities first); overview shows the top 2 + 2
  let here = insights.filter(i => i.pages.includes(page) && i.sev !== 'watch');
  if (page === 'overview') {
    const opp = here.filter(i => i.sev === 'opportunity').slice(0, 2), risk = here.filter(i => i.sev === 'risk').slice(0, 2);
    here = [...opp, ...risk];
    const rest = insights.filter(i => i.pages.includes(page) && i.sev !== 'watch' && !here.includes(i));
    while (here.length < 4 && rest.length) here.push(rest.shift());
    here.sort((x, y) => (x.sev === y.sev ? 0 : x.sev === 'opportunity' ? -1 : 1));
  }
  const cardHtml = (i, idx) => `<article class="ins ${i.sev} ${i.fresh ? 'fresh' : ''}">
      <div class="k">${SEV_LABEL[i.sev]}</div>
      <h4>${esc(i.title)}</h4><p>${i.text}</p>
      <div class="act"><b>What to do</b>${i.action}</div>
      ${i.go && i.go.page !== page ? `<button class="go" data-i="${idx}">${esc(i.go.label)} →</button>` : ''}</article>`;
  list.innerHTML = here.length ? here.map((i, k) => cardHtml(i, k)).join('')
    : '<div class="ins-empty">No notable opportunities or risks on this page for the current filters. Try a wider period or fewer filters.</div>';
  list.querySelectorAll('.go').forEach(b => b.addEventListener('click', () => {
    const i = here[+b.dataset.i];
    Object.assign(state, i.go.set || {});
    if (i.go.set?.period && i.go.set.period !== 'custom') { const p = PERIODS.find(x => x.k === i.go.set.period); Object.assign(state, { from: p.from, to: p.to }); }
    version++; syncFilterUi(); go(i.go.page);
    clearTimeout(insightsTimer); insightsTimer = setTimeout(refreshInsights, 50);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  document.getElementById('ins-count').textContent = here.length ? `${here.length} for this page` : '';
  // good to know: descriptive notes at the bottom of each page, low emphasis
  for (const p of PAGES) {
    const box = document.getElementById('gtk-' + p.id);
    const notes = insights.filter(i => i.sev === 'watch' && i.pages.includes(p.id));
    box.classList.toggle('on', notes.length > 0);
    box.innerHTML = notes.length ? `<h3>Good to know</h3><div class="gtk-grid">${notes.map(n => `<div class="gtk-item"><b class="t">${esc(n.title)}</b>${n.text}<div class="a">${n.action}</div></div>`).join('')}</div>` : '';
  }
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------
function isDark() { const th = document.documentElement.dataset.theme; return th ? th === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; }
function paintThemeBtn() {
  const d = isDark();
  document.getElementById('theme-btn').innerHTML = d
    ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>Light mode'
    : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>Dark mode';
}
function initTheme() {
  const saved = (() => { try { return localStorage.getItem('theme'); } catch { return null; } })();
  if (saved) document.documentElement.dataset.theme = saved;
  document.getElementById('theme-btn').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('theme', document.documentElement.dataset.theme); } catch { /* storage unavailable */ }
    version++; paintThemeBtn(); renderPage(true);
  });
  paintThemeBtn();
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
(async () => {
  initTheme();
  fromHash();
  try {
    await initDb();
  } catch (e) {
    console.error(e);
    document.getElementById('ld-msg').innerHTML = 'Could not load the data. If you opened <code>index.html</code> from disk, serve the folder over HTTP instead (e.g. <code>python -m http.server</code>).';
    return;
  }
  buildShell();
  buildFilters();
  syncFilterUi();
  go(state.page);
  document.getElementById('loader').remove();
  refreshInsights();
  window.__ready = true;
})();
