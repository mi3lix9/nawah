import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

export default defineConfig({
  base: "/",
  plugins: [tailwindcss()],
  resolve: { dedupe: ["effect"] },
  server: { port: 4411, strictPort: true },
})
