#!/usr/bin/env python3
"""Applique les gardes de module sur les pages serveur résident / school / business.
Motif : insertion d'un garde après le redirect d'authentification de chaque page.
Les pages gardées rendent <ModuleDesactive> (écran propre) si le module est off."""
import re, sys, pathlib

BASE = pathlib.Path("/home/z/my-project/src/app")

# (fichier, moduleKey, label, garde) — garde : resident | org:TYPE
PAGES = [
    ("app/invite/page.tsx",        "invitations",  "Invitations & visiteurs", "resident"),
    ("app/staff/page.tsx",         "personnel",    "Personnel de maison",     "resident"),
    ("app/invoices/page.tsx",      "factures",     "Factures & charges",      "resident"),
    ("app/announcements/page.tsx", "annonces",     "Annonces du syndic",      "resident"),
    ("app/reports/page.tsx",       "signalements", "Signalements",            "resident"),
    ("app/shopping/page.tsx",      "courses",      "Liste de courses",        "resident"),
    ("app/amenities/page.tsx",     "espaces",      "Espaces communs",         "resident"),
    ("app/marketplace/page.tsx",   "marketplace",  "Marketplace",             "resident"),
    ("app/rentals/page.tsx",       "locations",    "Locations",               "resident"),
    ("app/lessons/page.tsx",       "cours",        "Cours à domicile",        "resident"),
    ("app/concierge/page.tsx",     "conciergerie", "Conciergerie",            "resident"),
    ("app/community/page.tsx",     "communaute",   "Communauté",              "resident"),
    ("app/classifieds/page.tsx",   "classifieds",  "Petites annonces",        "resident"),
    ("app/maison/page.tsx",        "maison",       "Maison intelligente",     "resident"),
    ("app/security/page.tsx",      "securite",     "Sécurité avancée",        "resident"),
    ("app/assistant/page.tsx",     "assistant",    "Assistant IA",            "resident"),
    ("business/(dashboard)/employes/page.tsx", "employes", "Employés & boutiques", "org:BUSINESS"),
    ("business/(dashboard)/paie/page.tsx",     "paie",     "Paie du mois",         "org:BUSINESS"),
]

def main():
    changed = 0
    for rel, key, label, guard in PAGES:
        path = BASE / rel
        if not path.exists():
            print(f"  !! absent : {rel}")
            continue
        src = path.read_text()
        if "guardResidentModulePage" in src or "guardOrgModulePage" in src or "ModuleDesactive" in src:
            print(f"  déjà guardé : {rel}")
            continue
        # Insère l'import du garde après la dernière ligne d'import @/lib/auth ou redirect.
        if "resident" in guard:
            helper = "guardResidentModulePage"
            call = f'  const moduleBlocked = await {helper}(user.id, "{key}", "{label}");\n  if (moduleBlocked) return moduleBlocked;\n'
        else:
            org_type = guard.split(":")[1]
            helper = "guardOrgModulePage"
            call = f'  const moduleBlocked = await {helper}(user.id, "{org_type}", "{key}", "{label}");\n  if (moduleBlocked) return moduleBlocked;\n'
        # 1) Ajoute l'import.
        lines = src.split("\n")
        last_import = max(i for i, l in enumerate(lines) if l.startswith("import "))
        lines.insert(last_import + 1, f'import {{ {helper} }} from "@/core/modules";')
        src = "\n".join(lines)
        # 2) Insère le garde après la 1re ligne `if (!user) redirect(...);`
        m = re.search(r'^(  if \(!user\) redirect\([^)]*\);\n)', src, re.M)
        if not m:
            print(f"  !! pas de redirect trouvé : {rel}")
            continue
        src = src[:m.end()] + call + src[m.end():]
        path.write_text(src)
        changed += 1
        print(f"  ✓ {rel} ← {key}")
    print(f"\n{changed} page(s) modifiée(s)")

if __name__ == "__main__":
    main()
