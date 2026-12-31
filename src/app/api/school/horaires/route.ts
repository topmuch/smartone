// ─────────────────────────────────────────────────────────────
// SCHOOL — Emplois du temps (DIRECTEUR uniquement).
// GET   ?orgId → horaires jour par jour (7 jours), délai de bascule du QR,
//        tolérance d'alerte absence (min après le début des cours), heure limite
//        d'alerte absence, téléphone public de l'école,
//        + horaires spécifiques par classe.
// PATCH {orgId, jours?, delaiBasculeMin?, alerteHour?, alerteMinute?,
//        toleranceMin?, contactPhone?, classeHoraires?: [{classeId, ouverture, fermeture}]}
// → fusion dans Organisation.config (JSON) et Unite.details (classes).
// Ces horaires pilotent : le mode du QR public (/e/<code>), l'heure limite
// de détection automatique des absences et l'affichage « horaires du jour ».
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre, parseOrgConfig } from "@/core/org";
import { debutClasseMin, finClasseMin, parseClasseDetails, parseHHMM, toleranceNonArrive, toleranceRetard } from "@/core/school";

const JOURS = [
  { day: 1, label: "Lundi" },
  { day: 2, label: "Mardi" },
  { day: 3, label: "Mercredi" },
  { day: 4, label: "Jeudi" },
  { day: 5, label: "Vendredi" },
  { day: 6, label: "Samedi" },
  { day: 7, label: "Dimanche" },
];

type JourInput = { ouvert?: unknown; ouverture?: unknown; fermeture?: unknown };

function cleanTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return parseHHMM(trimmed) !== null ? trimmed : null;
}

