"""Integrity checks and planted-pattern checks for the generated data."""
import os
import sys

import duckdb

DATA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "data")
con = duckdb.connect()
for f in os.listdir(DATA):
    if f.endswith(".parquet"):
        con.execute(f"CREATE VIEW {f[:-8]} AS SELECT * FROM read_parquet('{os.path.join(DATA, f)}')")


def q(sql):
    return con.execute(sql).df()


def check(name, sql):
    n = con.execute(sql).fetchone()[0]
    print(f"[{'OK ' if n == 0 else 'ERR'}] {name}: {n}")
    return n == 0


print("=== Integrity ===")
ok = all([
    check("sessions without user", "SELECT count(*) FROM sessions s ANTI JOIN users u USING(user_id)"),
    check("events without session", "SELECT count(*) FROM events e ANTI JOIN sessions s USING(session_id)"),
    check("event user != session user", "SELECT count(*) FROM events e JOIN sessions s USING(session_id) WHERE e.user_id<>s.user_id"),
    check("orders without purchase event", "SELECT count(*) FROM orders o ANTI JOIN (SELECT order_id FROM events WHERE event_name='purchase') e USING(order_id)"),
    check("purchase events without order", "SELECT count(*) FROM events e ANTI JOIN orders o USING(order_id) WHERE e.event_name='purchase'"),
    check("orders without items", "SELECT count(*) FROM orders o ANTI JOIN order_items i USING(order_id)"),
    check("items product not in dim", "SELECT count(*) FROM order_items i ANTI JOIN dim_product p USING(product_id)"),
    check("order gross != sum(items)", "SELECT count(*) FROM orders o JOIN (SELECT order_id, sum(line_gross_local) g FROM order_items GROUP BY 1) i USING(order_id) WHERE abs(o.gross_amount_local-i.g)>0.05"),
    check("total != gross-discount+shipping", "SELECT count(*) FROM orders WHERE abs(total_local-(gross_amount_local-discount_local+shipping_fee_local))>0.05"),
    check("session before install", "SELECT count(*) FROM sessions s JOIN users u USING(user_id) WHERE s.session_start < u.install_ts - INTERVAL 1 MINUTE"),
    check("purchase sessions missing funnel steps",
          """SELECT count(*) FROM (SELECT session_id,
                 max(event_name='add_to_cart') a, max(event_name='begin_checkout') c,
                 max(event_name='add_payment_info') p, max(event_name='purchase') b
               FROM events GROUP BY 1) WHERE b AND NOT (a AND c AND p)"""),
    check("checkout before add_to_cart",
          """SELECT count(*) FROM (SELECT session_id,
                 min(CASE WHEN event_name='add_to_cart' THEN event_ts END) a,
                 min(CASE WHEN event_name='begin_checkout' THEN event_ts END) c
               FROM events GROUP BY 1) WHERE c < a"""),
    check("users with >1 first order", "SELECT count(*) FROM (SELECT user_id FROM orders WHERE is_first_order GROUP BY 1 HAVING count(*)>1)"),
    check("events after data end", "SELECT count(*) FROM events WHERE event_ts >= TIMESTAMP '2026-12-01'"),
])

print("\n=== Headline ===")
print(q("""SELECT count(DISTINCT user_id) users, (SELECT count(*) FROM sessions) sessions,
           count(*) orders, round(sum(net_revenue_eur)) revenue_eur, round(avg(total_eur),2) aov_eur,
           round(count(DISTINCT user_id)/(SELECT count(*) FROM users),3) buyer_share,
           round(count(*)/count(DISTINCT user_id),2) orders_per_buyer
           FROM orders WHERE status<>'cancelled'""").to_string(index=False))

print("\n=== Session funnel ===")
print(q("""WITH s AS (SELECT session_id, max(event_name='view_product') v, max(event_name='add_to_cart') a,
           max(event_name='begin_checkout') c, max(event_name='add_payment_info') p, max(event_name='purchase') b
           FROM events GROUP BY 1)
           SELECT count(*) sessions, round(avg(v::int),3) view, round(avg(a::int),3) cart,
           round(avg(c::int),3) checkout, round(avg(p::int),3) payment, round(avg(b::int),3) purchase FROM s""").to_string(index=False))

