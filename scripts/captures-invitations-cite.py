# ─────────────────────────────────────────────────────────────
# Captures — Invitations Smart Cité (bloc 17 points)
# 1. Invitation créée + message WhatsApp reçu par le visiteur
# 2. Mes invitations : lot nominatif avec compteur d'arrivés + 4 états
# 3. Accueil : Ma maison en direct (statuts réels) + badges non lus
# 4. Vigile : scan du QR révoqué → « ❌ QR révoqué par le résident »
# Usage : python3 scripts/captures-invitations-cite.py
# ─────────────────────────────────────────────────────────────
import json
import sqlite3
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = "http://localhost:3000"
OUT = Path("/home/z/my-project/download/captures-invitations")
OUT.mkdir(parents=True, exist_ok=True)
DB = "/home/z/my-project/db/custom.db"
MDP = "Resident2026!"


def login(email: str, password: str) -> str:
    body = json.dumps({"email": email, "password": password}).encode()
    req = urllib.request.Request(f"{BASE}/api/auth/login", data=body, method="POST",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req) as r:
        cookie = r.headers.get("Set-Cookie", "")
        for part in cookie.split(","):
            if "smartone_session=" in part:
                return part.split(";")[0].split("=", 1)[1]
    raise RuntimeError(f"login échoué pour {email}")


def qr_code_de(guest_name: str) -> str:
    con = sqlite3.connect(DB, timeout=10)
    row = con.execute("SELECT qrCode FROM invitation WHERE guestName=? ORDER BY createdAt DESC LIMIT 1", (guest_name,)).fetchone()
    con.close()
    if not row:
        raise RuntimeError(f"invitation introuvable : {guest_name} — lancez scripts/seed-invitations-demo.ts")
    return row[0]


resident_token = login("resident-cite@smartone.pro", MDP)
guard_token = login("vigile-cite@smartone.pro", MDP)
qr_revoque = qr_code_de("Omar Sy")
print(f"QR révoqué pour le test vigile : {qr_revoque}")

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="fr-FR")

    def add_cookie(token: str) -> None:
        ctx.add_cookies([{"name": "smartone_session", "value": token, "domain": "localhost", "path": "/"}])

    # ── 1. Invitation créée + message WhatsApp au visiteur ──────────
    add_cookie(resident_token)
    page = ctx.new_page()
    page.goto(f"{BASE}/app/invite", wait_until="networkidle")
    page.get_by_role("tab", name="Inviter").click()
    page.fill("#invite-name", "Aminata Sow")
    page.fill("#invite-phone", "77 888 99 00")
    page.fill("#invite-plate", "DK-9999-ZZ")
    page.fill("#invite-persons", "2")
    page.get_by_label("Accès véhicule").click()
    page.fill("#invite-note", "Cousine de Moussa — première visite")
    page.get_by_role("button", name="Créer le QR d'accès + WhatsApp").click()
    page.get_by_text("Invitation créée").wait_for(timeout=30000)
    time.sleep(0.4)
    page.screenshot(path=str(OUT / "01-invitation-creee-message-whatsapp.png"))
    print("OK 01 — invitation créée + message WhatsApp capturés")
    page.keyboard.press("Escape")
    page.close()

    # ── 2. Mes invitations : lot nominatif + 4 états ────────────────
    page = ctx.new_page()
    page.goto(f"{BASE}/app/invite", wait_until="networkidle")
    page.get_by_role("tab", name="Mes invitations").click()
    page.get_by_text("invités arrivés").first.wait_for(timeout=30000)
    time.sleep(0.6)
    page.screenshot(path=str(OUT / "02-mes-invitations-etats.png"), full_page=True)
    print("OK 02 — Mes invitations (lot + états) capturées")
    page.close()

    # ── 3. Accueil : Ma maison en direct + badges non lus ───────────
    page = ctx.new_page()
    page.goto(f"{BASE}/app", wait_until="networkidle")
    page.get_by_text("Ma maison en direct").wait_for(timeout=30000)
    time.sleep(0.5)
    page.screenshot(path=str(OUT / "03-accueil-ma-maison-en-direct.png"), full_page=True)
    print("OK 03 — accueil résident capturé")
    page.close()

    # ── 4. Vigile : QR révoqué scanné ────────────────────────────────
    ctx.clear_cookies()
    add_cookie(guard_token)
    page = ctx.new_page()
    page.goto(f"{BASE}/guard", wait_until="networkidle")
    page.fill("input[aria-label*='invitation']", qr_revoque)
    page.get_by_role("button", name="Vérifier").click()
    page.get_by_text("QR révoqué par le résident").wait_for(timeout=30000)
    time.sleep(0.4)
    page.screenshot(path=str(OUT / "04-vigile-qr-revoque.png"))
    print("OK 04 — écran vigile « QR révoqué » capturé")
    page.close()

    browser.close()

print("Captures terminées :", OUT)
