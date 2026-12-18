import type { OneProjectOptions } from "one"

export default {
  app: { name: "Nawah", scheme: "nawah" },
  web: { defaultRenderMode: "spa" },
  native: { app: { android: { applicationId: "app.nawah.one" } } },
} satisfies OneProjectOptions
