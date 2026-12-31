#!/usr/bin/env python3
"""Gardes manuels : school/absences (prevenir), business/employe/qr+selfie (pointage)."""
import pathlib, re

# ── school/absences : garde « prevenir » après la résolution de l'élève ──
p = pathlib.Path("/home/z/my-project/src/app/api/school/absences/route.ts")
src = p.read_text()
if "requireModule" not in src:
    src = src.replace(
        'import { requireMembre } from "@/core/org";',
        'import { requireMembre } from "@/core/org";\nimport { requireModule, organisationOrgKey } from "@/core/modules";'
    )
    anchor = '  const eleve = await db.eleve.findUnique({ where: { id: eleveId } });\n  if (!eleve) return jsonError("Élève introuvable", 404);\n'
    guard = (
        "\n  // Module « Prévenir l'école » — l'alerte critique non-arrivée reste active,\n"
        "  // seul l'écran de déclaration parentale est filtré par le module.\n"
        '  const moduleError = await requireModule(organisationOrgKey(eleve.organisationId), "prevenir");\n'
        "  if (moduleError) return moduleError;\n"
    )
    src = src.replace(anchor, anchor + guard)
    p.write_text(src)
    print("OK school/absences <- prevenir")

# ── business/employe/qr + selfie : garde « pointage » ──
for sub in ["qr", "selfie"]:
    p = pathlib.Path(f"/home/z/my-project/src/app/api/business/employe/{sub}/route.ts")
    src = p.read_text()
    if "requireModule" in src:
        print(f"deja: employe/{sub}")
        continue
    src = src.replace(
        'import { jsonError, jsonOk, requireApiUser } from "@/lib/api";',
        'import { jsonError, jsonOk, requireApiUser } from "@/lib/api";\nimport { requireModule, organisationOrgKey } from "@/core/modules";'
    )
    m = re.search(r'(  if \(!orgId\) return jsonError\([^;]*\);\n)', src)
    if m:
        ins = (
            f'  const moduleError = await requireModule(organisationOrgKey(orgId), "pointage");\n'
            "  if (moduleError) return moduleError;\n"
        )
        src = src[: m.end()] + ins + src[m.end():]
        p.write_text(src)
        print(f"OK business/employe/{sub} <- pointage")
    else:
        print(f"!! ancre introuvable employe/{sub}")
