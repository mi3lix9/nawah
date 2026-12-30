import { copyFile, mkdir, rename } from "node:fs/promises"
import { dirname, join } from "node:path"
import { defaultConfigPath } from "./config.ts"

/** Folders `npx`, `bunx` and `pnpm dlx` keep a package in only for a while. */
const PASSING = /[\\/](_npx|\.?bunx-[^\\/]+|dlx(-[^\\/]+)?)[\\/]/

/** Where the copy lives: beside the config, so one folder holds all the connector keeps. */
export const stableCopyPath = () => join(dirname(defaultConfigPath()), "nawah-connector.mjs")

/**
 * The script T3 and the background service may start later. The npm package is one file, so when it runs out of a
 * passing folder it leaves a copy of itself behind: some `bunx` keep it in /tmp, which a restart empties. Anywhere
 * else (a global install, a clone) it is the script itself.
 */
export const stableScript = async (script = process.argv[1] ?? "nawah-connector", copy = stableCopyPath()) => {
  if (!PASSING.test(script)) return script
  await mkdir(dirname(copy), { recursive: true, mode: 0o700 })
  // Renamed into place: T3 may start the copy for an agent at any moment.
  const next = `${copy}.${process.pid}`
  await copyFile(script, next)
  await rename(next, copy)
  return copy
}
