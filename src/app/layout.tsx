import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/service-worker-register";

export const metadata: Metadata = {
  title: "Bebek AI Motoru",
  description: "Kendi bilgi havuzundan öğrenen, yerel algoritmalarla çalışan deneysel yapay zekâ projesi.",
  applicationName: "Bebek AI Motoru",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#090d18",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="tr">
      <body>
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
