import type { MetadataRoute } from "next";

/*
 * The web manifest: lets ural be added to a phone's home screen and open
 * without the browser's bars. The icons are copies of the files in /logo.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ural",
    short_name: "ural",
    start_url: "/",
    display: "standalone",
    // The entry screen is black; the app itself is the canvas colour.
    background_color: "#000000",
    theme_color: "#0F0F0F",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
