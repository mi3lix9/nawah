// The servers the app's publisher blocked (specs/policies/SPEC.md §5): a small file on the publisher's server. Phones
// only; the last list stays on the device and counts while a new one can't be had.
import { isBlocked, readBlocked } from "@nawah/client"
import { useSyncExternalStore } from "react"
import { pickable } from "./backend.ts"
import type { Server } from "./server.ts"
import { readPref, writePref } from "./storage.ts"

const KEY = "blockedServers"
const LIST = process.env.ONE_PUBLIC_NAWAH_BLOCKED_SERVERS
const WAIT_MS = 5000

let hosts: ReadonlyArray<string> = pickable ? (readBlocked(readPref(KEY) ?? "") ?? []) : []
const listeners = new Set<() => void>()

/** Gets the list; whatever goes wrong, the last one stays. Never rejects. */
export const refreshBlocked = async (list: string | undefined = LIST): Promise<ReadonlyArray<string>> => {
  if (!pickable || !list?.startsWith("https://")) return hosts
  const text = await Promise.race([
    fetch(list, { cache: "no-store" }).then((res) => (res.ok ? res.text() : null)),
    new Promise<null>((done) => setTimeout(() => done(null), WAIT_MS)),
  ]).catch(() => null)
  const next = text === null ? null : readBlocked(text)
  if (text === null || next === null) return hosts
  hosts = next
  writePref(KEY, text)
  listeners.forEach((l) => l())
  return hosts
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** The server in use was blocked. */
export const useServerBlocked = (server: Server | null): boolean => {
  const list = useSyncExternalStore(
    subscribe,
    () => hosts,
    () => hosts,
  )
  return server?.kind === "real" && isBlocked(server.url, list)
}
