import tailwindcss from "@tailwindcss/vite"
import { defineConfig, loadEnv } from "vite"
import { parseServerUrl } from "./src/platform/serverUrl.ts"

export default defineConfig(({ command, mode }) => {
  // A set but hostless VITE_NAWAH_URL (Railway's "https://${{server.RAILWAY_PUBLIC_DOMAIN}}" before the
  // server has a domain) would ship an app that can't reach its server: fail the build instead.
  const url = loadEnv(mode, import.meta.dirname, "VITE_")["VITE_NAWAH_URL"]
  if (command === "build" && url && parseServerUrl(url) === null)
    throw new Error(`VITE_NAWAH_URL is "${url}", which has no host. Give the server a domain, then rebuild.`)
  return {
    base: "/",
    plugins: [tailwindcss()],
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