print("\n=== Monthly revenue (EUR) ===")
print(q("""SELECT strftime(order_ts,'%Y-%m') m, count(*) orders, round(sum(net_revenue_eur)) rev
           FROM orders WHERE status<>'cancelled' GROUP BY 1 ORDER BY 1""").T.to_string(header=False))

print("\n=== P1/P2: channels (consented users) ===")
print(q("""WITH u AS (SELECT u.user_id, u.channel,
             max(CASE WHEN s.session_start >= u.install_ts + INTERVAL 30 DAY THEN 1 ELSE 0 END) d30
           FROM users u JOIN sessions s USING(user_id)
           WHERE u.install_date <= DATE '2026-11-01' GROUP BY 1,2),
         rev AS (SELECT user_id, sum(net_revenue_eur) r FROM orders WHERE status='completed' GROUP BY 1),
         sp AS (SELECT channel, sum(spend_eur) spend, sum(installs_reported) inst FROM marketing_spend GROUP BY 1)
         SELECT u.channel, count(*) users, round(avg(d30),3) d30_ret,
           round(sum(coalesce(r,0))/count(*),2) rev_per_user, round(sp.spend/sp.inst,2) cpi
         FROM u LEFT JOIN rev USING(user_id) LEFT JOIN sp USING(channel) GROUP BY u.channel, sp.spend, sp.inst ORDER BY 1""").to_string(index=False))

print("\n=== P3: AOV by payment method (DE, NL, SE) ===")
print(q("""SELECT payment_method, count(*) n, round(avg(total_eur),2) aov FROM orders
           WHERE country_code IN ('DE','NL','SE') AND status<>'cancelled' GROUP BY 1 ORDER BY 3 DESC""").to_string(index=False))

print("\n=== P4: PL payment->purchase by week, Feb-Apr 2026 ===")
print(q("""WITH s AS (SELECT e.session_id, min(e.event_ts) t, max(event_name='add_payment_info') p, max(event_name='purchase') b
           FROM events e JOIN sessions USING(session_id) WHERE country_code='PL' GROUP BY 1)
           SELECT strftime(date_trunc('week', t),'%m-%d') wk, sum(p::int) pay, round(sum(b::int)/sum(p::int),3) pay_to_buy
           FROM s WHERE t BETWEEN '2026-02-01' AND '2026-04-30' GROUP BY 1 ORDER BY 1""").T.to_string(header=False))

print("\n=== P5: A/B view->add-to-cart by has_shades ===")
print(q("""SELECT c.has_shades, e.ab_variant,
             count(*) FILTER (WHERE event_name='view_product') views,
             round(count(*) FILTER (WHERE event_name='add_to_cart')/count(*) FILTER (WHERE event_name='view_product'),4) atc_rate
           FROM events e JOIN dim_product p USING(product_id) JOIN dim_category c USING(category_id)
           WHERE e.ab_variant IS NOT NULL GROUP BY 1,2 ORDER BY 1,2""").to_string(index=False))
print(q("""SELECT ab_variant, count(*) orders, round(avg(total_eur),2) aov,
           round(avg((status='returned')::int),4) return_rate FROM orders WHERE ab_variant IS NOT NULL GROUP BY 1 ORDER BY 1""").to_string(index=False))

print("\n=== P6: replenishment: buyers of consumables, came back within cycle+14 vs not ===")
print(q("""WITH fo AS (SELECT o.user_id, o.order_ts, max(c.repurchase_cycle_days) cyc
             FROM orders o JOIN order_items i USING(order_id) JOIN dim_product p USING(product_id)
             JOIN dim_category c USING(category_id)
             WHERE o.is_first_order AND c.repurchase_cycle_days IS NOT NULL AND o.order_ts < '2026-06-01' GROUP BY 1,2),
         nx AS (SELECT fo.user_id, fo.cyc,
             min(o.order_ts) FILTER (WHERE o.order_ts > fo.order_ts) nxt, fo.order_ts f FROM fo JOIN orders o USING(user_id) GROUP BY 1,2,4)
         SELECT CASE WHEN nxt IS NULL THEN 'never' WHEN nxt <= f + to_days((cyc+14)::INT) THEN 'within cycle+14' ELSE 'later' END grp, count(*) n
         FROM nx GROUP BY 1""").to_string(index=False))
