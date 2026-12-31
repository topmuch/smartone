#!/usr/bin/env python3
"""Nettoyage des données de test multi-produits de la DB de dev locale."""
import sqlite3

db = sqlite3.connect("/home/z/my-project/db/custom.db")
orgs = [r[0] for r in db.execute(
    "SELECT id FROM organisations WHERE type IN ('SCHOOL','BUSINESS')").fetchall()]

for org in orgs:
    eleves = [r[0] for r in db.execute(
        "SELECT id FROM eleves WHERE organisationId=?", (org,)).fetchall()]
    unites = [r[0] for r in db.execute(
        "SELECT id FROM unites WHERE organisationId=?", (org,)).fetchall()]

    db.execute("DELETE FROM scans WHERE organisationId=?", (org,))
    if eleves:
        ph = ",".join("?" * len(eleves))
        db.execute(f"DELETE FROM declarations_absence WHERE eleveId IN ({ph})", eleves)
        db.execute(f"DELETE FROM tuteurs WHERE eleveId IN ({ph})", eleves)
    db.execute("DELETE FROM eleves WHERE organisationId=?", (org,))
    if eleves:
        ph = ",".join("?" * len(eleves))
        db.execute(f"DELETE FROM abonnements_cantine WHERE eleveId IN ({ph})", eleves)
    if unites:
        ph = ",".join("?" * len(unites))
        db.execute(f"DELETE FROM affectations_employes WHERE uniteId IN ({ph})", unites)
    db.execute("DELETE FROM employes WHERE organisationId=?", (org,))
    db.execute("DELETE FROM statut_boutique_jours WHERE organisationId=?", (org,)) if False else None
    db.execute("DELETE FROM unites WHERE organisationId=?", (org,))
    db.execute("DELETE FROM annees_scolaires WHERE organisationId=?", (org,))
    db.execute("DELETE FROM messages_vocaux WHERE organisationId=?", (org,))
    db.execute("DELETE FROM membres_organisation WHERE organisationId=?", (org,))
    db.execute("DELETE FROM organisations WHERE id=?", (org,))

db.execute("DELETE FROM User WHERE phone LIKE '+22177000000%'")
db.commit()
print("organisations restantes:", db.execute("SELECT COUNT(*) FROM organisations").fetchone()[0])
print("users restants:", db.execute("SELECT COUNT(*) FROM User").fetchone()[0])
