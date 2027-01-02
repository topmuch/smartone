"use client";

// ─────────────────────────────────────────────────────────────
// Carte scolaire — actions en MODE SORTIE SCOLAIRE (élève participant,
// départ confirmé, retour non confirmé) : l'ENSEIGNANT devient le
// contact principal de la fiche.
// - « Appeler l'enseignant » : vert plein, 56 px, numéro masqué ;
// - « Contactez par WhatsApp » : WhatsApp de l'enseignant, message
//   pré-rempli mentionnant la sortie et le lieu ;
// - « Partager ma position GPS » : position envoyée par WhatsApp à
//   l'enseignant (lien Google Maps) ;
// - EN DESSOUS, en plus petit : « Contacter les parents » (appel +
//   WhatsApp), si l'enseignant ne répond pas.
// ─────────────────────────────────────────────────────────────
import { useState } from "react";
import { Loader2, MapPin, MessageCircle, Phone } from "lucide-react";

type Props = {
  /** Prénom de l'élève (messages WhatsApp pré-remplis). */
  elevePrenom: string;
  /** Lieu de la sortie (ex : « Parc de Hann »). */
  lieu: string;
  /** Contact de l'enseignant responsable de la sortie. */
  enseignant: { nom: string; phone: string; whatsapp: string };
  /** Parents (repli si l'enseignant ne répond pas) — null → école. */
  parents: { phone: string } | null;
  /** Numéro de l'école si aucun parent joignable. */
  ecolePhone: string | null;
};

/** Google Maps avec les coordonnées — lisible dans WhatsApp. */
function mapsUrl(lat: number, lng: number): string {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

function waLink(digits: string, text: string): string {
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export default function CarteActionsSortie({ elevePrenom, lieu, enseignant, parents, ecolePhone }: Props) {
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);

  const ensDigits = enseignant.phone.replace(/\D/g, "");
  const ensWa = (enseignant.whatsapp || enseignant.phone).replace(/\D/g, "");
  const parentsPhone = parents?.phone ?? ecolePhone;
  const parentsDigits = (parentsPhone ?? "").replace(/\D/g, "");

  /** WhatsApp simple vers l'enseignant : message pré-rempli sortie. */
  const whatsappEnseignant = ensWa
    ? waLink(ensWa, `Bonjour, j'ai scanné la carte scolaire de ${elevePrenom}, élève en sortie à ${lieu}.`)
    : null;

  /** « Partager ma position GPS » : autorisation → position → WhatsApp
   *  vers l'ENSEIGNANT. Refus ou indisponible : message simple, les
   *  autres boutons restent actifs. */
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
      const message = `J'ai trouvé ${elevePrenom}, élève en sortie scolaire à ${lieu}, voici ma position : ${lien}`;
      if (ensWa) {
        window.open(waLink(ensWa, message), "_blank", "noopener,noreferrer");
      }
    } catch {
      setGeoMessage("Position non partagée. Appelez l'enseignant ou contactez-le par WhatsApp.");
    } finally {
      setGeoBusy(false);
    }
  }

  if (!enseignant.phone) return null;

  return (
    <div className="space-y-3">
      {/* Action principale : Appeler l'enseignant — vert plein, 56 px,
          pleine largeur. Le numéro n'apparaît pas sur le bouton. */}
      <a
        href={`tel:${enseignant.phone}`}
        className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] text-base font-semibold text-white transition-colors hover:bg-[#0F3D22]"
      >
        <Phone className="size-5" aria-hidden="true" />
        Appeler l&apos;enseignant
      </a>

      {/* Actions secondaires (52 px) : WhatsApp enseignant + position GPS
          vers l'enseignant. Petit écran : l'une sous l'autre. */}
      <div className="flex flex-col gap-3 sm:flex-row">
        {whatsappEnseignant ? (
          <a
            href={whatsappEnseignant}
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
          disabled={geoBusy || !ensWa}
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

      {/* Position refusée ou indisponible : message simple. */}
      {geoMessage ? (
        <p className="rounded-xl bg-[#FEF3C7] p-3 text-center text-sm font-semibold text-[#D97706]" role="status">
          {geoMessage}
        </p>
      ) : null}

      {/* EN DESSOUS, en plus petit : contacter les parents si
          l'enseignant ne répond pas. */}
      {parentsDigits ? (
        <div className="rounded-xl border border-[#E7DFD3] bg-[#F5F0E8]/60 p-3">
          <p className="text-center text-xs font-semibold uppercase tracking-wide text-[#78716C]">
            Contacter les parents
          </p>
          <div className="mt-2 flex gap-2">
            <a
              href={`tel:${parentsPhone}`}
              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-white text-sm font-semibold text-[#78716C] ring-1 ring-[#E7DFD3] transition-colors hover:bg-white"
            >
              <Phone className="size-4" aria-hidden="true" />
              Appeler
            </a>
            <a
              href={waLink(parentsDigits, `Bonjour, j'ai scanné la carte scolaire de ${elevePrenom}.`)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-white text-sm font-semibold text-[#78716C] ring-1 ring-[#E7DFD3] transition-colors hover:bg-white"
            >
              <MessageCircle className="size-4" aria-hidden="true" />
              WhatsApp
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}
