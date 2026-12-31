"""Captures d'écran — Modules activables par organisation (SmartOne).
1. Écran SuperAdmin « Modules » pour la Résidence Les Almadies (Marketplace désactivée)
2. Accueil résident SANS Marketplace (module désactivé)
3. Le même accueil APRÈS activation de la Marketplace par le SuperAdmin
Usage : python3 scripts/captures-modules.py
"""
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright

BASE = "http://localhost:3000"
OUT = Path("/home/z/my-project/download")
OUT.mkdir(exist_ok=True)


async def login_cookie(email: str, password: str) -> str:
    import urllib.request

    req = urllib.request.Request(
        f"{BASE}/api/auth/login",
        data=bytearray(f'{{"email":"{email}","password":"{password}"}}'.encode("utf-8")),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req) as r:
        sc = r.headers.get("Set-Cookie", "")
        return sc.split(";")[0].split("=", 1)[1]


async def api_call(cookie: str, path: str, body=None):
    import json
    import urllib.request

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
    resident = await login_cookie("resident@smartone.pro", "Resident2026!")

    orgs = (await api_call(admin, "/api/superadmin/modules?orgs=1"))["orgs"]
    almadies = next(o for o in orgs if o["name"] == "Résidence Les Almadies")
    org_key = almadies["orgKey"]
    print("Organisation :", almadies["name"], "→", org_key)

    # État initial du scénario : Marketplace DÉSACTIVÉE (capture 1 et 2)
    await api_call(
        admin,
        "/api/superadmin/modules",
        {"orgKey": org_key, "action": "toggle", "moduleKey": "marketplace", "enabled": False},
    )
    print("Marketplace désactivée pour Les Almadies.")

    async with async_playwright() as pw:
        browser = await pw.chromium.launch()

        # ── Capture 1 : écran SuperAdmin Modules (Almadies sélectionnée) ──
        page = await browser.new_page(viewport={"width": 1440, "height": 960})
        await page.context.add_cookies([{"name": "smartone_session", "value": admin, "url": BASE}])
        await page.goto(f"{BASE}/superadmin/modules", wait_until="networkidle")
        await page.wait_for_timeout(1200)
        # Sélectionne explicitement la Résidence Les Almadies
        await page.click(f"button:has-text('Résidence Les Almadies')")
        await page.wait_for_timeout(1200)
        await page.screenshot(path=str(OUT / "modules-superadmin-almadies.png"), full_page=False)
        print("✓ Capture 1 : modules-superadmin-almadies.png")

        # ── Capture 2 : accueil résident sans Marketplace ──
        page2 = await browser.new_page(viewport={"width": 480, "height": 980})
        await page2.context.add_cookies([{"name": "smartone_session", "value": resident, "url": BASE}])
        await page2.goto(f"{BASE}/app", wait_until="networkidle")
        await page2.wait_for_timeout(1500)
        # Scrolle jusqu'à la section « Services du quartier » pour la preuve visuelle
        try:
            await page2.get_by_text("Services du quartier").scroll_into_view_if_needed()
        except Exception:
            pass
        await page2.wait_for_timeout(400)
        await page2.screenshot(path=str(OUT / "modules-accueil-sans-marketplace.png"), full_page=False)
        print("✓ Capture 2 : modules-accueil-sans-marketplace.png")

        # ── Activation de la Marketplace par le SuperAdmin (via l'écran Modules) ──
        await page.bring_to_front()
        # Clique l'interrupteur du module Marketplace (libellé accessible précis)
        tile = page.get_by_role("switch", name="Activer ou désactiver Marketplace")
        await tile.click()
        await page.wait_for_timeout(1400)
        await page.screenshot(path=str(OUT / "modules-superadmin-almadies-reactivee.png"))
        print("✓ Bonus : modules-superadmin-almadies-reactivee.png")

        # ── Capture 3 : le même accueil APRÈS activation ──
        await page2.bring_to_front()
        await page2.goto(f"{BASE}/app", wait_until="networkidle")
        await page2.wait_for_timeout(1500)
        try:
            await page2.get_by_text("Services du quartier").scroll_into_view_if_needed()
        except Exception:
            pass
        await page2.wait_for_timeout(400)
        await page2.screenshot(path=str(OUT / "modules-accueil-avec-marketplace.png"), full_page=False)
        print("✓ Capture 3 : modules-accueil-avec-marketplace.png")

        await browser.close()


asyncio.run(main())
