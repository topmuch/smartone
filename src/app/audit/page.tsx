// ─────────────────────────────────────────────────────────────
// PAGE PUBLIQUE — Vérification d'authenticité d'un journal Smart School.
// /audit?v=<empreinte> — visée par le QR imprimé sur les exports PDF.
// N'importe qui (parent, inspecteur, autre école) peut scanner le QR du
// document et obtenir le verdict immédiat : AUTHENTIQUE ou ECHEC.
// ─────────────────────────────────────────────────────────────
import { AuditClient } from "./audit-client";

export const metadata = {
  title: "Vérification d'authenticité — SmartOne",
  description: "Vérification publique de l'authenticité d'un journal de présence Smart School.",
};

export default function AuditPage() {
  return <AuditClient />;
}
