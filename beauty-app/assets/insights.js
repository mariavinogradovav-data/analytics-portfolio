// Beauty App · Purchase Behaviour — insight rules
// Every rule runs SQL against the current filter selection and returns a card (or nothing).
// Cards are therefore recomputed whenever the user changes a filter.
import { q, W, ranges, state, fmt, esc, COUNTRIES, DATA_END, AB } from './core.js';
import { abStats } from './pages.js';

const SEV_ORDER = { opportunity: 0, risk: 1, watch: 2 };
const PAID = ['Google Ads', 'Meta', 'TikTok', 'Influencers', 'Referral', 'Email'];
const addDays = (s, n) => new Date(Date.parse(s) + n * 864e5).toISOString().slice(0, 10);
const clampRange = (a, b) => ({ from: a < '2025-01-01' ? '2025-01-01' : a, to: b > DATA_END ? DATA_END : b });
const names = ks => ks.map(k => COUNTRIES[k]).join(', ');

function nthSunday(y, m, n) { const d = new Date(Date.UTC(y, m - 1, 1)); d.setUTCDate(1 + ((7 - d.getUTCDay()) % 7) + 7 * (n - 1)); return d; }
function lastSunday(y, m) { const d = new Date(Date.UTC(y, m, 0)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d; }
function mothersDay(cc, y) {
  if (['DE', 'NL', 'IT'].includes(cc)) return nthSunday(y, 5, 2);
  if (['ES', 'HU'].includes(cc)) return nthSunday(y, 5, 1);
  if (cc === 'PL') return new Date(Date.UTC(y, 4, 26));
  return lastSunday(y, 5); // FR (unless Pentecost), SE
}

const RULES = [
  // 1 — channel with poor retention ------------------------------------------------
  async () => {
    const R = ranges(); const end = R.cur.to;
    const rows = await q(`
      WITH c AS (SELECT user_id, channel, install_date FROM u ${W({ d: 'install_date', skip: ['channel'], extra: [`install_date <= DATE '${end}' - 30`] })}),
      r AS (SELECT c.user_id, max(s.d >= c.install_date + 30)::INT AS r30 FROM c JOIN sess s USING(user_id) GROUP BY 1),
      v AS (SELECT c.user_id, sum(o.net_revenue_eur) FILTER (WHERE o.d < c.install_date + 90 AND o.status='completed') AS r90 FROM c JOIN o USING(user_id) GROUP BY 1)
      SELECT channel, count(*) AS n, avg(r30) AS d30, avg(coalesce(r90, 0)) AS rpu FROM c LEFT JOIN r USING(user_id) LEFT JOIN v USING(user_id) GROUP BY 1`);
    const tot = rows.reduce((a, r) => a + r.n, 0); if (!tot) return null;
    const avg = rows.reduce((a, r) => a + r.d30 * r.n, 0) / tot, avgRpu = rows.reduce((a, r) => a + r.rpu * r.n, 0) / tot;
    const focus = rows.filter(r => r.n >= 150 && r.channel !== 'Unattributed' && (!state.channels.length || state.channels.includes(r.channel)));
    const worst = focus.sort((a, b) => a.d30 - b.d30)[0];
    if (!worst || worst.d30 > avg * 0.8) return null;
    const [sp] = await q(`SELECT sum(spend_eur) AS s, sum(installs_reported) AS i FROM sp ${W({ skip: ['platform', 'channel'], extra: [`channel = '${worst.channel}'`] })}`);
    return {
      id: 'channel-quality', sev: 'risk', pages: ['marketing', 'cohorts', 'overview'],
      title: `${worst.channel} users drop off fast`,
      text: `Only <b>${fmt.pct(worst.d30, 0)}</b> of ${esc(worst.channel)} installs are still active after 30 days (all channels: ${fmt.pct(avg, 0)}). They spend <b>${fmt.eur(worst.rpu)}</b> in their first 90 days vs ${fmt.eur(avgRpu)} on average${sp?.s ? `, while the channel took ${fmt.eur(sp.s, 0)} of spend` : ''}.`,
      action: `Optimise ${esc(worst.channel)} campaigns for purchases, not installs, and cap its budget until 30-day retention reaches at least ${fmt.pct(avg * 0.8, 0)}.`,
      go: { label: `Compare channels`, page: 'marketing', set: { channels: [] } },
    };
  },
  // 2 — referral / best-value channel --------------------------------------------------
  async () => {
    const R = ranges(); const cut = addDays(R.cur.to, -90);
    const rows = await q(`
      WITH c AS (SELECT user_id, channel FROM u ${W({ d: 'install_date', skip: ['channel'], extra: [`install_date <= DATE '${cut}'`] })}),
      v AS (SELECT c.user_id, sum(o.net_revenue_eur) FILTER (WHERE o.d < u.install_date + 90 AND o.status='completed') AS r90 FROM c JOIN u USING(user_id) JOIN o USING(user_id) GROUP BY 1)
      SELECT channel, count(*) AS n, avg(coalesce(r90, 0)) AS rpu FROM c LEFT JOIN v USING(user_id) GROUP BY 1`);
    const sp = await q(`SELECT channel, sum(spend_eur) / sum(installs_reported) AS cpi, sum(spend_eur) AS s FROM sp ${W({ skip: ['platform', 'channel'] })} GROUP BY 1`);
    const paid = rows.filter(r => PAID.includes(r.channel) && r.channel !== 'Email' && r.n >= 80).map(r => ({ ...r, cpi: sp.find(x => x.channel === r.channel)?.cpi, s: sp.find(x => x.channel === r.channel)?.s }));
    if (paid.length < 3) return null;
    const best = [...paid].sort((a, b) => b.rpu / b.cpi - a.rpu / a.cpi)[0];
    const totS = sp.reduce((a, r) => a + r.s, 0);
    const medianRpu = [...paid].sort((a, b) => a.rpu - b.rpu)[Math.floor(paid.length / 2)].rpu;
    if (!best.cpi || best.rpu < medianRpu * 1.3) return null;
    return {
      id: 'best-channel', sev: 'opportunity', pages: ['marketing'],
      title: `${best.channel} brings the most valuable users`,
      text: `Each ${esc(best.channel)} install costs <b>${fmt.eur(best.cpi)}</b> and returns <b>${fmt.eur(best.rpu)}</b> in its first 90 days — ${(best.rpu / best.cpi).toFixed(1)}× its cost, the best ratio of any paid channel. Yet it gets only ${fmt.pct(best.s / totS, 0)} of spend.`,
      action: best.channel === 'Referral' ? 'Raise the referral reward and show the invite prompt right after a customer’s second order, when satisfaction is highest.' : `Shift budget towards ${esc(best.channel)} in steps of 10–20% and check that the return per install holds.`,
      go: { label: 'Open marketing', page: 'marketing', set: { channels: [] } },
    };
  },
  // 3 — BNPL -----------------------------------------------------------------------
  async () => {
    const rows = await q(`SELECT payment_method = 'Klarna' AS k, count(*) AS n, avg(net_revenue_eur) AS aov FROM o
      ${W({ skip: ['country'], extra: ["status='completed'", "country_code IN ('DE','NL','SE')"] })} GROUP BY 1`);
    const k = rows.find(r => r.k), o = rows.find(r => !r.k);
    if (!k || !o || k.n < 50) return null;
    const lift = k.aov / o.aov - 1; if (lift < 0.12) return null;
    const sel = state.countries.length ? state.countries : Object.keys(COUNTRIES);
    const without = sel.filter(c => !['DE', 'NL', 'SE'].includes(c));
    const [rv] = without.length ? await q(`SELECT sum(net_revenue_eur) AS r FROM o ${W({ skip: ['country'], extra: ["status='completed'", `country_code IN (${without.map(c => `'${c}'`).join(',')})`] })}`) : [{ r: 0 }];
    const share = k.n / (k.n + o.n);
    return {
      id: 'bnpl', sev: 'opportunity', pages: ['geo', 'overview'],
      title: `Buy-now-pay-later orders are ${fmt.chg(lift, 0)} larger`,
      text: `In Germany, the Netherlands and Sweden, Klarna orders average <b>${fmt.eur(k.aov)}</b> vs ${fmt.eur(o.aov)} for other methods, and ${fmt.pct(share, 0)} of customers choose it.${without.length ? ` ${esc(names(without))} ${without.length > 1 ? 'do' : 'does'} not offer it yet.` : ''}`,
      action: without.length ? `Pilot Klarna in ${esc(COUNTRIES[without[0]])} first. If ${fmt.pct(share, 0)} of orders switched with the same uplift, revenue there would grow by about ${fmt.eur((rv?.r || 0) * share * lift, 0)} for this period.` : 'Promote Klarna earlier in the journey (product page and cart), not only at payment.',
      go: { label: 'Open payments', page: 'geo', set: {} },
    };
  },
  // 4 — payment incident ---------------------------------------------------------------
  async () => {
    const rows = await q(`SELECT strftime(date_trunc('week', d), '%Y-%m-%d') AS w, country_code AS k, pm, count(*) AS att, sum(b::INT) AS ok
      FROM sess ${W({ extra: ['p'] })} GROUP BY 1, 2, 3`);
    if (!rows.length) return null;
    const byK = {};
    for (const r of rows) { const key = r.k + '|' + r.pm; (byK[key] ||= []).push(r); }
    let worst = null;
    for (const [key, arr] of Object.entries(byK)) {
      const att = arr.reduce((a, r) => a + r.att, 0), ok = arr.reduce((a, r) => a + r.ok, 0); const base = ok / att;
      for (const r of arr) { if (r.att < 15) continue; const gap = r.ok / r.att - base; if (gap < -0.15 && (!worst || gap < worst.gap)) worst = { ...r, base, gap }; }
    }
    if (!worst) return null;
    // extend to consecutive bad weeks
    const arr = byK[worst.k + '|' + worst.pm].sort((a, b) => a.w.localeCompare(b.w));
    const bad = arr.filter(r => r.att >= 10 && r.ok / r.att < worst.base - 0.12);
    const first = bad[0].w, last = bad[bad.length - 1].w;
    const att = bad.reduce((a, r) => a + r.att, 0), ok = bad.reduce((a, r) => a + r.ok, 0);
    const [aov] = await q(`SELECT avg(net_revenue_eur) AS a FROM o WHERE country_code = '${worst.k}' AND status='completed'`);
    const lost = (worst.base * att - ok) * (aov?.a || 30);
    return {
      id: 'payment-incident', sev: 'risk', pages: ['funnel', 'geo', 'overview'],
      title: `${worst.pm} payments failed in ${COUNTRIES[worst.k]}`,
      text: `From the week of ${fmt.dayY(first)} to the week of ${fmt.dayY(last)}, only <b>${fmt.pct(ok / att, 0)}</b> of ${esc(worst.pm)} payments in ${COUNTRIES[worst.k]} went through (usually ${fmt.pct(worst.base, 0)}). About <b>${fmt.int(worst.base * att - ok)} orders</b> (≈${fmt.eur(lost, 0)}) were lost.`,
      action: `Add an alert when payment success for any method drops more than 10 pp for a day, and offer a fallback method (e.g. card) after a failed ${esc(worst.pm)} attempt.`,
      go: { label: 'Zoom into the incident', page: 'funnel', set: { countries: [worst.k], platforms: [], channels: [], period: 'custom', ...clampRange(addDays(first, -35), addDays(last, 42)) } },
    };
  },
  // 5 — A/B test ----------------------------------------------------------------------
  async () => {
    const R = ranges();
    const overlaps = R.cur.from <= AB.end && R.cur.to >= AB.start;
    if (!overlaps && state.page !== 'ab') return null;
    const s = await abStats();
    if (!(s.shade.pval < 0.05 && s.shade.lift > 0)) return null;
    const other = s.other.pval >= 0.05;
    return {
      id: 'ab-test', sev: 'opportunity', pages: ['ab', 'products'],
      title: other ? 'New product card works — but only where there are shades' : 'New product card wins',
      text: `In the ${fmt.dayY(AB.start)} – ${fmt.dayY(AB.end)} test, variant B raised add-to-cart by <b>${fmt.chg(s.shade.lift)}</b> in shade categories (1–3)${other ? `, while other categories showed no change (${fmt.chg(s.other.lift)}, not significant)` : ''}. Returns: ${fmt.pct(s.ret.p1, 1)} → ${fmt.pct(s.ret.p2, 1)}.`,
      action: other ? 'Roll out the swatch + rating card to Categories 1–3 only; keep the simpler card elsewhere.' : 'Roll out variant B to all categories.',
      go: { label: 'See test results', page: 'ab', set: {} },
    };
  },
  // 6 — replenishment -------------------------------------------------------------------
  async () => {
    const [r] = await q(`
      WITH f AS (SELECT o.user_id, o.d AS fd, max(c.repurchase_cycle_days) AS cyc FROM o JOIN oi USING(order_id) JOIN dim_category c USING(category_id)
                 ${W({ d: 'o.d', extra: ['o.is_first_order', "o.status<>'cancelled'", 'c.repurchase_cycle_days IS NOT NULL'] }).replace(/country_code IN/g, 'o.country_code IN').replace(/platform IN/g, 'o.platform IN').replace(/channel IN/g, 'o.channel IN')} GROUP BY 1, 2),
      x AS (SELECT f.user_id, max((o.d > f.fd AND o.d <= f.fd + (f.cyc + 14)::INT)::INT) AS ontime, max((o.d > f.fd + (f.cyc + 14)::INT)::INT) AS later
            FROM f LEFT JOIN o ON o.user_id = f.user_id AND o.status <> 'cancelled' WHERE f.fd + (f.cyc + 74)::INT <= DATE '${DATA_END}' GROUP BY 1)
      SELECT count(*) AS n, avg(ontime) AS ontime, avg(later) FILTER (WHERE ontime=1) AS l1, avg(later) FILTER (WHERE ontime=0) AS l0, count(*) FILTER (WHERE ontime=0) AS n0 FROM x`);
    if (!r || r.n < 100) return null;
    const extra = r.n0 * 0.15;
    return {
      id: 'replenish', sev: 'opportunity', pages: ['customers', 'products'],
      title: 'Care buyers who miss their refill window rarely return',
      text: `${fmt.pct(r.ontime, 0)} of first-time care buyers reorder within the product cycle + 14 days. Of those who don’t, only <b>${fmt.pct(r.l0, 0)}</b> ever order again (vs ${fmt.pct(r.l1, 0)} of on-time buyers).`,
      action: `Send a replenishment push ~7 days before the cycle ends (day 38 for Category 4, day 53 for Category 5). Bringing back 15% of the ${fmt.int(r.n0)} who missed it would add ≈${fmt.int(extra)} repeat customers.`,
      go: { label: 'Open customers', page: 'customers', set: {} },
    };
  },
  // 7 — seasonality / Mother's Day -------------------------------------------------------
  async () => {
    const R = ranges();
    const sel = state.countries.length ? state.countries : Object.keys(COUNTRIES);
    const rows = await q(`
      WITH m AS (SELECT country_code, mothers_day_2025 AS m25, mothers_day_2026 AS m26 FROM dim_country)
      SELECT (oi.d BETWEEN m.m25 - 12 AND m.m25) OR (oi.d BETWEEN m.m26 - 12 AND m.m26) AS md,
             sum(net_eur) FILTER (WHERE category_id = 8) / sum(net_eur) AS share
      FROM oi JOIN m USING(country_code) ${W({ d: 'oi.d', range: { from: '2025-01-01', to: DATA_END }, extra: ["status='completed'", 'month(oi.d) BETWEEN 3 AND 9'] })} GROUP BY 1`);
    const a = rows.find(r => r.md), b = rows.find(r => !r.md);
    if (!a || !b) return null;
    const groups = {};
    for (const c of sel) { const d = mothersDay(c, 2027).toISOString().slice(0, 10); (groups[d] ||= []).push(c); }
    const dates = Object.entries(groups).sort().map(([d, cs]) => `${cs.join('/')} ${fmt.day(d)}`).join(' · ');
    return {
      id: 'mothers-day', sev: 'watch', pages: ['products'],
      title: 'Plan Mother’s Day by market, not one date',
      text: `In the 12 days before Mother’s Day, gift sets make up <b>${fmt.pct(a.share, 0)}</b> of revenue (spring/summer average: ${fmt.pct(b.share, 0)}). The date differs by market — 2027: ${esc(dates)}.`,
      action: 'Start each market’s gift-set campaign and stock build-up ~2 weeks before its own date, instead of one EU-wide May campaign.',
      go: { label: 'See gift-set peaks', page: 'products', set: { period: 'all', from: '2025-01-01', to: DATA_END } },
    };
  },
  // 8 — Black Friday cohort -------------------------------------------------------------
  async () => {
    const rows = await q(`
      WITH f AS (SELECT user_id, d AS fd, d BETWEEN DATE '2025-11-27' AND DATE '2025-12-01' AS bf FROM o
                 ${W({ range: { from: '2025-10-01', to: '2025-12-15' }, extra: ['is_first_order', "status<>'cancelled'"] })}),
      s AS (SELECT f.user_id, f.bf, (min(o.d) - f.fd) <= 90 AS rep FROM f LEFT JOIN o ON o.user_id = f.user_id AND o.d > f.fd AND o.status <> 'cancelled' GROUP BY 1, 2, f.fd)
      SELECT bf, count(*) AS n, avg(coalesce(rep, false)::INT) AS r FROM s GROUP BY 1`);
    const bf = rows.find(r => r.bf), ot = rows.find(r => !r.bf);
    if (!bf || !ot || bf.n < 60 || bf.r > ot.r * 0.92) return null;
    const [n26] = await q(`SELECT count(*) AS n FROM o ${W({ range: { from: '2026-11-26', to: '2026-11-30' }, extra: ['is_first_order', "status<>'cancelled'"] })}`);
    return {
      id: 'bf-cohort', sev: 'risk', pages: ['cohorts', 'customers'],
      title: 'Black Friday buyers are one-off shoppers',
      text: `Only <b>${fmt.pct(bf.r, 0)}</b> of customers whose first order was on Black Friday 2025 ordered again within 90 days, vs ${fmt.pct(ot.r, 0)} of other Q4 first-time buyers.`,
      action: `Put the ${fmt.int(n26?.n || 0)} first-time buyers from Black Friday 2026 into a dedicated December onboarding flow: a second-order incentive valid before Christmas and a skin/shade quiz.`,
      go: { label: 'See the curve', page: 'cohorts', set: {} },
    };
  },
  // 9 — free-shipping threshold ---------------------------------------------------------
  async () => {
    const rows = await q(`SELECT cart_eur >= 18 AND cart_eur < 25 AS near, count(*) AS n, avg(c::INT) AS co, avg(b::INT) FILTER (WHERE c) AS buy FROM sess ${W({ extra: ['a'] })} GROUP BY 1`);
    const nr = rows.find(r => r.near), ot = rows.find(r => !r.near);
    if (!nr || !ot || nr.n < 200) return null;
    const gap = ot.co - nr.co; if (gap < 0.08) return null;
    const extra = nr.n * gap * 0.5 * (nr.buy || 0.7);
    return {
      id: 'free-shipping', sev: 'opportunity', pages: ['funnel'],
      title: 'Carts just under €25 get abandoned',
      text: `Carts worth €18–25 start checkout <b>${fmt.pct(nr.co, 0)}</b> of the time vs ${fmt.pct(ot.co, 0)} for other carts — shoppers stop when they see the €3.95 shipping fee.`,
      action: `Show “Add €X more for free shipping” with 2–3 low-priced suggestions in the cart. Closing half the gap would add ≈${fmt.int(extra)} orders in this period.`,
      go: { label: 'Open funnel', page: 'funnel', set: {} },
    };
  },
  // 10 — attribution gap -------------------------------------------------------------------
  async () => {
    const [a] = await q(`SELECT avg((channel = 'Unattributed')::INT) AS un, avg((NOT tracking_consent)::INT) FILTER (WHERE platform='iOS') AS ios, avg((NOT tracking_consent)::INT) FILTER (WHERE platform='Android') AS android, count(*) AS n FROM u ${W({ d: 'install_date', skip: ['channel'] })}`);
    if (!a || a.n < 200 || a.un < 0.2) return null;
    const [g] = await q(`SELECT (SELECT sum(installs_reported) FROM sp ${W({ skip: ['platform', 'channel'] })}) AS rep,
                                (SELECT count(*) FROM u ${W({ d: 'install_date', skip: ['channel'], extra: [`channel IN (${PAID.map(c => `'${c}'`).join(',')})`] })}) AS att`);
    return {
      id: 'attribution', sev: 'watch', pages: ['marketing'],
      title: `${fmt.pct(a.un, 0)} of installs have no known channel`,
      text: `Users who decline tracking (${fmt.pct(a.ios, 0)} on iOS, ${fmt.pct(a.android, 0)} on Android) can’t be tied to a channel. In-app reports therefore count <b>${fmt.pct(1 - g.att / g.rep, 0)}</b> fewer paid installs than the ad platforms.`,
      action: 'Judge channels on rates (retention, revenue per user) rather than totals, use platform-reported installs for budget, and test clearer consent-prompt wording.',
      go: { label: 'See the gap', page: 'marketing', set: {} },
    };
  },
  // 11 — fastest growing category ------------------------------------------------------------
  async () => {
    const R = ranges(); if (!R.prev) return null;
    const cq = rng => q(`SELECT category_id AS c, sum(net_eur) AS r FROM oi ${W({ range: rng, extra: ["status='completed'"] })} GROUP BY 1`);
    const [a, b] = await Promise.all([cq(R.cur), cq(R.prev)]);
    const ta = a.reduce((s, r) => s + r.r, 0), tb = b.reduce((s, r) => s + r.r, 0);
    const g = a.map(r => ({ ...r, y: r.r / (b.find(x => x.c === r.c)?.r || Infinity) - 1 })).sort((x, y) => y.y - x.y)[0];
    const tot = ta / tb - 1;
    if (!g || g.y < tot + 0.03) return null;
    const [nw] = await q(`SELECT sum(net_eur) AS r FROM oi JOIN dim_product p USING(product_id, category_id) ${W({ d: 'oi.d', extra: ["status='completed'", `oi.category_id = ${g.c}`, `p.launch_date > DATE '${R.cur.to}' - 365`] })}`);
    const newShare = (nw?.r || 0) / g.r;
    return {
      id: 'category-growth', sev: 'opportunity', pages: ['products', 'overview'],
      title: `Category ${g.c} grows ${fmt.chg(g.y)} — ${newShare > 0.05 ? 'driven by new products' : 'ahead of the market'}`,
      text: `Category ${g.c} revenue is up <b>${fmt.chg(g.y)}</b> vs last year, while the whole range grew ${fmt.chg(tot)}.${newShare > 0.05 ? ` Products launched in the last 12 months already bring <b>${fmt.pct(newShare, 0)}</b> of the category’s revenue.` : ''}`,
      action: newShare > 0.05 ? 'Extend the new line (more shades/sizes), give it home-screen placement and include it in gift sets for the next season.' : `Give Category ${g.c} more home-screen space and test it in bundles.`,
      go: { label: 'Open products', page: 'products', set: {} },
    };
  },
  // 12 — headline change vs last year ----------------------------------------------------------
  async () => {
    const R = ranges(); if (!R.prev) return null;
    const dq = rng => q(`SELECT country_code AS k, sum(net_revenue_eur) AS r FROM o ${W({ range: rng, extra: ["status='completed'"] })} GROUP BY 1`);
    const [a, b] = await Promise.all([dq(R.cur), dq(R.prev)]);
    const ta = a.reduce((s, r) => s + r.r, 0), tb = b.reduce((s, r) => s + r.r, 0); if (!tb) return null;
    const y = ta / tb - 1; if (Math.abs(y) < 0.03) return null;
    const contrib = a.map(r => ({ k: r.k, d: r.r - (b.find(x => x.k === r.k)?.r || 0) })).sort((p, q2) => (y > 0 ? q2.d - p.d : p.d - q2.d));
    const top = contrib[0];
    return {
      id: 'headline', sev: y > 0 ? 'watch' : 'risk', pages: ['overview'],
      title: `Revenue ${y > 0 ? 'up' : 'down'} ${fmt.chg(Math.abs(y)).replace('+', '')} vs last year`,
      text: `Net revenue in this selection is <b>${fmt.eur(ta)}</b> (${fmt.chg(y)} vs the same dates last year). The biggest ${y > 0 ? 'contributor' : 'drag'} is <b>${COUNTRIES[top.k]}</b> (${top.d > 0 ? '+' : '−'}${fmt.eur(Math.abs(top.d))}).`,
      action: y > 0 ? `Check what worked in ${COUNTRIES[top.k]} (assortment, campaigns, payment options) and whether it can be copied to the weakest market.` : `Start the investigation in ${COUNTRIES[top.k]}: use the Funnel page to see which step got worse.`,
      go: { label: `Focus on ${COUNTRIES[top.k]}`, page: y > 0 ? 'geo' : 'funnel', set: { countries: [top.k] } },
    };
  },
];

export async function runInsights() {
  const out = [];
  for (const rule of RULES) {
    try { const r = await rule(); if (r) out.push(r); } catch (e) { console.warn('insight rule failed', e); }
  }
  return out.sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev]);
}
