import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import ServiceWorkerRegistrar from "@/components/smartone/ServiceWorkerRegistrar";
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
