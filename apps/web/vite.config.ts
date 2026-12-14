import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

export default defineConfig({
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
})
