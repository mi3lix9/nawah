import { PostgreSqlContainer } from "@testcontainers/postgresql"
import type { TestProject } from "vitest/node"

/**
 * One Postgres for the whole run. Each test file gets its own database in it.
 * `TEST_DATABASE_URL` reuses a running server (e.g. `bun run db:up` on :5433) instead of starting a container:
 * handy when Docker can't publish ports, or several worktrees share one engine.
 */
export default async function setup(project: TestProject) {
  const existing = process.env["TEST_DATABASE_URL"]
  if (existing) {
    project.provide("pgUri", existing)
    return async () => {}
  }
  const container = await new PostgreSqlContainer("postgres:17-alpine").start()
  project.provide("pgUri", container.getConnectionUri())
  return async () => {
    await container.stop()
  }
}

declare module "vitest" {
  export interface ProvidedContext {
    pgUri: string
  }
}
