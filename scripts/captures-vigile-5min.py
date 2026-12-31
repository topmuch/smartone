# Capture du rappel « En attente depuis 5 min » (pt 11) — attente réelle 5 min.
import json
import sqlite3
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = "http://localhost:3000"
S = json.loads(Path("/tmp/vigile-test.json").read_text())
OUT = Path("/home/z/my-project/download/captures-vigile")
COOKIE = {"name": "smartone_session", "value": S["vigileCookie"], "domain": "localhost", "path": "/"}

con = sqlite3.connect("/home/z/my-project/db/custom.db", timeout=10)
con.execute("DELETE FROM scans WHERE organisationId=? AND direction IN ('ENTRY','EXIT')", (S["orgId"],))
con.commit()
con.close()

with sync_playwright() as p:
    browser = p.chromium.launch(
        args=[
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            "--autoplay-policy=no-user-gesture-required",
        ]
    )
    ctx = browser.new_context(viewport={"width": 430, "height": 932}, locale="fr-FR")
    ctx.add_cookies([COOKIE])
    page = ctx.new_page()
    page.goto(f"{BASE}/school/vigile")
    page.wait_for_timeout(4500)

    def scan(code):
        page.fill("input[aria-label*='Code carte']", code)
        page.click("button:has-text('Vérifier')")

    scan(S["eleveACode"])
    page.wait_for_timeout(2700)
    scan(S["eleveACode"])
    page.wait_for_timeout(3800)  # bannière d'attente

    # PT 11 — attente réelle de 5 minutes 30 puis capture pleine page
    page.wait_for_timeout(330_000)
    page.screenshot(path=str(OUT / "9b-attente-5min.png"), full_page=True)

    browser.close()

print("Capture 5 min écrite.")
