"""Captures d'écran — correction complète Smart Cité (21 points).
1. Accueil avec « Ma maison en direct » remplie par des scans réels
2. Invitation active avec Révoquer + Prolonger (+ preuve WhatsApp)
3. Invitation utilisée avec heures réelles d'entrée/sortie
4. Mon personnel : Marème, Marie et Ndèye (photos, planning, statut du jour)
5. Guérite : scan d'un QR révoqué → refus « ❌ QR révoqué par le résident »
"""
import asyncio
import sqlite3
from pathlib import Path

from playwright.async_api import async_playwright

BASE = "http://localhost:3000"
OUT = Path("/home/z/my-project/download")
OUT.mkdir(exist_ok=True)


async def session_cookie(page, cookie_value: str):
    await page.context.add_cookies(
        [{"name": "smartone_session", "value": cookie_value, "url": BASE}]
    )


async def login_cookie(email: str, password: str) -> str:
    import urllib.request

    req = urllib.request.Request(
        f"{BASE}/api/auth/login",
        data=bytearray(
            f'{{"email":"{email}","password":"{password}"}}'.encode("utf-8")
        ),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req) as r:
        sc = r.headers.get("Set-Cookie", "")
        return sc.split(";")[0].split("=", 1)[1]


async def main():
    con = sqlite3.connect("/home/z/my-project/db/custom.db")
    revoked_qr = con.execute(
        "SELECT qrCode FROM Invitation WHERE status='REVOKED' LIMIT 1"
    ).fetchone()[0]
    con.close()
    print("QR révoqué pour la capture :", revoked_qr)

    resident_cookie = await login_cookie("resident-cite@smartone.pro", "Resident2026!")
    vigile_cookie = await login_cookie("vigile-cite@smartone.pro", "Resident2026!")

    async with async_playwright() as pw:
        browser = await pw.chromium.launch()

        # ── 1. ACCUEIL — Ma maison en direct remplie ──
        ctx = await browser.new_context(viewport={"width": 430, "height": 950}, device_scale_factor=2)
        page = await ctx.new_page()
        await session_cookie(page, resident_cookie)
        await page.goto(f"{BASE}/app", wait_until="networkidle")
        await page.wait_for_timeout(1500)
        # Forcer le rendu complet du bloc Ma maison en direct
        bloc = page.locator("text=Ma maison en direct").first
        await bloc.scroll_into_view_if_needed()
        await page.screenshot(path=OUT / "capture-1-accueil-ma-maison.png")
        print("1. accueil OK")

        # ── 2 & 3. INVITATIONS — active (Révoquer/Prolonger) + utilisée (heures réelles) ──
        await page.goto(f"{BASE}/app/invite", wait_until="networkidle")
        await page.wait_for_timeout(1200)
        await page.get_by_role("tab", name="Mes invitations").click()
        await page.wait_for_timeout(1500)
        # Carte active : Aïssatou Ba — scroll pour la capturer avec ses boutons
        carte_active = page.locator("div", has_text="Aïssatou Ba").filter(has_text="Prolonger de 1h").first
        try:
            await carte_active.scroll_into_view_if_needed(timeout=5000)
            shot = page.locator("div").filter(has_text="Aïssatou Ba").filter(has_text="Révoquer l'accès").last
            await shot.screenshot(path=OUT / "capture-2-invitation-active.png")
            print("2. invitation active OK")
        except Exception as e:
            await page.screenshot(path=OUT / "capture-2-invitation-active.png", full_page=False)
            print("2. invitation active (fallback page) OK", e)
        # Carte utilisée : Fatou Ndiaye — heures réelles d'entrée et de sortie
        carte_used = page.locator("div").filter(has_text="Fatou Ndiaye").filter(has_text="Entré à").last
        try:
            await carte_used.scroll_into_view_if_needed(timeout=5000)
            await carte_used.screenshot(path=OUT / "capture-3-invitation-utilisee.png")
            print("3. invitation utilisée OK")
        except Exception as e:
            await page.screenshot(path=OUT / "capture-3-invitation-utilisee.png")
            print("3. invitation utilisée (fallback) OK", e)
        await ctx.close()

        # ── 4. MON PERSONNEL — Marème, Marie, Ndèye ──
        ctx2 = await browser.new_context(viewport={"width": 430, "height": 950}, device_scale_factor=2)
        page2 = await ctx2.new_page()
        await session_cookie(page2, resident_cookie)
        await page2.goto(f"{BASE}/app/staff", wait_until="networkidle")
        await page2.wait_for_timeout(1500)
        await page2.screenshot(path=OUT / "capture-4-mon-personnel.png")
        print("4. mon personnel OK")
        await ctx2.close()

        # ── 5. GUÉRITE — scan du QR révoqué → refus motivé ──
        ctx3 = await browser.new_context(viewport={"width": 430, "height": 950}, device_scale_factor=2)
        page3 = await ctx3.new_page()
        await session_cookie(page3, vigile_cookie)
        await page3.goto(f"{BASE}/guard", wait_until="networkidle")
        await page3.wait_for_timeout(1200)
        champ = page3.locator("input[aria-label*='Code']").first
        await champ.fill(revoked_qr)
        await page3.get_by_role("button", name="Vérifier").click()
        await page3.wait_for_selector("text=QR révoqué par le résident", timeout=15000)
        await page3.wait_for_timeout(900)
        await page3.screenshot(path=OUT / "capture-5-scan-qr-revoque-refuse.png")
        print("5. scan refusé OK")

        await browser.close()


asyncio.run(main())
