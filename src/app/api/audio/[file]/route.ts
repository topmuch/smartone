// ─────────────────────────────────────────────────────────────
// AUDIO — sert un fichier audio de messagerie vocale (/api/audio/<file>).
// Uniquement les fichiers .webm du dossier audio dédié — pas de path traversal.
// Session requise (les <audio> du navigateur envoient les cookies same-origin).
// ─────────────────────────────────────────────────────────────
import { jsonError, requireApiUser } from "@/lib/api";
import { readAudioFile } from "@/core/school";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const { file } = await params;

  const data = await readAudioFile(file);
  if (!data) return jsonError("Fichier audio introuvable", 404);

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "audio/webm",
      "Content-Length": String(data.byteLength),
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
