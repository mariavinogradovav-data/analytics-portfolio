"""
Synthetic data generator for the "Beauty App Purchase Behaviour" BI demo.

All data is random and synthetic. It describes a fictional European beauty
(cosmetics) mobile app. No real company, product or person is represented.

Run:  python generate.py [--users 72000] [--seed 34] [--out ../data]
"""
import argparse
import hashlib
import math
import os
from datetime import date, datetime, timedelta

import numpy as np
import pandas as pd

# ---------------------------------------------------------------------------
# Calendar
# ---------------------------------------------------------------------------
START = date(2024, 1, 1)          # simulation start (builds an existing user base)
REPORT_START = date(2025, 1, 1)   # first day exported for activity tables
END = date(2026, 12, 17)          # last simulated day
EXPORT_END = date(2026, 11, 30)   # last exported day (full months only)
N_DAYS = (END - START).days + 1
EPOCH = datetime(START.year, START.month, START.day)

AB_START = date(2026, 9, 1)
AB_END = date(2026, 10, 15)
PL_INCIDENT = (date(2026, 3, 2), date(2026, 3, 22))   # BLIK payment errors
AB_SALT = "pc"
GROWTH = 0.075
CAT4_LAUNCH = date(2026, 3, 1)   # new products 413-415 drive Category 4 growth
CAT4_UPLIFT = 0.11
BLACK_FRIDAY = [date(2025, 11, 28), date(2026, 11, 27)]


def day_idx(d):
    return (d - START).days


def nth_weekday(y, m, weekday, n):
    """n-th weekday (0=Mon) of month; n=-1 -> last."""
    if n > 0:
        d = date(y, m, 1)
        d += timedelta(days=(weekday - d.weekday()) % 7)
        return d + timedelta(weeks=n - 1)
    d = date(y, m + 1, 1) - timedelta(days=1)
    return d - timedelta(days=(d.weekday() - weekday) % 7)


def mothers_day(cc, y):
    if cc in ("DE", "NL", "IT"):
        return nth_weekday(y, 5, 6, 2)
    if cc in ("ES", "HU"):
        return nth_weekday(y, 5, 6, 1)
    if cc == "PL":
        return date(y, 5, 26)
    if cc == "SE":
        return nth_weekday(y, 5, 6, -1)
    if cc == "FR":
        # last Sunday of May; moved to first Sunday of June if it is Pentecost
        d = nth_weekday(y, 5, 6, -1)
        pentecost = {2024: date(2024, 5, 19), 2025: date(2025, 6, 8), 2026: date(2026, 5, 24)}[y]
        return nth_weekday(y, 6, 6, 1) if d == pentecost else d
    raise ValueError(cc)


# ---------------------------------------------------------------------------
# Dimensions
# ---------------------------------------------------------------------------
COUNTRIES = pd.DataFrame([
    # code, name, currency, fx (local per EUR), price index, user weight, iOS share, CPI multiplier
    ("DE", "Germany", "EUR", 1.0, 1.00, 0.22, 0.45, 1.20),
    ("FR", "France", "EUR", 1.0, 1.00, 0.17, 0.45, 1.05),
    ("IT", "Italy", "EUR", 1.0, 0.97, 0.14, 0.35, 0.90),
    ("ES", "Spain", "EUR", 1.0, 0.95, 0.13, 0.30, 0.85),
    ("PL", "Poland", "PLN", 4.30, 0.85, 0.12, 0.25, 0.60),
    ("NL", "Netherlands", "EUR", 1.0, 1.02, 0.08, 0.55, 1.15),
    ("HU", "Hungary", "HUF", 400.0, 0.85, 0.08, 0.25, 0.55),
    ("SE", "Sweden", "SEK", 11.20, 1.05, 0.06, 0.60, 1.20),
], columns=["country_code", "country_name", "currency", "fx_per_eur", "price_index",
            "user_weight", "ios_share", "cpi_mult"])

FREE_SHIP_EUR = 25.0
SHIP_FEE_EUR = 3.95

# category: has_shades, repurchase cycle (days, None = not consumable), price range EUR, popularity
CATEGORIES = [
    (1, True, None, (9, 18), 0.17),
    (2, True, None, (12, 28), 0.14),
    (3, True, None, (8, 16), 0.13),
    (4, False, 45, (15, 35), 0.14),
    (5, False, 60, (12, 30), 0.11),
    (6, False, 90, (25, 55), 0.10),
    (7, False, 40, (6, 14), 0.11),
    (8, False, None, (25, 60), 0.10),   # gift sets
]
PRODUCTS_PER_CAT = 15

