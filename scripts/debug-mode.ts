import { getPublicEleveData } from "@/core/school";
import { scheduleStateFor } from "@/core/school";
import { parseOrgConfig } from "@/core/org";
import { db } from "@/lib/db";

const code = process.argv[2] ?? "ELV-SZRLFF";
const data = await getPublicEleveData(code);
console.log("mode:", data?.mode, "| jourLabel:", data?.jourLabel, "| horaires:", JSON.stringify(data?.horaires), "| ferme:", JSON.stringify(data?.ferme));

const eleve = await db.eleve.findUnique({ where: { carteCode: code }, include: { classe: { select: { details: true } }, organisation: { select: { config: true } } } });
const cfg = parseOrgConfig(eleve?.organisation.config ?? "{}");
const sch = scheduleStateFor({ orgConfig: cfg, classeDetails: eleve?.classe.details ?? null });
console.log("schedule:", JSON.stringify(sch));
process.exit(0);
