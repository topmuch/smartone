import { randomBytes } from "crypto";

/** Génère une référence de paiement réaliste (mode démo — simulation Wave / Orange Money). */
export function generatePaymentRef(moyen: "WAVE" | "OM" | "CASH") {
  if (moyen === "CASH") return `CASH-${Date.now().toString(36).toUpperCase()}`;
  const digits = randomBytes(5).toString("hex").toUpperCase();
  return `${moyen}-${digits}`;
}

export const PAYMENT_MOYEN_LABELS: Record<string, string> = {
  WAVE: "Wave",
  OM: "Orange Money",
  CASH: "Espèces (guérite / syndic)",
};