function minutesToHHMM(total: number): string {
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function sortieAutonomeMinAge(config: string | null | undefined): number {
  try {
    const parsed = JSON.parse(config ?? "{}") as { sortieAutonomeMinAge?: unknown };
    const v = Number(parsed.sortieAutonomeMinAge);
    if (Number.isFinite(v) && v >= 1 && v <= 25) return Math.round(v);
  } catch {
    // défaut
  }
  return 15;
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const org = await db.organisation.findUnique({ where: { id: orgId } });
  if (!org || org.type !== "SCHOOL") return jsonError("École introuvable", 404);

  const cfg = parseOrgConfig(org.config);
  const classes = await db.unite.findMany({
    where: { organisationId: orgId, type: "CLASSE", active: true },
    orderBy: { name: "asc" },
  });

  return jsonOk({
    horaires: {
      jours: JOURS.map(({ day, label }) => {
        const j = cfg.horairesEcole?.jours?.[String(day)];
        return {
          day,
          label,
          ouvert: j ? j.ouvert !== false : day <= 5,
          ouverture: j?.ouverture ?? (cfg.horaires?.debutClasseHour !== undefined ? `${String(cfg.horaires.debutClasseHour).padStart(2, "0")}:00` : "08:00"),
          fermeture: j?.fermeture ?? (cfg.horaires?.finClasseHour !== undefined ? `${String(cfg.horaires.finClasseHour).padStart(2, "0")}:00` : "17:00"),
        };
      }),
      delaiBasculeMin: cfg.horairesEcole?.delaiBasculeMin ?? 30,
      toleranceMin: toleranceNonArrive(cfg),
      alerteFixe: cfg.alertes?.nonArriveHour !== undefined,
      alerteHour: cfg.alertes?.nonArriveHour ?? 8,
      alerteMinute: cfg.alertes?.nonArriveMinute ?? 30,
      contactPhone: cfg.contact?.phone ?? null,
      sortieAutonomeMinAge: sortieAutonomeMinAge(org.config),
    },
    // Réglages simplifiés (règle 14) — valeurs par défaut pré-remplies.
    reglages: {
      debutClasse: minutesToHHMM(debutClasseMin(cfg)),
      toleranceRetardMin: toleranceRetard(cfg),
      heureLimiteAlerte: minutesToHHMM(
        Math.min(
          cfg.alertes?.nonArriveHour !== undefined
            ? cfg.alertes.nonArriveHour * 60 + (cfg.alertes.nonArriveMinute ?? 0)
            : debutClasseMin(cfg) + 30,
          23 * 60 + 59
        )
      ),
      finClasse: minutesToHHMM(finClasseMin(cfg)),
    },
    classes: classes.map((c) => {
      const details = parseClasseDetails(c.details);
      return {
        id: c.id,
        name: c.name,
        horaires:
          details.horaires && cleanTime(details.horaires.ouverture) && cleanTime(details.horaires.fermeture)
            ? { ouverture: details.horaires.ouverture as string, fermeture: details.horaires.fermeture as string }
            : null,
      };
    }),
  });
}

export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const org = await db.organisation.findUnique({ where: { id: orgId } });
  if (!org || org.type !== "SCHOOL") return jsonError("École introuvable", 404);
  const cfg = parseOrgConfig(org.config);

  // ── Horaires jour par jour + délai de bascule ──
  const nextConfig: Record<string, unknown> = { ...cfg };
  if (body?.jours && typeof body.jours === "object") {
    const jours: Record<string, { ouvert: boolean; ouverture?: string; fermeture?: string }> = {};
    for (const { day } of JOURS) {
      const input = (body.jours as Record<string, JourInput>)[String(day)];
      if (!input) continue;
      const ouvert = input.ouvert !== false;
      const ouverture = cleanTime(input.ouverture);
      const fermeture = cleanTime(input.fermeture);
      if (!ouvert) {
        jours[String(day)] = { ouvert: false };
        continue;
      }
      if (ouverture === null || fermeture === null) {
        return jsonError(`Horaires invalides pour le ${JOURS.find((j) => j.day === day)?.label} (format HH:MM attendu)`, 400);
      }
      if ((parseHHMM(fermeture) as number) <= (parseHHMM(ouverture) as number)) {
        return jsonError(`La fermeture doit être après l'ouverture pour le ${JOURS.find((j) => j.day === day)?.label}`, 400);
      }
      jours[String(day)] = { ouvert: true, ouverture, fermeture };
    }
    nextConfig.horairesEcole = { ...(cfg.horairesEcole ?? {}), jours };
  }
  if (typeof body?.delaiBasculeMin === "number") {
    const delai = Math.max(0, Math.min(720, Math.round(body.delaiBasculeMin)));
    nextConfig.horairesEcole = { ...((nextConfig.horairesEcole as object) ?? cfg.horairesEcole ?? {}), delaiBasculeMin: delai };
  }

  // ── Tolérance d'alerte absence (minutes après le début des cours, défaut 15) ──
  if (typeof body?.toleranceMin === "number") {
    const tolerance = Math.max(0, Math.min(120, Math.round(body.toleranceMin)));
    nextConfig.alertes = { ...(cfg.alertes ?? {}), nonArriveToleranceMin: tolerance };
  }

  // ── Réglages simplifiés (règle 14) : début/fin des cours globaux + tolérance de retard ──
  if (typeof body?.toleranceRetardMin === "number") {
    const tolerance = Math.max(0, Math.min(120, Math.round(body.toleranceRetardMin)));
    nextConfig.horaires = { ...(cfg.horaires ?? {}), toleranceRetardMin: tolerance };
  }
  const HH_MM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
  if (typeof body?.debutClasse === "string" && HH_MM.test(body.debutClasse.trim())) {
    const [h, m] = body.debutClasse.trim().split(":").map(Number);
    nextConfig.horaires = { ...((nextConfig.horaires as object) ?? cfg.horaires ?? {}), debutClasseHour: h, debutClasseMinute: m };
  }
  if (typeof body?.finClasse === "string" && HH_MM.test(body.finClasse.trim())) {
    const [h, m] = body.finClasse.trim().split(":").map(Number);
    nextConfig.horaires = { ...((nextConfig.horaires as object) ?? cfg.horaires ?? {}), finClasseHour: h, finClasseMinute: m };
  }

  // ── Heure limite d'alerte absence (prioritaire sur la tolérance si définie ;
  //    alerteHour: null → revient au mode « début des cours + tolérance ») ──
  if (typeof body?.heureLimiteAlerte === "string" && HH_MM.test(body.heureLimiteAlerte.trim())) {
    const [h, m] = body.heureLimiteAlerte.trim().split(":").map(Number);
    nextConfig.alertes = { ...(cfg.alertes ?? {}), nonArriveHour: h, nonArriveMinute: m };
  } else if (body?.alerteHour === null) {
    const { nonArriveHour: _h, nonArriveMinute: _m, ...rest } = cfg.alertes ?? {};
    nextConfig.alertes = rest;
  } else if (typeof body?.alerteHour === "number" || typeof body?.alerteMinute === "number") {
    const hour = typeof body.alerteHour === "number" ? Math.max(0, Math.min(23, Math.round(body.alerteHour))) : (cfg.alertes?.nonArriveHour ?? 8);
    const minute = typeof body.alerteMinute === "number" ? Math.max(0, Math.min(59, Math.round(body.alerteMinute))) : (cfg.alertes?.nonArriveMinute ?? 30);
    nextConfig.alertes = { ...(cfg.alertes ?? {}), nonArriveHour: hour, nonArriveMinute: minute };
  }

  // ── Téléphone public affiché sur la carte QR ──
  if (typeof body?.contactPhone === "string") {
    const phone = body.contactPhone.trim();
    nextConfig.contact = { ...(cfg.contact ?? {}), phone: phone || undefined };
  }

  // ── Numéro d'astreinte (contact caméléon quand le parent n'est pas autorisé) ──
  if (typeof body?.urgencePhone === "string") {
    const phone = body.urgencePhone.trim();
    nextConfig.contact = { ...(cfg.contact ?? {}), urgencePhone: phone || undefined };
  }

  // ── Seuil de sortie autonome (âge minimal, défini par l'école) ──
  if (typeof body?.sortieAutonomeMinAge === "number") {
    const seuil = Math.max(1, Math.min(25, Math.round(body.sortieAutonomeMinAge)));
    nextConfig.sortieAutonomeMinAge = seuil;
  }

  await db.organisation.update({ where: { id: orgId }, data: { config: JSON.stringify(nextConfig) } });

  // Réglages effectifs après enregistrement (retour au client — règle 14).
  const cfgNext = parseOrgConfig(JSON.stringify(nextConfig));
  const reglages = {
    debutClasse: minutesToHHMM(debutClasseMin(cfgNext)),
    toleranceRetardMin: toleranceRetard(cfgNext),
    heureLimiteAlerte: minutesToHHMM(
      Math.min(
        cfgNext.alertes?.nonArriveHour !== undefined
          ? cfgNext.alertes.nonArriveHour * 60 + (cfgNext.alertes.nonArriveMinute ?? 0)
          : debutClasseMin(cfgNext) + 30,
        23 * 60 + 59
      )
    ),
    finClasse: minutesToHHMM(finClasseMin(cfgNext)),
  };

  // ── Horaires spécifiques par classe ──
  let classesMaj = 0;
  if (Array.isArray(body?.classeHoraires)) {
    for (const entry of body.classeHoraires as { classeId?: unknown; ouverture?: unknown; fermeture?: unknown }[]) {
      const classeId = typeof entry.classeId === "string" ? entry.classeId : null;
      if (!classeId) continue;
      const classe = await db.unite.findUnique({ where: { id: classeId } });
      if (!classe || classe.organisationId !== orgId || classe.type !== "CLASSE") continue;
      const details = parseClasseDetails(classe.details);
      const ouverture = cleanTime(entry.ouverture);
      const fermeture = cleanTime(entry.fermeture);
      // Les deux horaires sont requis pour un override ; sinon on retire l'override.
      const horaires = ouverture && fermeture ? { ouverture, fermeture } : null;
      await db.unite.update({
        where: { id: classeId },
        data: { details: JSON.stringify({ ...details, horaires }) },
      });
      classesMaj++;
    }
  }

  return jsonOk({ ok: true, classesMaj, reglages });
}
