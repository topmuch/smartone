#!/usr/bin/env python3
"""Gardes des routes PARENT école : journal (presence), messages-vocaux (boite_vocale),
sortie-autonome (sortie_autonome). Résolution org via orgId param, sinon via l'élève/tuteur."""
import pathlib, re

API = pathlib.Path("/home/z/my-project/src/app/api/parent")

def add_import(src):
    if 'from "@/core/modules"' in src:
        return src
    lines = src.split("\n")
    last_import = max(i for i, l in enumerate(lines) if l.startswith("import "))
    lines.insert(last_import + 1, 'import { requireModule, organisationOrgKey } from "@/core/modules";')
    return "\n".join(lines)

# ── journal : garde « presence » après la résolution des enfants ──
p = API / "journal" / "route.ts"
src = p.read_text()
if "requireModule" not in src:
    src = add_import(src)
    anchor = "  if (childIds.length === 0) return jsonOk({ enfants: [] });"
    guard = (
        "\n  // Module « Présence & scans » — le journal parental est issu des scans.\n"
        "  const journalOrgId = orgIdFilter ?? enfants[0]?.organisationId;\n"
        "  if (journalOrgId) {\n"
        '    const moduleError = await requireModule(organisationOrgKey(journalOrgId), "presence");\n'
        "    if (moduleError) return moduleError;\n"
        "  }\n"
    )
    src = src.replace(anchor, anchor + guard)
    p.write_text(src)
    print("OK parent/journal <- presence")

# ── messages-vocaux : GET ancre orgId requis ; POST orgId résolu plus tard ──
p = API / "messages-vocaux" / "route.ts"
src = p.read_text()
if "requireModule" not in src:
    src = add_import(src)
    n = 0
    m = list(re.finditer(r'(  if \(!orgId\) return jsonError\("orgId requis", 400\);\n)', src))
    for match in m:
        ins = (
            '  const moduleError = await requireModule(organisationOrgKey(orgId), "boite_vocale");\n'
            "  if (moduleError) return moduleError;\n"
        )
        src = src[: match.end()] + ins + src[match.end():]
        n += 1
    p.write_text(src)
    print(f"OK parent/messages-vocaux <- boite_vocale ({n} ancre(s))")

# ── sortie-autonome : garde « sortie_autonome » après la résolution de l'élève ──
p = API / "sortie-autonome" / "route.ts"
src = p.read_text()
if "requireModule" not in src:
    src = add_import(src)
    anchor = '  if (!eleve) return jsonError("Élève introuvable", 404);'
    guard = (
        "\n  // Module « Sortie autonome ».\n"
        '  const moduleError = await requireModule(organisationOrgKey(eleve.organisationId), "sortie_autonome");\n'
        "  if (moduleError) return moduleError;\n"
    )
    src = src.replace(anchor, anchor + guard)
    p.write_text(src)
    print("OK parent/sortie-autonome <- sortie_autonome")
