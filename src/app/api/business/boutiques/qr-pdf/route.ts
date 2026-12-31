// ─────────────────────────────────────────────────────────────
// Smart Business — AFFICHE PDF DU QR MURAL DE LA BOUTIQUE
// GET ?orgId&id=<uniteId> (PATRON|MANAGER)
// Affiche A4 à imprimer et placer près du comptoir : QR qui ouvre la page
// de pointage sur le téléphone de l'employé + nom de la boutique + mode
// d'emploi (scan → selfie → GPS → entrée/sortie automatiques).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { parseBoutiqueDetails } from "@/core/geofence";
import { buildPdf } from "@/lib/pdf";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  const uniteId = params.get("id");
  if (!orgId || !uniteId) return jsonError("orgId et id de boutique requis", 400);

  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const boutique = await db.unite.findFirst({
    where: { id: uniteId, organisationId: orgId, type: "BOUTIQUE" },
  });
  if (!boutique) return jsonError("Boutique introuvable", 404);

  const details = parseBoutiqueDetails(boutique.details);
  const origin = new URL(request.url).origin;
  const qrUrl = `${origin}/business/pointer?u=${boutique.id}`;

  const JOUR_NOMS = ["", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  const horaires = Object.entries(details.horaireParJour)
    .sort(([a], [b]) => Number(a) - Number(b))
    .filter(([jour]) => !details.joursFermes.includes(Number(jour)))
    .map(([jour, h]) => `${JOUR_NOMS[Number(jour)] ?? jour} : ${h.openHour}h – ${h.closeHour}h`)
    .join("  ·  ");
  const joursFermesLabel = details.joursFermes
    .slice()
    .sort((a, b) => a - b)
    .map((j) => JOUR_NOMS[j] ?? "")
    .filter(Boolean)
    .join(", ");

  const content = [
    { type: "title" as const, text: "Pointage boutique — scannez ce QR" },
    { type: "subtitle" as const, text: boutique.name },
    { type: "space" as const, h: 6 },
    { type: "qr" as const, text: qrUrl, label: qrUrl },
    { type: "space" as const, h: 8 },
    { type: "text" as const, text: "MODE D'EMPLOI — pour chaque employé, à l'arrivée et au départ :", bold: true, size: 10.5 },
    { type: "text" as const, text: "1. Scannez ce QR avec la caméra du téléphone (ou ouvrez SmartOne, bouton « Scanner le QR de la boutique »).\n2. La caméra s'ouvre : prenez un selfie pour confirmer votre identité.\n3. La position GPS est vérifiée automatiquement dans le rayon de la boutique.\n4. L'enregistrement est horodaté par le serveur — entrée le matin, sortie le soir, détectées automatiquement.", size: 9.5 },
    { type: "rule" as const },
    { type: "kv" as const, label: "Code boutique", value: boutique.code ?? "—" },
    { type: "kv" as const, label: "Contrôle GPS", value: details.lat != null ? `Activé — rayon ${details.rayonM} m` : "Non configuré" },
    ...(horaires ? [{ type: "kv" as const, label: "Horaires", value: horaires }] : []),
    ...(joursFermesLabel ? [{ type: "kv" as const, label: "Fermée le(s)", value: joursFermesLabel }] : []),
    { type: "space" as const, h: 4 },
    { type: "text" as const, text: "Sans selfie ou hors de la boutique, le pointage est refusé et le patron est informé.", size: 8.5 },
  ];

  const pdf = buildPdf(content, "SmartOne — Smart Business · affiche à imprimer et placer près du comptoir");

  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="qr-boutique-${boutique.code ?? boutique.id}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
