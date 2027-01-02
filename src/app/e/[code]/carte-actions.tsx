"use client";

// ─────────────────────────────────────────────────────────────
// Carte scolaire — 3 actions client (SANS authentification, aucun
// compte), toutes vers le PARENT PRINCIPAL de l'élève :
// - « Appeler les parents » : bouton principal, vert plein, 56 px —
//   le numéro n'est PAS affiché sur le bouton, libellé seul ;
// - « Contactez par WhatsApp » : WhatsApp vers le parent, message
//   pré-rempli « Bonjour, j'ai scanné la carte scolaire de [prénom]. »
//   (libellé exact sur le bouton : pas de numéro, pas de nom d'école) ;
// - « Partager ma position GPS » : autorisation de localisation
//   demandée, puis WhatsApp vers le parent avec la position.
// Repli école si aucun numéro de parent : « Appeler l'école ».
// La géolocalisation n'est JAMAIS déclenchée silencieusement : le
// bouton GPS demande l'autorisation du navigateur à chaque envoi.
// ─────────────────────────────────────────────────────────────
import { useState } from "react";
import { Loader2, MapPin, MessageCircle, Phone } from "lucide-react";

type Props = {
  /** Prénom de l'élève (message WhatsApp pré-rempli). */
  elevePrenom: string;
  /** Numéro de contact : parent principal, sinon école. */
  phone: string | null;
  /** true = repli sur le numéro de l'école (aucun parent joignable). */
  contactEstEcole: boolean;
};

/** Google Maps avec les coordonnées — lisible dans WhatsApp. */
function mapsUrl(lat: number, lng: number): string {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export default function CarteActions({ elevePrenom, phone, contactEstEcole }: Props) {
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);

  const waDigits = (phone ?? "").replace(/\D/g, "");
  const waBase = waDigits ? `https://wa.me/${waDigits}` : null;

  /** WhatsApp simple : message pré-rempli du scan de la carte. */
  const whatsappScan = waBase
    ? `${waBase}?text=${encodeURIComponent(`Bonjour, j'ai scanné la carte scolaire de ${elevePrenom}.`)}`
    : null;

  /** « Partager ma position GPS » : autorisation → position → WhatsApp
   *  avec le lien Google Maps. Refus ou indisponible : message simple,
   *  les autres boutons restent actifs. */
  async function partagerPosition() {
    setGeoBusy(true);
    setGeoMessage(null);
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        if (!("geolocation" in navigator)) {
          reject(new Error("unsupported"));
          return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10_000,
          maximumAge: 0,
        });
      });
      const lien = mapsUrl(position.coords.latitude, position.coords.longitude);
      const message = `J'ai trouvé votre enfant ${elevePrenom}, voici ma position : ${lien}`;
      if (waBase) {
        window.open(`${waBase}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
      }
    } catch {
      // Refus, timeout ou géolocalisation indisponible.
      setGeoMessage("Position non partagée. Appelez les parents ou contactez-les par WhatsApp.");
    } finally {
      setGeoBusy(false);
    }
  }

  if (!phone) return null;

  return (
    <div className="space-y-3">
      {/* Action principale : Appeler les parents — vert plein, 56 px,
          pleine largeur. Le numéro n'apparaît pas sur le bouton. */}
      <a
        href={`tel:${phone}`}
        className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] text-base font-semibold text-white transition-colors hover:bg-[#0F3D22]"
      >
        <Phone className="size-5" aria-hidden="true" />
        {contactEstEcole ? "Appeler l'école" : "Appeler les parents"}
      </a>

      {/* Actions secondaires (52 px) : WhatsApp + position GPS.
          Petit écran (360 px) : l'une sous l'autre, pleine largeur —
          jamais de texte coupé. */}
      <div className="flex flex-col gap-3 sm:flex-row">
        {whatsappScan ? (
          <a
            href={whatsappScan}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 border-[#14532D] bg-white text-base font-semibold text-[#14532D] transition-colors hover:bg-[#DCFCE7]"
          >
            <MessageCircle className="size-5" aria-hidden="true" />
            Contactez par WhatsApp
          </a>
        ) : null}
        <button
          type="button"
          onClick={() => void partagerPosition()}
          disabled={geoBusy || !waBase}
          className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 border-[#14532D] bg-white text-base font-semibold text-[#14532D] transition-colors hover:bg-[#DCFCE7] disabled:opacity-60"
        >
          {geoBusy ? (
            <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          ) : (
            <MapPin className="size-5" aria-hidden="true" />
          )}
          Partager ma position GPS
        </button>
      </div>

      {/* Position refusée ou indisponible : message simple, les deux
          autres boutons restent actifs. */}
      {geoMessage ? (
        <p className="rounded-xl bg-[#FEF3C7] p-3 text-center text-sm font-semibold text-[#D97706]" role="status">
          {geoMessage}
        </p>
      ) : null}
    </div>
  );
}
