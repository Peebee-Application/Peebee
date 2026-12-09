import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Peebee Provider", short_name: "Provider", id: "/", start_url: "/", scope: "/",
    display: "standalone", background_color: "#ffffff", theme_color: "#c9a227",
    icons: [192, 512].map(size => ({ src: `/icons/icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png" })),
  };
}
