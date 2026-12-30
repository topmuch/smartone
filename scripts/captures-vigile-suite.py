# Captures complémentaires (bloc 2) : téléphone masqué (pt 12), rappel 5 min
# (pt 11), sortie annulée (pt 10).
import json
import sqlite3
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = "http://localhost:3000"
S = json.loads(Path("/tmp/vigile-test.json").read_text())
OUT = Path("/home/z/my-project/download/captures-vigile")
OUT.mkdir(parents=True, exist_ok=True)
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

    # Entrée puis attente du tuteur
    scan(S["eleveACode"])
    page.wait_for_timeout(2700)
    scan(S["eleveACode"])
    page.wait_for_timeout(3800)  # auto-fermeture du résultat → bannière

    # PT 12 — dialog de remise : téléphone MASQUÉ
    page.click("button[aria-label='Valider la remise à Astou Diop']")
    page.wait_for_selector("text=Valider la remise de Awa Diop")
    page.screenshot(path=str(OUT / "9-remise-telephone-masque.png"))
    page.click("button:text-is('Annuler')")  # ferme le dialog (pas la sortie)
    page.wait_for_timeout(600)

    # PT 11 — rappel visuel après 5 minutes d'attente
    page.wait_for_timeout(305_000)
    page.screenshot(path=str(OUT / "9b-attente-5min.png"))

    # PT 10 — « Annuler la sortie » → élève reste présent
    page.click("button:has-text('Annuler la sortie')")
    page.wait_for_selector("text=Sortie annulée")
    page.screenshot(path=str(OUT / "9c-sortie-annulee.png"))

    browser.close()

print("Captures complémentaires écrites.")
for f in sorted(OUT.glob("9*.png")):
    print(" -", f.name, f.stat().st_size // 1024, "Ko")
