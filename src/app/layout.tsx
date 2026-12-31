import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Net Takibi | Netini ve hızını ölç",
  description: "TYT paragraf çalışmalarını, sürelerini, netlerini ve gelişimini tek yerden takip et.",
  applicationName: "Net Takibi",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Net Takibi" }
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
