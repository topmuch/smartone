# ─────────────────────────────────────────────────────────────
# Captures d'écran — Horaires d'ouverture boutique (Smart Business)
# 1. Scan employé hors horaires → écran « Boutique fermée » (refus)
# 2. Paramètres patron → éditeur d'horaires jour par jour
# 3. Dashboard patron → carte boutique avec horaire du jour
# Usage : python3 scripts/captures-horaires-boutique.py
# ─────────────────────────────────────────────────────────────
import json
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = "http://localhost:3000"
OUT = Path("/home/z/my-project/download/captures-horaires-boutique")
OUT.mkdir(parents=True, exist_ok=True)
DB = "/home/z/my-project/db/custom.db"

EMAIL_PATRON, MDP_PATRON = "patron@smartone.pro", "Patron2026!"
EMAIL_EMPLOYE, MDP_EMPLOYE = "employe@smartone.pro", "Employe2026!"
BOUTIQUE_LAT, BOUTIQUE_LNG = 14.74125, -17.51257


def login(email: str, password: str) -> str:
    body = json.dumps({"email": email, "password": password}).encode()
    req = urllib.request.Request(
        f"{BASE}/api/auth/login", data=body, method="POST",
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req) as r:
        cookie = r.headers.get("Set-Cookie", "")
        for part in cookie.split(","):
            if "smartone_session=" in part:
                return part.split(";")[0].split("=", 1)[1]
    raise RuntimeError(f"login échoué pour {email}")


def api(path: str, body: dict, token: str, method: str = "POST") -> dict:
    req = urllib.request.Request(
        f"{BASE}{path}", data=json.dumps(body).encode(), method=method,
        headers={"Content-Type": "application/json", "Cookie": f"smartone_session={token}"},
    )
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())


def get_boutique_id() -> str:
    import sqlite3
    con = sqlite3.connect(DB, timeout=10)
    row = con.execute("SELECT id FROM unites WHERE type='BOUTIQUE'").fetchone()
    con.close()
    if not row:
        raise RuntimeError("Boutique démo introuvable — lancez scripts/seed-business-demo.ts")
    return row[0]


def get_org_id(_token: str) -> str:
    import sqlite3
    con = sqlite3.connect(DB, timeout=10)
    row = con.execute("SELECT id FROM organisations WHERE type='BUSINESS'").fetchone()
    con.close()
    if not row:
        raise RuntimeError("Organisation démo introuvable — lancez scripts/seed-business-demo.ts")
    return row[0]


def semaine(open_h: int, close_h: int) -> dict:
    return {str(js): {"openHour": open_h, "closeHour": close_h} for js in range(1, 8)}


patron_token = login(EMAIL_PATRON, MDP_PATRON)
employe_token = login(EMAIL_EMPLOYE, MDP_EMPLOYE)
boutique_id = get_boutique_id()
print(f"Boutique démo : {boutique_id}")

now_h = time.gmtime().tm_hour  # Dakar = UTC
open_h, close_h = now_h + 2, now_h + 3
refus_possible = close_h <= 24

with sync_playwright() as p:
    browser = p.chromium.launch(
        args=[
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
        ]
    )
    ctx = browser.new_context(
        viewport={"width": 390, "height": 844},
        device_scale_factor=2,
        permissions=["camera", "geolocation"],
        geolocation={"latitude": BOUTIQUE_LAT, "longitude": BOUTIQUE_LNG, "accuracy": 10},
        locale="fr-FR",
    )

    def add_cookie(token: str) -> None:
        ctx.add_cookies([{"name": "smartone_session", "value": token, "domain": "localhost", "path": "/"}])

    # ── 1. Écran employé « Boutique fermée » (hors horaires) ─────────
    if refus_possible:
        org_id = get_org_id(patron_token)
        api(
            f"/api/business/boutiques?orgId={org_id}",
            {"id": boutique_id, "horaireParJour": semaine(open_h, close_h), "joursFermes": []},
            patron_token, method="PATCH",
        )
        add_cookie(employe_token)
        page = ctx.new_page()
        page.goto(f"{BASE}/business/pointer?u={boutique_id}", wait_until="networkidle")
        page.get_by_text("Boutique Almadies").first.wait_for(timeout=20000)
        page.get_by_role("button", name="Je pointe maintenant").click()
        page.get_by_text("Position GPS capturée").wait_for(timeout=30000)
        page.get_by_role("button", name="Prendre le selfie et pointer").click()
        page.get_by_text("Pointage refusé").wait_for(timeout=30000)
        time.sleep(0.4)
        page.screenshot(path=str(OUT / "02-scan-refuse-boutique-fermee.png"), full_page=True)
        print("OK 02 — écran « Boutique fermée » capturé")
        page.close()

    # ── 2. Paramètres patron : éditeur d'horaires ────────────────────
    org_id = get_org_id(patron_token)
    horaires_vitrine = {str(js): {"openHour": 8 if js != 6 else 9, "closeHour": 21 if js != 6 else 19} for js in range(1, 7)}
    api(
        f"/api/business/boutiques?orgId={org_id}",
        {"id": boutique_id, "horaireParJour": horaires_vitrine, "joursFermes": [7]},
        patron_token, method="PATCH",
    )
    ctx.clear_cookies()
    add_cookie(patron_token)
    page = ctx.new_page()
    page.goto(f"{BASE}/business", wait_until="networkidle")
    page.get_by_role("tab", name="Paramètres").click()
    page.locator(f"#param-boutique-{boutique_id}").wait_for(timeout=20000)
    time.sleep(0.6)
    page.locator(f"#param-boutique-{boutique_id}").screenshot(path=str(OUT / "01-parametres-horaires.png"))
    page.screenshot(path=str(OUT / "01b-parametres-page-entiere.png"), full_page=True)
    print("OK 01 — éditeur horaires Paramètres capturé")

    # ── 3. Dashboard patron : carte boutique ─────────────────────────
    page.get_by_role("tab", name="Boutiques").click()
    page.get_by_text("Pointage GPS actif").first.wait_for(timeout=20000)
    time.sleep(0.5)
    page.screenshot(path=str(OUT / "03-dashboard-boutique.png"), full_page=True)
    print("OK 03 — dashboard patron capturé")

    browser.close()

# ── Nettoyage : le refus de démonstration ne doit pas polluer le journal démo
import sqlite3
con = sqlite3.connect(DB, timeout=10)
con.execute("DELETE FROM scans WHERE uniteId=? AND reason='BOUTIQUE_FERMEE'", (boutique_id,))
con.commit()
con.close()
print("Nettoyage journal démo OK")
