// Libellés partagés côté client (module school) — sans dépendance serveur.

export const RELATION_LABELS: Record<string, string> = {
  PERE: "Père",
  MERE: "Mère",
  TUTEUR: "Tuteur",
  AUTRE: "Autre",
};

export function relationLabelClient(relation: string): string {
  return RELATION_LABELS[relation] ?? relation;
}
