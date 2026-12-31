# Captures d'écran du flux vigile (bloc 2) — fausse caméra + session vigile.
# Usage : python3 scripts/captures-vigile.py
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


def api(path, body, cookie_key="vigileCookie", method="POST"):
    """Appel API avec cookie de session."""
    import urllib.request

    req = urllib.request.Request(
        f"{BASE}{path}",
        data=json.dumps(body).encode(),
        method=method,
        headers={"Content-Type": "application/json", "Cookie": f"smartone_session={S[cookie_key]}"},
    )
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())


def horaires(**kw):
    api("/api/school/horaires", {"orgId": S["orgId"], **kw}, cookie_key="directeurCookie", method="PATCH")


# ── État de départ déterministe : A et B « absents » (aucun scan ENTRY/EXIT),
# cantine de A déjà servie (pour « déjà scanné »), abonnement mensuel B,
# horaires tolérants. Les scans CANTINE/BUS du jour sont conservés.
con = sqlite3.connect("/home/z/my-project/db/custom.db", timeout=10)
con.execute("DELETE FROM scans WHERE organisationId=? AND direction IN ('ENTRY','EXIT')", (S["orgId"],))
con.execute("DELETE FROM abonnements_cantine WHERE eleveId=?", (S["eleveBId"],))
con.commit()
con.close()

horaires(debutClasse="21:00", finClasse="23:30", toleranceRetardMin=120)
api("/api/school/cantine", {"orgId": S["orgId"], "eleveId": S["eleveBId"], "type": "MENSUEL", "mois": time.strftime("%Y-%m")}, cookie_key="directeurCookie")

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
    page.wait_for_timeout(5000)

    # S0 — poste de vigile : caméra auto, détection auto, mode secours
    page.screenshot(path=str(OUT / "0-poste-vigile.png"))

    def scan(code):
        page.fill("input[aria-label*='Code carte']", code)
        page.click("button:has-text('Vérifier')")

    def wait_result(text, timeout=8000):
        page.wait_for_selector(f"text={text}", timeout=timeout)

    # S1 — ENTRÉE À L'HEURE (vert) + preuve alerte parent
    scan(S["eleveACode"])
    wait_result("À l'heure")
    page.screenshot(path=str(OUT / "1-entree-a-lheure.png"))
    page.wait_for_timeout(2600)  # retour caméra automatique

    # S2 — ENTRÉE EN RETARD (jaune/orange)
    horaires(debutClasse="21:00", finClasse="23:30", toleranceRetardMin=5)
    scan(S["eleveBCode"])
    wait_result("En retard de")
    page.screenshot(path=str(OUT / "2-entree-en-retard.png"))
    page.wait_for_timeout(2600)

    # S3 — ENTRÉE HORS HORAIRE (orange) : fermeture 21h00 < maintenant
    horaires(debutClasse="21:00", finClasse="21:00", toleranceRetardMin=120)
    scan(S["eleveBCode"])  # sortie autonome
    page.wait_for_timeout(2600)
    scan(S["eleveBCode"])  # ré-entrée hors horaire
    wait_result("hors horaire")
    page.screenshot(path=str(OUT / "3-entree-hors-horaire.png"))
    page.wait_for_timeout(2600)
    horaires(debutClasse="21:00", finClasse="23:30", toleranceRetardMin=120)

    # S4 — ATTENTE DU TUTEUR (écran résultat, photos + boutons)
    scan(S["eleveACode"])  # entrée
    page.wait_for_timeout(2600)
    scan(S["eleveACode"])  # sortie → attente
    wait_result("Attente du tuteur")
    page.screenshot(path=str(OUT / "4-attente-tuteur.png"))
    page.wait_for_timeout(3600)  # auto-fermeture → bannière d'attente

    # S4b — bannière d'attente persistante (photos, refuser, annuler, 5 min)
    page.screenshot(path=str(OUT / "4b-attente-banniere.png"), full_page=True)

    # S5 — SORTIE CONFIRMÉE via QR TUT- (photo du tuteur + preuve parents)
    scan(f"TUT-{S['tuteurMamanId']}")
    wait_result("Sortie confirmée")
    page.screenshot(path=str(OUT / "5-sortie-confirmee.png"))
    page.wait_for_timeout(2600)

    # S6 — CANTINE : déjà scanné puis repas validé (solde)
    page.click("button:has-text('Cantine')")
    scan(S["eleveACode"])
    wait_result("Déjà scanné aujourd'hui")
    page.screenshot(path=str(OUT / "6-cantine-deja-scanne.png"))
    page.click("button:has-text('Nouveau scan')")  # un refus reste ouvert — retour manuel
    page.wait_for_timeout(400)
    scan(S["eleveBCode"])
    wait_result("Repas validé")
    page.screenshot(path=str(OUT / "6b-cantine-repas-valide.png"))
    page.wait_for_timeout(2600)

    # S7 — BUS : montée détectée automatiquement
    page.click("button:has-text('Bus')")
    page.wait_for_timeout(800)
    scan(S["eleveACode"])
    wait_result("Montée bus")
    page.screenshot(path=str(OUT / "7-bus-montee.png"))
    page.wait_for_timeout(2600)

    # S8 — REFUS DE SORTIE : bannière → bouton rouge → confirmation
    page.click("button:has-text('Entrée / Sortie')")
    scan(S["eleveACode"])  # entrée (A est sorti à S5)
    page.wait_for_timeout(2600)
    scan(S["eleveACode"])  # attente
    page.wait_for_timeout(3600)
    page.click("button:has-text('Personne non autorisée — Refuser la sortie')")
    page.wait_for_selector("text=Personne non autorisée ?")
    page.screenshot(path=str(OUT / "8-refus-sortie-dialog.png"))
    page.click("button:has-text('Refuser la sortie et alerter')")
    wait_result("Alerte")
    page.screenshot(path=str(OUT / "8b-refus-sortie-alerte.png"))
    page.click("button:has-text('Nouveau scan')")

    browser.close()

print("Captures écrites dans", OUT)
for f in sorted(OUT.glob("*.png")):
    print(" -", f.name, f.stat().st_size // 1024, "Ko")
