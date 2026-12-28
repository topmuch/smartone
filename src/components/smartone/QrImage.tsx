"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { cn } from "@/lib/utils";

/**
 * Rend un QR code réel (bibliothèque qrcode) à partir du payload fourni.
 * Utilisé partout : QR personnel, QR Maison, QR invitations.
 */
export function QrImage({
  value,
  size = 220,
  className,
}: {
  value: string;
  size?: number;
  className?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#064e3b", light: "#ffffff" },
    })
      .then((url) => {
        if (alive) setDataUrl(url);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className={cn("flex items-center justify-center rounded-xl bg-muted animate-pulse", className)}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <img
      src={dataUrl}
      alt={`QR code SmartOne : ${value}`}
      width={size}
      height={size}
      className={cn("animate-qr-pop rounded-xl", className)}
    />
  );
}

/** Télécharge le QR courant en PNG. */
export function QrDownloadButton({ value, filename, size = 512 }: { value: string; filename: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  useEffect(() => {
    QRCode.toDataURL(value, {
      width: size,
      margin: 3,
      errorCorrectionLevel: "H",
      color: { dark: "#064e3b", light: "#ffffff" },
    }).then(setDataUrl);
  }, [value, size]);

  if (!dataUrl) return null;
  return (
    <a
      href={dataUrl}
      download={filename}
      className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted"
    >
      Télécharger le PNG
    </a>
  );
}
