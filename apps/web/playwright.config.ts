import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: "http://localhost:5174",
    // The machine's Chrome; set PW_CHANNEL="" to use Playwright's own Chromium.
    ...(process.env["PW_CHANNEL"] === "" ? {} : { channel: process.env["PW_CHANNEL"] ?? "chrome" }),
    viewport: { width: 1400, height: 860 },
  },
  webServer: {
    // --bypass-lock: run beside a dev server (bun run dev) for the same app.
    command: "bunx vite --port 5174 --strictPort --bypass-lock",
    timeout: 120_000,
    url: "http://localhost:5174",
    reuseExistingServer: true,
  },
})
