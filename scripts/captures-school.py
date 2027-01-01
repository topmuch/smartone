# Captures d'écran Smart School après corrections (phase FERMETURE puis phase NORMALE).
# Usage : python3 scripts/captures-school.py [--fermeture]
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = "http://localhost:3000"
S = json.loads(Path("/tmp/school-demo.json").read_text())
FERMETURE = "--fermeture" in sys.argv
OUT = Path(f"/home/z/my-project/download/captures-school")
OUT.mkdir(parents=True, exist_ok=True)


def cookie(value):
    return {"name": "smartone_session", "value": value, "domain": "localhost", "path": "/"}


def shot(page, name, full=False):
    page.wait_for_timeout(700)
    page.screenshot(path=str(OUT / f"{name}.png"), full_page=full)
    print(f"capture: {name}.png")


def open_parent(page):
    ctx_page = page
    ctx_page.goto(f"{BASE}/school/parent", wait_until="networkidle")
    ctx_page.wait_for_timeout(1200)
    return ctx_page


with sync_playwright() as p:
    browser = p.chromium.launch()

    # ─────────── ESPACE PARENT ───────────
    ctx = browser.new_context(viewport={"width": 430, "height": 900}, device_scale_factor=2)
    ctx.add_cookies([cookie(S["parentCookie"])])
    page = ctx.new_page()
    page.goto(f"{BASE}/school/parent", wait_until="networkidle")
    page.wait_for_timeout(1500)

    if FERMETURE:
        # Bandeau « école fermée » + carte grise
        shot(page, "01-parent-dashboard-ecole-fermee", full=True)
        # Onglet Où est Fatou ? (jour fermé : bandeau + frise + hors horaires)
        page.get_by_role("tab", name="Où est Fatou ?").click()
        page.wait_for_timeout(1200)
        shot(page, "02-parent-ou-est-fatou-ferme", full=True)
    else:
        # Onglet Suivi normal
        shot(page, "10-parent-suivi-jour-normal", full=True)
        page.get_by_role("tab", name="Où est Fatou ?").click()
        page.wait_for_timeout(1200)
        shot(page, "11-parent-ou-est-fatou-frise", full=True)
        # Prévenir l'école : formulaire complet (motif, dates, vocal, photo)
        page.get_by_role("tab", name="Prévenir l'école").click()
        page.wait_for_timeout(800)
        # Ouvre le sélecteur de date « Du… au… » pour la capture
        page.get_by_role("button", name="Du… au…").click()
        page.wait_for_timeout(300)
        shot(page, "12-parent-prevenir-ecole", full=True)
        # Messagerie vocale
        page.get_by_role("tab", name="Messagerie").click()
        page.wait_for_timeout(1000)
        shot(page, "13-parent-messagerie", full=True)
    ctx.close()

    # ─────────── DASHBOARD ÉCOLE (directeur, desktop) ───────────
    ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, device_scale_factor=1.5)
    ctx.add_cookies([cookie(S["directeurCookie"])])
    page = ctx.new_page()
    page.goto(f"{BASE}/school", wait_until="networkidle")
    page.wait_for_timeout(1800)

    if FERMETURE:
        shot(page, "03-ecole-dashboard-fermee-compteurs", full=True)
        # Onglet Paramètres → Temps réel : statuts gris
        page.get_by_role("tab", name="Temps réel").click()
        page.wait_for_timeout(900)
        shot(page, "04-ecole-temps-reel-statuts-gris", full=False)
    else:
        shot(page, "20-ecole-dashboard-jour-normal", full=True)
        page.get_by_role("tab", name="Temps réel").click()
        page.wait_for_timeout(900)
        shot(page, "21-ecole-temps-reel-classes", full=False)

    # Déclarations école (vocal à écouter + justificatif photo)
    page.get_by_role("tab", name="Déclarations").click()
    page.wait_for_timeout(1200)
    shot(page, "22-ecole-declarations-vocal-photo", full=True)

    # Élèves : classes repliables + compteurs + filtre absents
    page.goto(f"{BASE}/school/eleves", wait_until="networkidle")
    page.wait_for_timeout(1500)
    shot(page, "23-ecole-eleves-classes-compteurs", full=False)
    page.get_by_role("button", name="Absents uniquement").click()
    page.wait_for_timeout(600)
    shot(page, "24-ecole-eleves-absents-seuls", full=False)

    # Horaires + calendrier (fériés, vacances de Noël, rappel Tabaski/Korité)
    page.goto(f"{BASE}/school", wait_until="networkidle")
    page.wait_for_timeout(1200)
    page.get_by_role("tab", name="Horaires").click()
    page.wait_for_timeout(1000)
    shot(page, "25-ecole-horaires", full=False)
    page.mouse.wheel(0, 1600)
    page.wait_for_timeout(500)
    shot(page, "26-ecole-calendrier-fermetures", full=False)

    # Paramètres : logo de l'école
    shot(page, "27-ecole-parametres-logo", full=False)

    # Vigile avec logo
    page.goto(f"{BASE}/school/vigile", wait_until="networkidle")
    page.wait_for_timeout(1200)
    shot(page, "28-ecole-vigile-logo", full=False)
    ctx.close()

    # ─────────── CARTE PUBLIQUE (filigrane) ───────────
    ctx = browser.new_context(viewport={"width": 430, "height": 900}, device_scale_factor=2)
    page = ctx.new_page()
    import sqlite3
    con = sqlite3.connect("/home/z/my-project/db/custom.db", timeout=10)
    code = con.execute(
        "SELECT carteCode FROM eleves WHERE organisationId=? ORDER BY firstName='Fatou' DESC LIMIT 1",
        (S["orgId"],),
    ).fetchone()[0]
    con.close()
    page.goto(f"{BASE}/e/{code}?heure=10:00", wait_until="networkidle")
    page.wait_for_timeout(1200)
    shot(page, "29-carte-publique-filigrane", full=True)
    ctx.close()

    browser.close()
print("Terminé —", OUT)