CHANNELS = ["Organic", "Google Ads", "Meta", "TikTok", "Influencers", "Referral", "Email"]
PAID = ["Google Ads", "Meta", "TikTok", "Influencers", "Referral", "Email"]
# share of installs, mean lifetime days, purchase propensity, CPI EUR, click->install, CTR
CH = {
    "Organic":     dict(share=0.28, life=120, prop=1.05, cpi=0.0, cvr=None, ctr=None),
    "Google Ads":  dict(share=0.18, life=90,  prop=1.00, cpi=7.5, cvr=0.12, ctr=0.035),
    "Meta":        dict(share=0.18, life=80,  prop=0.95, cpi=6.5, cvr=0.08, ctr=0.012),
    "TikTok":      dict(share=0.16, life=50,  prop=1.00, cpi=6.0, cvr=0.06, ctr=0.009),
    "Influencers": dict(share=0.08, life=70,  prop=0.95, cpi=9.0, cvr=0.05, ctr=0.020),
    "Referral":    dict(share=0.05, life=170, prop=1.35, cpi=4.0, cvr=0.30, ctr=0.050),
    "Email":       dict(share=0.07, life=140, prop=1.20, cpi=1.5, cvr=0.20, ctr=0.250),
}

PAYMENTS = {
    # country: [(method, share)]
    "DE": [("Card", .28), ("PayPal", .30), ("Klarna", .24), ("Wallet", .18)],
    "FR": [("Card", .55), ("PayPal", .22), ("Wallet", .23)],
    "IT": [("Card", .45), ("PayPal", .35), ("Wallet", .20)],
    "ES": [("Card", .55), ("PayPal", .25), ("Wallet", .20)],
    "PL": [("BLIK", .55), ("Card", .25), ("PayPal", .08), ("Wallet", .12)],
    "NL": [("iDEAL", .45), ("Klarna", .22), ("Card", .13), ("Wallet", .20)],
    "HU": [("Card", .62), ("PayPal", .13), ("Wallet", .25)],
    "SE": [("Klarna", .32), ("Card", .33), ("Wallet", .35)],
}


def season_tables():
    """Per-country, per-day multipliers: activity, purchase intent, gift boost, discount."""
    month_f = {1: .85, 2: .95, 3: .95, 4: 1.0, 5: 1.05, 6: .95, 7: .90, 8: .85,
               9: 1.0, 10: 1.05, 11: 1.20, 12: 1.30}
    days = [START + timedelta(days=i) for i in range(N_DAYS)]
    act = {}
    gift = {}
    promo = {}
    for cc in COUNTRIES.country_code:
        a = np.zeros(N_DAYS)
        g = np.ones(N_DAYS)
        p = np.zeros(N_DAYS)            # discount rate applied to orders that day
        md = {y: mothers_day(cc, y) for y in (2024, 2025, 2026)}
        for i, d in enumerate(days):
            f = month_f[d.month] * (1.0 + GROWTH * i / N_DAYS)  # growth trend
            f *= {0: .95, 1: .95, 2: .97, 3: 1.0, 4: 1.0, 5: 1.05, 6: 1.10}[d.weekday()]
            # Valentine
            if d.month == 2 and d.day <= 14:
                g[i] = 3.0; f *= 1.08; p[i] = 0.10
            # Mother's Day (12 days before)
            m = md[d.year]
            if 0 <= (m - d).days <= 12:
                g[i] = 3.5; f *= 1.12; p[i] = 0.10
            # Christmas
            if d.month == 12 and d.day <= 22:
                g[i] = 4.0; p[i] = 0.10
            # Black Friday week (Thu before .. Cyber Monday)
            for bf in BLACK_FRIDAY:
                if -1 <= (d - bf).days <= 3:
                    f *= 2.2; g[i] = max(g[i], 2.0); p[i] = 0.20
            a[i] = f
        act[cc], gift[cc], promo[cc] = a, g, p
    return act, gift, promo


def stable_hash(s):
    return int(hashlib.md5(s.encode()).hexdigest()[:8], 16)


