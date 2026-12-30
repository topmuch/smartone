import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import ServiceWorkerRegistrar from "@/components/smartone/ServiceWorkerRegistrar";
import BanniereSysteme from "@/components/smartone/BanniereSysteme";
import ImpersonationBanner from "@/components/smartone/ImpersonationBanner";
import { getSeoSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoSettings();
  const metadata: Metadata = {
    title: {
      default: seo.siteTitle || "SmartOne — Résidences connectées de luxe à Dakar",
      template: "%s · SmartOne",
    },
    description: seo.siteDescription,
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
  if (seo.keywords) {
    metadata.keywords = seo.keywords.split(",").map((k) => k.trim()).filter(Boolean);
  }
  if (seo.ogImage) {
    metadata.openGraph = { images: [{ url: seo.ogImage }] };
    metadata.twitter = { card: "summary_large_image", images: [seo.ogImage] };
  }
  return metadata;
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#065f46",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Script anti-FOUC : applique le thème mémorisé avant le premier rendu.
  const themeInit = `(function(){try{var t=localStorage.getItem("smartone-theme");var d=t==="dark"||(!t&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(d){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}}catch(e){}})();`;

  return (
    <html lang="fr" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: themeInit }} />
        <BanniereSysteme />
        {children}
        <ImpersonationBanner />
        <Toaster position="top-center" richColors />
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
