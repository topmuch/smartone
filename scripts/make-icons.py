#!/usr/bin/env python3
"""Génère les icônes PNG PWA de SmartOne (marque : bouclier émeraude + QR stylisé),
d'après la géométrie exacte du composant React SmartOneLogo (viewBox 40x40).
Sortie : public/icons/icon-192.png, icon-512.png, icon-512-maskable.png
"""
import cairosvg
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
os.makedirs(OUT, exist_ok=True)

# Couleurs Tailwind utilisées par SmartOneLogo
EMERALD_800 = "#065f46"   # fond du carré
EMERALD_900 = "#064e3b"   # modules QR
AMBER_50 = "#fef3c7"      # bouclier
AMBER_600 = "#d97706"     # points data du QR

# Bouclier (viewBox 40) : M20 6.5 c4.8 2.4 9 3.4 12 3.6 v9.4 c0 7.2 -5.2 12.6 -12 14.9
#                          c-6.8 -2.3 -12 -7.7 -12 -14.9 v-9.4 c3 -.2 7.2 -1.2 12 -3.6 z
SHIELD = ("M20 6.5c4.8 2.4 9 3.4 12 3.6v9.4c0 7.2-5.2 12.6-12 14.9"
          "-6.8-2.3-12-7.7-12-14.9v-9.4c3-.2 7.2-1.2 12-3.6z")


def build_svg(size: int, maskable: bool = False) -> str:
    s = size / 40.0  # facteur d'échelle du viewBox 40x40
    if maskable:
        # Zone sûre : contenu réduit à 70 %, fond pleine page
        inner = 0.70
        pad = size * (1 - inner) / 2
        g = (f'<g transform="translate({pad:.1f},{pad:.1f}) scale({inner * s:.5f})">')
        bg = f'<rect width="{size}" height="{size}" fill="{EMERALD_800}"/>'
    else:
        g = f'<g transform="scale({s:.5f})">'
        bg = f'<rect width="{size}" height="{size}" fill="{EMERALD_800}"/>'
    body = f"""
{bg}
{g}
  <path d="{SHIELD}" fill="{AMBER_50}" opacity="0.95"/>
  <rect x="13" y="13" width="5" height="5" rx="1" fill="{EMERALD_900}"/>
  <rect x="22" y="13" width="5" height="5" rx="1" fill="{EMERALD_900}"/>
  <rect x="13" y="22" width="5" height="5" rx="1" fill="{EMERALD_900}"/>
  <rect x="23" y="23" width="2.4" height="2.4" fill="{EMERALD_900}"/>
  <rect x="26.6" y="23" width="2.4" height="2.4" fill="{AMBER_600}"/>
  <rect x="23" y="26.6" width="2.4" height="2.4" fill="{AMBER_600}"/>
</g>"""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" '
            f'viewBox="0 0 {size} {size}">{body}</svg>')


def render(svg: str, filename: str, size: int):
    path = os.path.join(OUT, filename)
    cairosvg.svg2png(bytestring=svg.encode(), write_to=path,
                     output_width=size, output_height=size)
    print(f"OK {path} ({os.path.getsize(path)} octets)")


render(build_svg(192), "icon-192.png", 192)
render(build_svg(512), "icon-512.png", 512)
render(build_svg(512, maskable=True), "icon-512-maskable.png", 512)
print("Icônes générées.")
