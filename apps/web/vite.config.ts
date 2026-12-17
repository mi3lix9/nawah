import tailwindcss from "@tailwindcss/vite"
import { defineConfig, loadEnv } from "vite"
import { VitePWA } from "vite-plugin-pwa"
import { parseServerUrl } from "./src/platform/serverUrl.ts"

export default defineConfig(({ command, mode }) => {
  // A set but hostless VITE_NAWAH_URL (Railway's "https://${{server.RAILWAY_PUBLIC_DOMAIN}}" before the
  // server has a domain) would ship an app that can't reach its server: fail the build instead.
  const url = loadEnv(mode, import.meta.dirname, "VITE_")["VITE_NAWAH_URL"]
  if (command === "build" && url && parseServerUrl(url) === null)
    throw new Error(`VITE_NAWAH_URL is "${url}", which has no host. Give the server a domain, then rebuild.`)
  return {
    base: "/",
    plugins: [
      tailwindcss(),
      // Installable PWA. main.ts registers the worker (not in T3 desktop); it precaches the shell only,
      // so the server's routes always go to the network.
      VitePWA({
        injectRegister: false,
        registerType: "autoUpdate",
        manifest: {
          name: "Nawah",
          short_name: "Nawah",
          description: "Chats, Groups and Bots",
          display: "standalone",
          theme_color: "#ffffff",
          background_color: "#ffffff",
          icons: [
            { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
            { src: "maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
          navigateFallbackDenylist: [/^\/(api|rpc|connector|healthz)(\/|$)/],
        },
      }),
    ],
    resolve: { dedupe: ["effect"] },
    server: {
      port: 4411,
      strictPort: true,
      // The app talks to its own origin by default (SPEC §10.1); in dev that is this server.
      proxy: {
        "/api": "http://localhost:4410",
        "/rpc": { target: "ws://localhost:4410", ws: true },
      },
    },
  }
})
