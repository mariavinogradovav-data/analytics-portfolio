"""Build data/dashboard.duckdb — the pre-joined tables the web dashboard queries.

The raw Parquet files in data/ stay the source of truth. This script joins them and
pre-aggregates events (2.7M rows) into a session-level funnel table, so the browser
downloads less and starts faster. DuckDB-WASM attaches the file without extensions.

Run:  python build_dashboard_db.py [--data ../data]
"""
import argparse
import os

import duckdb

SQL = """
CREATE TABLE dim_country AS SELECT * FROM read_parquet('{d}/dim_country.parquet');
CREATE TABLE dim_category AS SELECT * FROM read_parquet('{d}/dim_category.parquet');
CREATE TABLE dim_product AS SELECT * FROM read_parquet('{d}/dim_product.parquet');
CREATE TABLE u AS SELECT user_id, install_ts, install_date::DATE AS install_date, country_code, platform, channel, campaign, tracking_consent
  FROM read_parquet('{d}/users.parquet') ORDER BY install_date;
CREATE TABLE sess AS
  WITH f AS (
    SELECT session_id,
      bool_or(event_name='view_product') AS v, bool_or(event_name='add_to_cart') AS a,
      bool_or(event_name='begin_checkout') AS c, bool_or(event_name='add_payment_info') AS p,
      bool_or(event_name='purchase') AS b, max(ab_variant)::VARCHAR AS ab, max(payment_method)::VARCHAR AS pm,
      sum(CASE WHEN event_name='add_to_cart' THEN pr.list_price_eur ELSE 0 END)::FLOAT AS cart_eur
    FROM read_parquet('{d}/events.parquet') e LEFT JOIN dim_product pr USING(product_id) GROUP BY 1)
  SELECT s.session_id, s.user_id, s.session_start::DATE AS d, s.country_code, s.platform, u.channel, u.install_date,
         f.v, f.a, f.c, f.p, f.b, f.ab, f.pm, f.cart_eur
  FROM read_parquet('{d}/sessions.parquet') s JOIN u USING(user_id) JOIN f USING(session_id) ORDER BY d;
CREATE TABLE o AS SELECT o.order_id, o.user_id, o.order_ts, o.order_ts::DATE AS d, o.country_code, o.platform, u.channel,
       u.install_date, o.payment_method, o.promo_code, o.n_items, o.total_eur, o.net_revenue_eur,
       o.discount_local / c.fx_per_eur AS discount_eur, o.is_first_order, o.status, o.ab_variant
  FROM read_parquet('{d}/orders.parquet') o JOIN u USING(user_id) JOIN dim_country c ON c.country_code = o.country_code ORDER BY d;
CREATE TABLE oi AS SELECT i.order_id, i.product_id, p.category_id, i.quantity,
       (i.line_gross_local - i.line_discount_local) / c.fx_per_eur AS net_eur,
       o.d, o.country_code, o.platform, o.channel, o.status, o.user_id
  FROM read_parquet('{d}/order_items.parquet') i JOIN o USING(order_id) JOIN dim_country c USING(country_code)
  JOIN dim_product p USING(product_id) ORDER BY o.d;
CREATE TABLE pev AS SELECT e.event_ts::DATE AS d, e.product_id, s.country_code, s.platform, s.channel, e.ab_variant::VARCHAR AS ab,
       count(*) FILTER (WHERE e.event_name='view_product') AS views, count(*) FILTER (WHERE e.event_name='add_to_cart') AS atc
  FROM read_parquet('{d}/events.parquet') e JOIN sess s USING(session_id) WHERE e.product_id IS NOT NULL GROUP BY ALL ORDER BY 1;
CREATE TABLE sp AS SELECT date::DATE AS d, country_code, channel, campaign, impressions, clicks, installs_reported, spend_eur
  FROM read_parquet('{d}/marketing_spend.parquet') ORDER BY 1;
CREATE TABLE abu AS SELECT a.user_id, a.variant, a.assigned_ts, u.country_code, u.platform, u.channel
  FROM read_parquet('{d}/ab_assignments.parquet') a JOIN u USING(user_id);
"""

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=os.path.join(os.path.dirname(__file__), "..", "data"))
    ap.add_argument("--storage", default="v1.2.0", help="DuckDB storage version readable by DuckDB-WASM")
    a = ap.parse_args()
    d = os.path.abspath(a.data)
    out = os.path.join(d, "dashboard.duckdb")
    if os.path.exists(out):
        os.remove(out)
    con = duckdb.connect()
    con.execute(f"ATTACH '{out}' AS db (STORAGE_VERSION '{a.storage}')")
    con.execute("USE db")
    con.execute(SQL.format(d=d))
    con.execute("CHECKPOINT")
    for (t,) in con.execute("SELECT table_name FROM information_schema.tables WHERE table_catalog='db' ORDER BY 1").fetchall():
        print(f"{t:14s} {con.execute(f'SELECT count(*) FROM {t}').fetchone()[0]:>10,}")
    con.close()
    print(f"{out}: {os.path.getsize(out) / 1e6:.1f} MB")
