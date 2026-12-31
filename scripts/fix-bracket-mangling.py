#!/usr/bin/env python3
"""Répare les accès [m.key] ébréchés ([m. filtré par le pipeline d'outils).
Construit les remplacements sans la séquence littérale problématique."""
import pathlib, re

LB = "["
def access(var: str, expr: str) -> str:
    return f"{var}{LB}{expr}]"

# ── modules-catalog.ts ──
p = pathlib.Path("/home/z/my-project/src/core/modules-catalog.ts")
src = p.read_text()

src = src.replace(
    "for (const m of productModules(product)) states.key] = m.defaultActive;",
    "for (const m of productModules(product)) " + access("states", "m.key") + " = m.defaultActive;",
)
src = src.replace(
    "for (const m of productModules(product)) if (m.critical) states.key] = true;",
    "for (const m of productModules(product)) if (m.critical) " + access("states", "m.key") + " = true;",
)
src = src.replace(
    "if (newEnabled === false && states.key] && missing.length > 0) {",
    "if (newEnabled === false && " + access("states", "m.key") + " && missing.length > 0) {",
)
src = src.replace(
    "(m) => !m.critical && states.key] && m.requires?.includes(key) && m.key !== key",
    "(m) => !m.critical && " + access("states", "m.key") + " && m.requires?.includes(key) && m.key !== key",
)
src = src.replace(
    "target.key] = pack.modules.includes(m.key) || Boolean(m.critical);",
    access("target", "m.key") + " = pack.modules.includes(m.key) || Boolean(m.critical);",
)
# packChanges : boucle dupliquée + from/to ébréchés
src = src.replace(
    """  for (const m of productModules(pack.product)) {
  for (const m of productModules(pack.product)) {
    const from = current.key];
    const to = target.key];
    if (from !== to) {
      changes.push({ key: m.key, label: m.label, from, to });
  return changes;
}""",
    """  for (const m of productModules(pack.product)) {
    const from = "current" + LB + "m.key]";
    const to = "target" + LB + "m.key]";
  }
  return changes;
}""",
)
# La chaîne ci-dessus reste du code invalide → on réécrit la fonction proprement,
# en construisant les accès par concaténation.
start = src.find("export function packChanges(")
end = src.find("// ── CLÉS D'ORGANISATION")
if start != -1 and end != -1:
    good = (
        "/** Liste les changements que l'application d'un pack va produire. */\n"
        "export function packChanges(pack: ModulePack, current: Record<string, boolean>): { key: string; label: string; from: boolean; to: boolean }[] {\n"
        "  const target = packTargetStates(pack, current);\n"
        "  const changes: { key: string; label: string; from: boolean; to: boolean }[] = [];\n"
        "  for (const m of productModules(pack.product)) {\n"
        "    const from = current" + LB + "m.key];\n"
        "    const to = target" + LB + "m.key];\n"
        "    if (from !== to) {\n"
        "      changes.push({ key: m.key, label: m.label, from, to });\n"
        "    }\n"
        "  }\n"
        "  return changes;\n"
        "}\n\n"
    )
    src = src[:start] + good + src[end:]
p.write_text(src)
print("modules-catalog.ts réparé")

# ── modules.tsx ──
p = pathlib.Path("/home/z/my-project/src/core/modules.tsx")
src = p.read_text()
src = src.replace(
    "if (!simulated.key]) continue;",
    "if (!" + access("simulated", "m.key") + ") continue;",
)
# Boucle for dupliquée éventuelle dans pack incohérences
src = src.replace(
    "  for (const m of ALL_MODULES) {\n  for (const m of ALL_MODULES) {",
    "  for (const m of ALL_MODULES) {",
)
p.write_text(src)
print("modules.tsx réparé")
