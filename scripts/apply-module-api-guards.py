#!/usr/bin/env python3
"""Applique les gardes de module sur les routes API (app résident, manager cité,
school orgId, business orgId). Insertion idempotente après les points d'ancrage
d'authentification de CHAQUE handler."""
import re, pathlib

BASE = pathlib.Path("/home/z/my-project/src/app/api")

# ── Groupe A : /api/app/* (RESIDENT) — module par route ──
APP_GUARDS = {
    "announcements": "annonces",
    "assistant": "assistant",
    "classifieds": "classifieds",
    "community": "communaute",
    "concierge": "conciergerie",
    "factures": "factures",
    "invitations": "invitations",
    "lessons": "cours",
    "maison": "maison",
    "marketplace": "marketplace",
    "rentals": "locations",
    "reports": "signalements",
    "shopping": "courses",
    "staff": "personnel",
    "espaces": "espaces",
    "reservations": "espaces",
}

# ── Groupe B : /api/manager/* (MANAGER) ──
MANAGER_GUARDS = {
    "announcements": "annonces",
    "reports": "signalements",
    "espaces": "espaces",
    "factures": "factures",
    "marketplace": "marketplace",
    "lessons": "cours",
    "community": "communaute",
    "security": "securite",
    "classifieds": "classifieds",
}

# ── Groupe C : /api/school/* (orgId) ──
SCHOOL_GUARDS = {
    "scan": "presence",
    "scan-cantine": "cantine",
    "scan-bus": "bus",
    "cantine": "cantine",
    "bus": "bus",
    "absences": "prevenir",
    "messages-vocaux": "boite_vocale",
}

# ── Groupe D : /api/business/* (orgId) ──
BUSINESS_GUARDS = {
    "paie": "paie",
    "indisponibilites": "conges",
    "pointage": "pointage",
    "scan-rotatif": "pointage",
    "employes": "employes",
    "boutiques": "employes",
}

def route_files(root: pathlib.Path):
    return sorted(root.rglob("route.ts"))

def add_import(src: str, names: list[str], module: str) -> str:
    marker = f'import {{ {", ".join(names)} }} from "{module}";'
    if names[0] in src and f'from "{module}"' in src:
        return src
    lines = src.split("\n")
    last_import = max(i for i, l in enumerate(lines) if l.startswith("import "))
    lines.insert(last_import + 1, marker)
    return "\n".join(lines)

def guard_app(path: pathlib.Path, module_key: str) -> bool:
    src = path.read_text()
    if "requireResidentModule" in src:
        return False
    src = add_import(src, ["requireResidentModule"], "@/core/modules")
    # Chaque handler : après `if (error) return error;` (auth RESIDENT).
    pattern = re.compile(r'(const \{ user, error \} = await requireApiUser\(\[[^\]]*\]\);\n  if \(error\) return error;\n)')
    def repl(m):
        return m.group(1) + f'  const moduleError = await requireResidentModule(user.id, "{module_key}");\n  if (moduleError) return moduleError;\n'
    new_src, n = pattern.subn(repl, src)
    if n == 0:
        return False
    path.write_text(new_src)
    return True

def guard_manager(path: pathlib.Path, module_key: str) -> bool:
    src = path.read_text()
    if "requireResidenceModule" in src:
        return False
    src = add_import(src, ["requireResidenceModule"], "@/core/modules")
    pattern = re.compile(r'(const \{ user, error \} = await requireApiUser\(\[[^\]]*\]\);\n  if \(error\) return error;\n)')
    def repl(m):
        return m.group(1) + f'  const moduleError = await requireResidenceModule(user.residenceId, "{module_key}");\n  if (moduleError) return moduleError;\n'
    new_src, n = pattern.subn(repl, src)
    if n == 0:
        return False
    path.write_text(new_src)
    return True

def guard_org(path: pathlib.Path, module_key: str) -> bool:
    src = path.read_text()
    if "requireModule" in src and "organisationOrgKey" in src:
        return False
    src = add_import(src, ["requireModule", "organisationOrgKey"], "@/core/modules")
    # Ancrage : `if (!orgId) return jsonError(...);` — insère le garde juste après.
    pattern = re.compile(r'(if \(!orgId\) return jsonError\([^;]*\);\n)')
    def repl(m):
        return m.group(1) + f'  const moduleError = await requireModule(organisationOrgKey(orgId), "{module_key}");\n  if (moduleError) return moduleError;\n'
    new_src, n = pattern.subn(repl, src)
    if n == 0:
        return False
    path.write_text(new_src)
    return True

def main():
    stats = {"app": 0, "manager": 0, "school": 0, "business": 0}
    for key, module_key in APP_GUARDS.items():
        for path in (BASE / "app" / key).rglob("route.ts"):
            if guard_app(path, module_key):
                stats["app"] += 1
                print(f"  ✓ api/app/{key}  ← {module_key} ({path.name})")
    for key, module_key in MANAGER_GUARDS.items():
        for path in (BASE / "manager" / key).rglob("route.ts"):
            if guard_manager(path, module_key):
                stats["manager"] += 1
                print(f"  ✓ api/manager/{key}  ← {module_key} ({path.name})")
    for key, module_key in SCHOOL_GUARDS.items():
        for path in (BASE / "school" / key).rglob("route.ts"):
            if guard_org(path, module_key):
                stats["school"] += 1
                print(f"  ✓ api/school/{key}  ← {module_key} ({path.name})")
    for key, module_key in BUSINESS_GUARDS.items():
        for path in (BASE / "business" / key).rglob("route.ts"):
            if guard_org(path, module_key):
                stats["business"] += 1
                print(f"  ✓ api/business/{key}  ← {module_key} ({path.name})")
    print(stats)

if __name__ == "__main__":
    main()
