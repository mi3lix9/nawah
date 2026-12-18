// Nawah on Railway: Postgres, the server, the web app and the One app (web build of apps/one). Apply with `railway config apply`.
// See docs/07-self-hosting.md ("Deploy on Railway").
import { bucket, defineRailway, github, postgres, project, service } from "railway/iac"

const repo = () => github("mi3lix9/nawah", { branch: "main" })

export default defineRailway(() => {
  const db = postgres("Postgres")
  // Group photos (S3-compatible). `server` reads the bucket's own variables.
  const photos = bucket("photos")

  const server = service("server", {
    source: repo(),
    build: {
      builder: "RAILPACK",
      buildCommand: "echo 'The server runs from source with Bun; nothing to build.'",
      watchPatterns: ["/apps/server/**", "/packages/contracts/**", "/bun.lock"],
    },
    start: "bun apps/server/src/main.ts",
    healthcheck: "/healthz",
    // The server is a single Cluster runner.
    replicas: 1,
    env: {
      DATABASE_URL: db.env.DATABASE_URL,
      PUBLIC_URL: "https://${{RAILWAY_PUBLIC_DOMAIN}}",
      WEB_ORIGINS: "https://${{web.RAILWAY_PUBLIC_DOMAIN}},https://${{one.RAILWAY_PUBLIC_DOMAIN}}",
      S3_ENDPOINT: "${{photos.ENDPOINT}}",
      S3_BUCKET: "${{photos.BUCKET}}",
      S3_ACCESS_KEY_ID: "${{photos.ACCESS_KEY_ID}}",
      S3_SECRET_ACCESS_KEY: "${{photos.SECRET_ACCESS_KEY}}",
      S3_REGION: "${{photos.REGION}}",
    },
  })

  const web = service("web", {
    source: repo(),
    build: {
      builder: "RAILPACK",
      buildCommand: "bun run --cwd apps/web build",
      watchPatterns: ["/apps/web/**", "/packages/client/**", "/packages/contracts/**", "/packages/ui/**", "/bun.lock"],
    },
    // --config is relative to dist: apps/web/serve.json (index.html no-cache, hashed assets cached).
    start: "bunx serve@14.2.4 --single --config ../serve.json --listen tcp://0.0.0.0:$PORT apps/web/dist",
    healthcheck: "/",
    env: {
      // Read when the web app is built: rebuild `web` (`railway redeploy --from-source`) after the server's domain changes.
      VITE_NAWAH_URL: "https://${{server.RAILWAY_PUBLIC_DOMAIN}}",
    },
  })

  // apps/one (One 3) from the repo's Dockerfile (its last stage, `one`). Railway passes service variables to the
  // Dockerfile's ARGs, so ONE_PUBLIC_NAWAH_URL is baked in at build time like VITE_NAWAH_URL: rebuild after the
  // server's domain changes.
  const one = service("one", {
    source: repo(),
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "Dockerfile",
      watchPatterns: [
        "/apps/one/**",
        "/packages/client/**",
        "/packages/contracts/**",
        "/packages/ui/**",
        "/bun.lock",
        "/Dockerfile",
      ],
    },
    healthcheck: "/",
    env: {
      ONE_PUBLIC_NAWAH_URL: "https://${{server.RAILWAY_PUBLIC_DOMAIN}}",
    },
  })

  return project("nawah", { resources: [db, photos, server, web, one] })
})
