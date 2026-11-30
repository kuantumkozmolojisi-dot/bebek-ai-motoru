import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Bebek AI Motoru",
    short_name: "Bebek AI",
    description: "Kendi bilgi havuzuyla çalışan deneysel yapay zekâ projesi",
    start_url: "/",
    display: "standalone",
    background_color: "#090d18",
    theme_color: "#090d18",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