print(q("""WITH fo AS (SELECT o.user_id, o.order_ts f, max(c.repurchase_cycle_days) cyc
             FROM orders o JOIN order_items i USING(order_id) JOIN dim_product p USING(product_id)
             JOIN dim_category c USING(category_id)
             WHERE o.is_first_order AND c.repurchase_cycle_days IS NOT NULL AND o.order_ts < '2026-06-01' GROUP BY 1,2),
         x AS (SELECT fo.user_id, max((o.order_ts > f AND o.order_ts <= f + to_days((cyc+14)::INT))::int) back_in,
                      max((o.order_ts > f + to_days((cyc+14)::INT))::int) later
               FROM fo JOIN orders o USING(user_id) GROUP BY 1)
         SELECT 'P(order later | not back by cycle+14)' m, round(avg(later::double) FILTER (WHERE back_in=0),3) v FROM x
         UNION ALL SELECT 'P(order later | back by cycle+14)', round(avg(later::double) FILTER (WHERE back_in=1),3) FROM x""").to_string(index=False))

print("\n=== P7: gift category share of revenue by month (DE vs ES) ===")
print(q("""SELECT strftime(o.order_ts,'%Y-%m') m,
           round(sum(i.line_gross_local) FILTER (WHERE p.category_id=8 AND o.country_code='DE')/sum(i.line_gross_local) FILTER (WHERE o.country_code='DE'),3) de,
           round(sum(i.line_gross_local) FILTER (WHERE p.category_id=8 AND o.country_code='ES')/sum(i.line_gross_local) FILTER (WHERE o.country_code='ES'),3) es
           FROM orders o JOIN order_items i USING(order_id) JOIN dim_product p USING(product_id)
           WHERE o.order_ts >= '2026-01-01' GROUP BY 1 ORDER BY 1""").T.to_string(header=False))

print("\n=== P8: Black Friday cohort vs others (installed Nov) ===")
print(q("""WITH b AS (SELECT u.user_id, (u.install_date IN ('2025-11-27','2025-11-28','2025-11-29','2025-11-30','2025-12-01')) bf
             FROM users u WHERE u.install_date BETWEEN '2025-10-01' AND '2025-12-15'),
         o AS (SELECT user_id, count(*) n FROM orders WHERE status<>'cancelled' GROUP BY 1)
         SELECT bf, count(*) users, round(avg((coalesce(n,0)>=1)::int),3) buyer_rate,
           round(avg((coalesce(n,0)>=2)::int)/avg((coalesce(n,0)>=1)::int),3) repeat_rate_among_buyers
         FROM b LEFT JOIN o USING(user_id) GROUP BY 1""").to_string(index=False))

print("\n=== P9: checkout rate by cart value band (EUR) ===")
print(q("""WITH s AS (SELECT e.session_id, sum(p.list_price_eur) cart, max(e2.c) co FROM events e
             JOIN dim_product p USING(product_id)
             JOIN (SELECT session_id, max(event_name='begin_checkout') c FROM events GROUP BY 1) e2 USING(session_id)
             WHERE e.event_name='add_to_cart' GROUP BY 1)
           SELECT CASE WHEN cart<10 THEN '<10' WHEN cart<18 THEN '10-18' WHEN cart<25 THEN '18-25' WHEN cart<35 THEN '25-35' ELSE '35+' END band,
             count(*) carts, round(avg(co::int),3) checkout_rate FROM s GROUP BY 1 ORDER BY min(cart)""").to_string(index=False))

print("\n=== P10: consent / attribution ===")
print(q("""SELECT platform, round(avg(tracking_consent::int),3) consent FROM users GROUP BY 1""").to_string(index=False))
print(q("""SELECT (SELECT sum(installs_reported) FROM marketing_spend) platform_reported_paid,
           (SELECT count(*) FROM users WHERE channel NOT IN ('Organic','Unattributed')) app_attributed_paid,
           (SELECT count(*) FROM users WHERE channel='Unattributed') unattributed""").to_string(index=False))

print("\nPayment mix by country:")
print(q("""SELECT country_code, payment_method, round(count(*)/sum(count(*)) OVER (PARTITION BY country_code),3) sh
           FROM orders GROUP BY 1,2 ORDER BY 1,3 DESC""").pivot(index='country_code', columns='payment_method', values='sh').fillna(0).to_string())
print("\nALL INTEGRITY CHECKS PASSED" if ok else "\nINTEGRITY ERRORS FOUND")
