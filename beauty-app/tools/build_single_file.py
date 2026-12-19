"""Build a single self-contained HTML file of the dashboard (opens with a double click).

Inlines the CSS, bundles the JS modules (esbuild via npx) and embeds data/dashboard.duckdb
as gzip + base64. Libraries (DuckDB-WASM, ECharts, Lato) still load from public CDNs,
so an internet connection is needed when opening the file.

Run from the repository root:  python tools/build_single_file.py [--out beauty-app-dashboard.html]
"""
import argparse
import base64
import gzip
import os
import re
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main(out):
    html = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
    css = open(os.path.join(ROOT, "assets", "styles.css"), encoding="utf-8").read()
    with tempfile.TemporaryDirectory() as tmp:
        bundle = os.path.join(tmp, "bundle.js")
        subprocess.run(["npx", "--yes", "esbuild", os.path.join(ROOT, "assets", "app.js"), "--bundle",
                        "--format=esm", "--external:https://*", f"--outfile={bundle}"], check=True)
        js = open(bundle, encoding="utf-8").read()
    db = open(os.path.join(ROOT, "data", "dashboard.duckdb"), "rb").read()
    b64 = base64.b64encode(gzip.compress(db, 9)).decode()

    html = html.replace('<link rel="stylesheet" href="assets/styles.css">', f"<style>\n{css}\n</style>")
    js = js.replace("</script", "<\\/script")
    html = re.sub(r'<script type="module" src="assets/app.js"></script>',
                  lambda m: f'<script type="application/octet-stream" id="db-embedded">{b64}</script>\n'
                            f'<script type="module">\n{js}\n</script>', html)
    html = html.replace("Downloading the dashboard database", "Unpacking the embedded database")
    with open(out, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"{out}: {os.path.getsize(out) / 1e6:.1f} MB")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(ROOT, "beauty-app-dashboard.html"))
    main(ap.parse_args().out)
