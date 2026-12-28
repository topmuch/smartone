import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import ServiceWorkerRegistrar from "@/components/smartone/ServiceWorkerRegistrar";

export const metadata: Metadata = {
  title: {
    default: "SmartOne — Résidences connectées de luxe à Dakar",
    template: "%s · SmartOne",
  },
  description:
    "Savoir qui entre, qui est à la maison, et gérer toute la vie de la résidence depuis le téléphone. QR temps réel pour résidences sécurisées à Dakar : Almadies, Ngor, Mermoz, Fann.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "SmartOne",
  },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/icon-192.png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#065f46",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        {children}
        <Toaster position="top-center" richColors />
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
