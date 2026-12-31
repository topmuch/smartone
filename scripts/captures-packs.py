"""Captures d'écran — Créateur de packs personnalisés (SmartOne).
1. Écran SuperAdmin « Packs » : liste regroupée par produit (prix, usage, état)
2. Création de « Résidence Premium Plus » par duplication de Résidence Premium
   (éditeur ouvert : nom renommé + Sécurité avancée et Assistant IA cochés)
3. Écran Modules, Résidence Les Almadies : aperçu de différence avant
   application du pack (vert = activés, rouge = désactivés, gris = inchangés)
Usage : python3 scripts/captures-packs.py
"""
import asyncio
import json
import urllib.request
from pathlib import Path

from playwright.async_api import async_playwright

BASE = "http://localhost:3000"
OUT = Path("/home/z/my-project/download")
OUT.mkdir(exist_ok=True)


async def login_cookie(email: str, password: str) -> str:
    req = urllib.request.Request(
        f"{BASE}/api/auth/login",
        data=json.dumps({"email": email, "password": password}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req) as r:
        sc = r.headers.get("Set-Cookie", "")
        return sc.split(";")[0].split("=", 1)[1]


async def api_call(cookie: str, path: str, body=None):
    if body is None:
        req = urllib.request.Request(f"{BASE}{path}", headers={"Cookie": f"smartone_session={cookie}"})
    else:
        req = urllib.request.Request(
            f"{BASE}{path}",
            data=json.dumps(body).encode("utf-8"),
            headers={"Cookie": f"smartone_session={cookie}", "Content-Type": "application/json"},
            method="POST",
        )
    try:
        with urllib.request.urlopen(req) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return {"_status": e.code, "_error": e.read().decode()[:300]}


async def main():
    admin = await login_cookie("admin@smartone.pro", "Admin2026!")

    orgs = (await api_call(admin, "/api/superadmin/modules?orgs=1"))["orgs"]
    almadies = next(o for o in orgs if o["name"] == "Résidence Les Almadies")
    org_key = almadies["orgKey"]
    print("Organisation :", almadies["name"], "→", org_key)

    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        context = await browser.new_context(
            viewport={"width": 1440, "height": 1000},
            device_scale_factor=2,
        )
        await context.add_cookies(
            [{"name": "smartone_session", "value": admin, "url": BASE}]
        )
        page = await context.new_page()

        # ── Capture 1 : écran Packs, liste regroupée par produit ──
        await page.goto(f"{BASE}/superadmin/packs", wait_until="networkidle")
        await page.wait_for_timeout(800)
        await page.screenshot(path=str(OUT / "packs-1-liste.png"), full_page=True)
        print("Capture 1 : packs-1-liste.png")

        # ── Capture 2 : duplication de Résidence Premium → Résidence Premium Plus ──
        # Viewport haut : le dialog de l'éditeur dépasse 90vh, on veut tout voir.
        await page.set_viewport_size({"width": 1440, "height": 1900})
        premium_card = page.locator("div.rounded-xl.border", has_text="Pack Résidence Premium").last
        await premium_card.get_by_role("button", name="Dupliquer").click()
        await page.wait_for_timeout(600)
        await page.fill("#pack-name", "Résidence Premium Plus")
        await page.fill("#pack-desc", "Premium + Sécurité avancée et Assistant IA — la résidence entièrement connectée.")
        for label in ["Sécurité avancée", "Assistant IA"]:
            row = page.locator("div.px-3\\.5.py-2\\.5", has_text=label).first
            await row.get_by_role("switch").click()
            await page.wait_for_timeout(250)
        await page.screenshot(path=str(OUT / "packs-2-duplication-premium-plus.png"))
        print("Capture 2 : packs-2-duplication-premium-plus.png")
        await page.get_by_role("button", name="Enregistrer le pack").click()
        await page.wait_for_timeout(1200)
        await page.set_viewport_size({"width": 1440, "height": 1000})

        # ── Capture 3 : aperçu de différence avant application à Les Almadies ──
        # Conciergerie (dans le pack) désactivée → apparaîtra en VERT (le pack
        # la réactivera) ; Locations et Cours à domicile, actifs mais hors pack,
        # apparaîtront en ROUGE ; le reste inchangé en GRIS.
        await api_call(admin, "/api/superadmin/modules", {
            "orgKey": org_key, "action": "toggle", "moduleKey": "conciergerie", "enabled": False,
        })
        await page.goto(f"{BASE}/superadmin/modules", wait_until="networkidle")
        await page.wait_for_timeout(1000)
        plus_card = page.locator("div.rounded-xl.border", has_text="Résidence Premium Plus").last
        await plus_card.get_by_role("button", name="Appliquer le pack").click()
        await page.wait_for_timeout(700)
        await page.screenshot(path=str(OUT / "packs-3-apercu-diff-almadies.png"))
        print("Capture 3 : packs-3-apercu-diff-almadies.png")

        await browser.close()


asyncio.run(main())
