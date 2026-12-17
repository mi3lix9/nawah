import { assert, describe, it } from "@effect/vitest"
import type { ConfigEnv, UserConfig } from "vite"
import config from "../../vite.config.ts"

/** Runs the Vite config the way `vite build` does, with VITE_NAWAH_URL set to `value`. */
const build = (value: string | undefined) => {
  const saved = process.env["VITE_NAWAH_URL"]
  if (value === undefined) delete process.env["VITE_NAWAH_URL"]
  else process.env["VITE_NAWAH_URL"] = value
  try {
    return (config as (env: ConfigEnv) => UserConfig)({ command: "build", mode: "production" })
  } finally {
    if (saved === undefined) delete process.env["VITE_NAWAH_URL"]
    else process.env["VITE_NAWAH_URL"] = saved
  }
}

describe("web build checks VITE_NAWAH_URL", () => {
  it('fails on "https://" (the server had no public domain yet)', () => {
    assert.throws(() => build("https://"), /VITE_NAWAH_URL/)
  })
  it("passes when unset (same origin)", () => {
    build(undefined)
  })
  it("passes with a real URL", () => {
    build("https://srv.example.com")
  })
})
