import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Paragraf Takip | Netini ve hızını ölç",
  description: "Paragraf çalışma sürelerini, doğru ve yanlış sayılarını, netlerini ve gelişimini takip et.",
  applicationName: "Paragraf Takip",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Paragraf Takip" }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f5f7f4"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
