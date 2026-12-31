// ─────────────────────────────────────────────────────────────
// API — UPLOAD DE PHOTOS (Smart Cité) : photo du personnel (obligatoire,
// point 19) et autres images résident. Fichiers servis depuis /public/uploads.
// Auth requise — images uniquement, 4 Mo max.
// ─────────────────────────────────────────────────────────────
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

const MAX_BYTES = 4 * 1024 * 1024;
const EXT_OK: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function POST(request: Request) {
  const { error } = await requireApiUser(["RESIDENT", "MANAGER", "GUARD"]);
  if (error) return error;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Requête invalide — attendez un formulaire multipart.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError("Aucun fichier reçu.");
  const ext = EXT_OK[file.type];
  if (!ext) return jsonError("Format non supporté — utilisez une photo JPG, PNG ou WebP.");
  if (file.size > MAX_BYTES) return jsonError("Photo trop lourde (4 Mo maximum).");
  if (file.size < 100) return jsonError("Fichier vide ou corrompu.");

  const dir = path.join(process.cwd(), "public", "uploads");
  await mkdir(dir, { recursive: true });
  const name = `p-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(dir, name), buffer);

  return jsonOk({ ok: true, url: `/uploads/${name}` }, 201);
}