def is_bf_window(d):
    return any(-1 <= (d - bf).days <= 3 for bf in BLACK_FRIDAY)


def campaign_for(channel, d):
    if channel == "Organic":
        return None
    if is_bf_window(d) or (any(0 < (bf - d).days <= 10 for bf in BLACK_FRIDAY)):
        return f"{channel} | Black Friday"
    if d.month == 12 and d.day <= 22:
        return f"{channel} | Holiday"
    if d.month == 2 and d.day <= 14:
        return f"{channel} | Valentine"
    if d.month == 5:
        return f"{channel} | Mother's Day"
    return f"{channel} | Always-on"


# ---------------------------------------------------------------------------
# Main generation
# ---------------------------------------------------------------------------
def generate(n_users, seed, out):
    rng = np.random.default_rng(seed)
    os.makedirs(out, exist_ok=True)
    act, gift, promo = season_tables()
    cat4_idx = day_idx(CAT4_LAUNCH)
    ccs = list(COUNTRIES.country_code)
    cinfo = COUNTRIES.set_index("country_code").to_dict("index")

    # ---- products
    prod_rows = []
    for cat, shades, cycle, (lo, hi), _ in CATEGORIES:
        for k in range(1, PRODUCTS_PER_CAT + 1):
            pid = cat * 100 + k
            price = round(rng.uniform(lo, hi) * 2) / 2 - 0.01
            launch = START if k <= 12 else START + timedelta(days=int(rng.integers(60, 600)))
            if cat == 4 and k > 12:
                launch = CAT4_LAUNCH
            prod_rows.append(dict(
                product_id=pid, product_name=f"Product {pid}", category_id=cat,
                list_price_eur=round(price, 2),
                n_shades=int(rng.integers(4, 16)) if shades else 1,
                repurchase_cycle_days=cycle, is_gift_set=(cat == 8),
                launch_date=launch,
                popularity=float(rng.lognormal(0, 0.6)) * (2.0 if (cat == 4 and k > 12) else 1.0),
            ))
    products = pd.DataFrame(prod_rows)
    cat_arr = {}
    for c, *_ in CATEGORIES:
        cp = products[products.category_id == c]
        cat_arr[c] = (cp.product_id.values, np.array([day_idx(x) for x in cp.launch_date]),
                      cp.popularity.values)
    cat_pop = np.array([c[4] for c in CATEGORIES])
    cat_shades = {c[0]: c[1] for c in CATEGORIES}
    cat_cycle = {c[0]: c[2] for c in CATEGORIES}
    price_eur = products.set_index("product_id").list_price_eur.to_dict()
    prod_cat = products.set_index("product_id").category_id.to_dict()
    launch_idx = {r.product_id: day_idx(r.launch_date) for r in products.itertuples()}

    # ---- install dates per country (weighted by activity * paid campaign bursts)
    u_country = rng.choice(ccs, size=n_users, p=COUNTRIES.user_weight.values)
    u_day = np.zeros(n_users, dtype=int)
    for cc in ccs:
        idx = np.where(u_country == cc)[0]
        w = act[cc] ** 1.3
        u_day[idx] = rng.choice(N_DAYS, size=len(idx), p=w / w.sum())

    users = []
    sessions = []
    events = []
    orders = []
    items = []
    ab_rows = []
    sid = 0
    eid = 0
    oid = 0

    ch_names = list(CH)
    base_share = np.array([CH[c]["share"] for c in ch_names])
    tt_i = ch_names.index("TikTok")

    hour_w = np.array([1, .5, .3, .2, .2, .3, .8, 1.5, 2, 2.2, 2.3, 2.5, 3, 3, 2.6,
                       2.6, 2.8, 3.2, 4, 5, 5.5, 5, 3.5, 2], dtype=float)
    hour_w /= hour_w.sum()

    for u in range(n_users):
        cc = u_country[u]
        ci = cinfo[cc]
        d0 = int(u_day[u])
        d0_date = START + timedelta(days=d0)
        # channel mix: TikTok grows over time, paid share up in BF week
        sh = base_share.copy()
        sh[tt_i] *= 0.7 + 0.8 * d0 / N_DAYS
        if is_bf_window(d0_date):
            for j, c in enumerate(ch_names):
                if c in ("Google Ads", "Meta", "TikTok"):
                    sh[j] *= 1.8
        channel = rng.choice(ch_names, p=sh / sh.sum())
        platform = "iOS" if rng.random() < ci["ios_share"] else "Android"
        consent = rng.random() < (0.66 if platform == "iOS" else 0.72)
        bf_cohort = is_bf_window(d0_date)

        ch = CH[channel]
        life = rng.exponential(ch["life"] * (0.5 if bf_cohort else 1.0))
        churn_t = d0 + max(life, 0.3)
        rate = 0.09 * rng.lognormal(0, 0.45)
        prop = ch["prop"] * rng.lognormal(0, 0.35) * (0.8 if bf_cohort else 1.0)
        pay_pref = rng.choice([m for m, _ in PAYMENTS[cc]], p=[s for _, s in PAYMENTS[cc]])
        install_t = d0 + rng.choice(24, p=hour_w) / 24 + rng.random() / 24

        users.append(dict(
            user_id=u + 1, install_ts=EPOCH + timedelta(days=float(install_t)),
            install_date=d0_date, country_code=cc, platform=platform,
            tracking_consent=consent,
            channel=channel if consent else "Unattributed",
            campaign=campaign_for(channel, d0_date) if consent else None,
            _true_channel=channel,
        ))

        ab_variant = None
        last_end = install_t - 1
        pending = []          # replenish sessions: (time, product_id)
        t = install_t
        first = True
        n_orders = 0
        while True:
            # next session time
            if first:
                st = t
                repl = None
            else:
                # thinning on seasonal activity
                while True:
                    t += rng.exponential(1.0 / (rate * 2.6))
                    di = int(t)
                    if di >= N_DAYS or rng.random() < act[cc][di] / 2.6:
                        break
                st = t
                repl = None
                if pending:
                    pending.sort()
                    if pending[0][0] < st:
                        st, repl = pending.pop(0)
                        t = st
            if st >= N_DAYS:
                break
            if repl is None and st > churn_t:
                if not pending:
                    break
                continue
            first = False
            di = int(st)
            dd = START + timedelta(days=di)
            # hour of day for non-install sessions; keep sessions in order
            if st != install_t:
                st = di + rng.choice(24, p=hour_w) / 24 + rng.random() / 24
                st = max(st, last_end + rng.uniform(0.01, 0.05))
                t = max(t, st)
            if st > N_DAYS - 0.05:
                break
            sid += 1
            s_ts = EPOCH + timedelta(days=float(st))
            ev_t = s_ts

            in_ab = AB_START <= dd <= AB_END
            if in_ab and ab_variant is None:
                ab_variant = "A" if stable_hash(f"{AB_SALT}-{u}") % 2 == 0 else "B"
                ab_rows.append(dict(user_id=u + 1, test_id="product_card_v2",
                                    variant=ab_variant, assigned_ts=s_ts))
            var = ab_variant if in_ab else None

            def add(name, product_id=None, order_id=None, sec=None, pm=None):
                nonlocal eid, ev_t
                eid += 1
                ev_t = ev_t + timedelta(seconds=float(sec if sec is not None else rng.integers(4, 40)))
                events.append((eid, sid, u + 1, ev_t, name, product_id, order_id, var, pm))

            add("app_open", sec=0)
            n_ev_start = len(events)
            intent = prop * (1.6 if repl else 1.0)
            klarna = pay_pref == "Klarna"

            # browse
            n_cats = 1 + rng.poisson(0.5)
            gw = cat_pop * np.array([gift[cc][di] if c == 8 else 1.0 for c, *_ in CATEGORIES])
            ramp = min(max((di - cat4_idx) / 60, 0.0), 1.0)
            gw[3] *= 1.0 + CAT4_UPLIFT * ramp
            cart = {}
            viewed = []
            if repl:
                viewed.append(repl)
            for _ in range(n_cats):
                cw = np.cumsum(gw)
                cat = int(np.searchsorted(cw, rng.random() * cw[-1])) + 1
                add("view_category")
                ids, lidx, pop = cat_arr[cat]
                pw = np.where(lidx <= di, pop, 0.0)
                nv = rng.poisson(1.6 + (0.6 if klarna else 0))
                if nv:
                    cpw = np.cumsum(pw)
                    viewed += list(ids[np.searchsorted(cpw, rng.random(nv) * cpw[-1])])
            for pid in viewed:
                pid = int(pid)
                add("view_product", product_id=pid, sec=rng.integers(8, 90))
                cat = prod_cat[pid]
                p_atc = 0.075 * intent * (1.18 if klarna else 1.0)
                if pid == repl:
                    p_atc = 0.75
                if var == "B" and cat_shades[cat]:
                    p_atc *= 1.19
                if rng.random() < min(p_atc, 0.9):
                    q = 1 if rng.random() < 0.84 else (2 if rng.random() < 0.8 else 3)
                    if klarna and rng.random() < 0.25:
                        q += 1
                    cart[pid] = cart.get(pid, 0) + q
                    add("add_to_cart", product_id=pid)

            if cart:
                fx = ci["fx_per_eur"]
                pidx = ci["price_index"]
                gross_eur = sum(price_eur[p] * pidx * q for p, q in cart.items())
                p_co = 0.62 * min(intent, 1.5) ** 0.5
                if FREE_SHIP_EUR - 7 <= gross_eur < FREE_SHIP_EUR:
                    p_co *= 0.55
                if rng.random() < min(p_co, 0.95):
                    add("begin_checkout")
                    if rng.random() < 0.86:
                        method = pay_pref if rng.random() < 0.85 else rng.choice(
                            [m for m, _ in PAYMENTS[cc]])
                        add("add_payment_info", pm=method)
                        p_ok = 0.92
                        if cc == "PL" and method == "BLIK" and PL_INCIDENT[0] <= dd <= PL_INCIDENT[1]:
                            p_ok = 0.30
                        if rng.random() < p_ok:
                            oid += 1
                            n_orders += 1
                            disc = promo[cc][di]
                            promo_code = None
                            if disc == 0 and rng.random() < 0.07:
                                disc, promo_code = 0.05, "WELCOME5" if n_orders == 1 else "APP5"
                            elif disc > 0 and rng.random() < 0.7:
                                promo_code = ("BLACKFRIDAY20" if disc == 0.20 else "SEASON10")
                            else:
                                disc = 0.0 if promo_code is None else disc
                            gross_l = 0.0
                            shade_items = 0
                            n_items = 0
                            for p, q in cart.items():
                                unit_l = round(price_eur[p] * pidx * fx, 2 if fx < 10 else 0)
                                line = unit_l * q
                                gross_l += line
                                items.append(dict(order_id=oid, product_id=p, quantity=q,
                                                  unit_price_local=unit_l,
                                                  line_gross_local=round(line, 2),
                                                  line_discount_local=round(line * disc, 2)))
                                n_items += q
                                if cat_shades[prod_cat[p]]:
                                    shade_items += q
                            disc_l = round(gross_l * disc, 2)
                            net_items_l = gross_l - disc_l
                            ship_l = 0.0 if net_items_l / fx >= FREE_SHIP_EUR else round(SHIP_FEE_EUR * fx, 2 if fx < 10 else 0)
                            total_l = round(net_items_l + ship_l, 2)
                            r = rng.random()
                            shade_share = shade_items / n_items
                            ret_p = 0.03 + 0.05 * shade_share * (0.4 if var == "B" else 1.0)
                            status = "cancelled" if r < 0.02 else ("returned" if r < 0.02 + ret_p else "completed")
                            add("purchase", order_id=oid)
                            orders.append(dict(
                                order_id=oid, user_id=u + 1, session_id=sid, order_ts=ev_t,
                                country_code=cc, currency=ci["currency"], platform=platform,
                                payment_method=method, promo_code=promo_code,
                                n_items=n_items, gross_amount_local=round(gross_l, 2),
                                discount_local=disc_l, shipping_fee_local=ship_l,
                                total_local=total_l, total_eur=round(total_l / fx, 2),
                                net_revenue_eur=round(net_items_l / fx, 2),
                                is_first_order=(n_orders == 1), status=status,
                                ab_variant=var,
                            ))
                            # replenishment behaviour for consumables
                            for p in cart:
                                cyc = cat_cycle[prod_cat[p]]
                                if cyc:
                                    if rng.random() < 0.55:
                                        pending.append((st + cyc * rng.uniform(0.85, 1.15), p))
                                    elif rng.random() < 0.8:
                                        churn_t = min(churn_t, st + cyc + 14 + rng.uniform(0, 10))
                                    break
            dur = (ev_t - s_ts).total_seconds() + float(rng.integers(5, 60))
            last_end = st + dur / 86400
            sessions.append(dict(session_id=sid, user_id=u + 1, session_start=s_ts,
                                 duration_sec=int(dur), platform=platform,
                                 country_code=cc, n_events=len(events) - n_ev_start + 1,
                                 is_replenish_visit=repl is not None))
            if repl is not None and not pending and st > churn_t:
                break

        if u % 10000 == 0:
            print(f"  users {u:,}  sessions {sid:,}  events {eid:,}  orders {oid:,}", flush=True)

    # ---- frames
    users_df = pd.DataFrame(users)
    true_ch = users_df.pop("_true_channel")
    sessions_df = pd.DataFrame(sessions)
    events_df = pd.DataFrame(events, columns=["event_id", "session_id", "user_id", "event_ts",
                                              "event_name", "product_id", "order_id", "ab_variant",
                                              "payment_method"])
    events_df["product_id"] = events_df.product_id.astype("Int32")
    events_df["order_id"] = events_df.order_id.astype("Int32")
    orders_df = pd.DataFrame(orders)
    items_df = pd.DataFrame(items)
    ab_df = pd.DataFrame(ab_rows)

    # ---- keep report window only (users installed earlier stay as the existing base)
    rs = datetime(REPORT_START.year, REPORT_START.month, REPORT_START.day)
    xe = datetime(EXPORT_END.year, EXPORT_END.month, EXPORT_END.day) + timedelta(days=1)
    sessions_df = sessions_df[(sessions_df.session_start >= rs) & (sessions_df.session_start < xe)]
    events_df = events_df[events_df.event_ts >= rs]
    events_df = events_df[events_df.session_id.isin(sessions_df.session_id)]
    first_order = orders_df.groupby("user_id").order_id.transform("min") == orders_df.order_id
    orders_df["is_first_order"] = first_order
    orders_df = orders_df[orders_df.session_id.isin(sessions_df.session_id)]
    items_df = items_df[items_df.order_id.isin(orders_df.order_id)]
    orders_df = orders_df[orders_df.order_ts < xe]
    items_df = items_df[items_df.order_id.isin(orders_df.order_id)]
    events_df = events_df[events_df.event_ts < xe]
    inwin = users_df.install_date <= EXPORT_END
    users_df, true_ch = users_df[inwin], true_ch[inwin]
    keep = set(sessions_df.user_id) | set(users_df.user_id[users_df.install_date >= REPORT_START])
    m = users_df.user_id.isin(keep)
    users_df, true_ch = users_df[m], true_ch[m]
    print(f"  users kept: {m.sum():,} (installed before 2025: {(users_df.install_date < REPORT_START).sum():,})")

    # ---- marketing spend (platform-reported, includes users without consent)
    tmp = pd.DataFrame({"install_date": users_df.install_date, "country_code": users_df.country_code,
                        "channel": true_ch})
    tmp = tmp[(tmp.channel != "Organic") & (tmp.install_date >= REPORT_START) & (tmp.install_date <= EXPORT_END)]
    inst = tmp.groupby(["install_date", "country_code", "channel"]).size().rename("n").reset_index()
    rows = []
    for r in inst.itertuples():
        ch = CH[r.channel]
        d = r.install_date
        rep_inst = max(0, int(round(r.n * rng.normal(1.0, 0.06))))
        cpi = ch["cpi"] * cinfo[r.country_code]["cpi_mult"] * (1.3 if d.month in (11, 12) else 1.0)
        spend = rep_inst * cpi * rng.lognormal(0, 0.12)
        clicks = int(round(rep_inst / ch["cvr"] * rng.lognormal(0, 0.1)))
        impr = int(round(clicks / ch["ctr"] * rng.lognormal(0, 0.1)))
        rows.append(dict(date=d, country_code=r.country_code, channel=r.channel,
                         campaign=campaign_for(r.channel, d), impressions=impr, clicks=clicks,
                         installs_reported=rep_inst, spend_eur=round(spend, 2)))
    spend_df = pd.DataFrame(rows)

    # ---- dimensions
    countries_df = COUNTRIES[["country_code", "country_name", "currency", "fx_per_eur"]].copy()
    countries_df["free_shipping_threshold_local"] = (FREE_SHIP_EUR * countries_df.fx_per_eur).round(0)
    countries_df["mothers_day_2025"] = [mothers_day(c, 2025) for c in countries_df.country_code]
    countries_df["mothers_day_2026"] = [mothers_day(c, 2026) for c in countries_df.country_code]
    countries_df["bnpl_available"] = countries_df.country_code.isin(["DE", "NL", "SE"])
    cats_df = pd.DataFrame([dict(category_id=c, category_name=f"Category {c}", has_shades=s,
                                 repurchase_cycle_days=cy, is_gift_category=(c == 8))
                            for c, s, cy, _, _ in CATEGORIES])
    products_df = products.drop(columns=["popularity"])

    # ---- renumber ids chronologically (as a real system would issue them)
    users_df = users_df.sort_values("install_ts").reset_index(drop=True)
    umap = pd.Series(np.arange(1, len(users_df) + 1), index=users_df.user_id.values)
    users_df["user_id"] = umap.values
    sessions_df = sessions_df.sort_values("session_start").reset_index(drop=True)
    smap = pd.Series(np.arange(1, len(sessions_df) + 1), index=sessions_df.session_id.values)
    sessions_df["session_id"] = smap.values
    sessions_df["user_id"] = umap.loc[sessions_df.user_id].values
    orders_df = orders_df.sort_values("order_ts").reset_index(drop=True)
    omap = pd.Series(np.arange(1, len(orders_df) + 1), index=orders_df.order_id.values)
    orders_df["order_id"] = omap.values
    orders_df["user_id"] = umap.loc[orders_df.user_id].values
    orders_df["session_id"] = smap.loc[orders_df.session_id].values
    items_df = items_df.copy()
    items_df["order_id"] = omap.loc[items_df.order_id].values
    items_df = items_df.sort_values(["order_id", "product_id"]).reset_index(drop=True)
    ab_df = ab_df[ab_df.user_id.isin(umap.index)].copy()
    ab_df["user_id"] = umap.loc[ab_df.user_id].values
    ab_df = ab_df.sort_values("assigned_ts").reset_index(drop=True)
    events_df = events_df.copy()
    events_df["session_id"] = smap.loc[events_df.session_id].values
    events_df["user_id"] = umap.loc[events_df.user_id].values
    has_o = events_df.order_id.notna()
    events_df.loc[has_o, "order_id"] = omap.loc[events_df.order_id[has_o].astype(int)].values
    events_df["event_ts"] = events_df.event_ts.dt.floor("s")
    events_df = events_df.sort_values(["event_ts", "session_id"], kind="stable").reset_index(drop=True)
    events_df["event_id"] = np.arange(1, len(events_df) + 1)
    for c in ("event_id", "session_id", "user_id"):
        events_df[c] = events_df[c].astype("int32")
    events_df["event_name"] = events_df.event_name.astype("category")
    events_df["ab_variant"] = events_df.ab_variant.astype("category")
    events_df["payment_method"] = events_df.payment_method.astype("category")

    tables = dict(dim_country=countries_df, dim_category=cats_df, dim_product=products_df,
                  users=users_df, sessions=sessions_df, events=events_df, orders=orders_df,
                  order_items=items_df, marketing_spend=spend_df, ab_assignments=ab_df)
    import pyarrow as pa
    import pyarrow.parquet as pq
    for name, df in tables.items():
        path = os.path.join(out, f"{name}.parquet")
        if name == "events":
            tbl = pa.Table.from_pandas(df, preserve_index=False)
            tbl = tbl.set_column(tbl.schema.get_field_index("event_ts"), "event_ts",
                                 tbl["event_ts"].cast(pa.timestamp("s")))
            delta = ["event_id", "session_id", "user_id", "event_ts"]
            pq.write_table(tbl, path, compression="zstd", compression_level=9,
                           use_dictionary=[c for c in tbl.column_names if c not in delta],
                           column_encoding={c: "DELTA_BINARY_PACKED" for c in delta},
                           row_group_size=500_000)
        else:
            df.to_parquet(path, index=False, compression="zstd")
        print(f"{name:16s} {len(df):>10,} rows")
    return tables


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--users", type=int, default=72000)
    ap.add_argument("--seed", type=int, default=34)
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "data"))
    a = ap.parse_args()
    generate(a.users, a.seed, a.out)
