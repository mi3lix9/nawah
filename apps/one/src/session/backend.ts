// Native (the web has backend.web.ts): a phone has no same-origin server, so the person picks one on the welcome
// screen (the demo or a real server) and the device keeps the choice. Nothing saved: the build's
// ONE_PUBLIC_NAWAH_URL, else the demo with ONE_PUBLIC_NAWAH_FAKE=1, else none (the welcome asks).
import { layerReal } from "@nawah/client"
import { OPEN_RULES, WORKSPACE_RULES } from "@nawah/contracts"
import type { Layer } from "effect"
import { demo, type Server } from "./server.ts"
import { localTokens, readPref, writePref } from "./storage.ts"

/** The person can change the server here (no page origin to stick to). */
export const pickable = true

/** Demo data is for development builds (ONE_PUBLIC_NAWAH_FAKE=1) only: production offers its server and any other. */
export const demoAllowed = process.env.ONE_PUBLIC_NAWAH_FAKE === "1"

const envServer = (): Server | null => {
  const url = process.env.ONE_PUBLIC_NAWAH_URL?.replace(/\/+$/, "")
  if (url) return { kind: "real", url, name: null }
  return process.env.ONE_PUBLIC_NAWAH_FAKE === "1" ? demo : null
}

export const savedServer = (): Server | null => {
  const v = readPref("server")
  if (v === "demo") return demoAllowed ? demo : envServer()
  try {
    const s = JSON.parse(v ?? "null") as { url?: unknown; name?: unknown } | null
    if (s && typeof s.url === "string")
      return { kind: "real", url: s.url, name: typeof s.name === "string" ? s.name : null }
  } catch {
    // a broken value: as if nothing were saved
  }
  return envServer()
}

export const saveServer = (s: Server) =>
  writePref("server", s.kind === "demo" ? "demo" : JSON.stringify({ url: s.url, name: s.name }))

export const backend = (s: Server): Promise<Layer.Layer<never>> =>
  s.kind === "demo"
    ? import("@nawah/client/fake").then((m) => {
        const q = new Map((readPref("qa") ?? "").split("&").filter(Boolean).map((p) => p.split("=") as [string, string]))
        const db = new m.FakeDb(Date.now, {
          photoBucket: !q.has("nobucket"),
          rules: { ...(q.has("workspace") ? WORKSPACE_RULES : OPEN_RULES), ...(q.has("closed") ? { signUp: "closed" } : {}), ...(q.has("inviteonly") ? { signUp: "invite" } : {}) } as never,
          signedOut: q.has("signedout") || q.has("setup"),
          needsSetup: q.has("setup"), big: q.has("big"), member: q.get("as") === "member",
          fresh: q.has("fresh"), down: q.has("down"),
          ...(q.has("name") ? { serverName: q.get("name")! } : {}),
        })
        for (const tag of q.get("wait")?.split(",") ?? []) db.trouble.hold.add(tag)
        for (const tag of q.get("fail")?.split(",") ?? []) db.trouble.fail.add(tag)
        if (q.has("offline")) setTimeout(() => db.trouble.setOnline(false), 1000)
        if (q.has("nochannels")) for (const x of db.channels.members.values()) x.delete(db.meId)
        if (q.has("friends")) db.friends()
        if (q.has("shared")) db.shareMedia(Number(q.get("shared")) || 12)
        if (q.has("crowd")) db.crowd(Number(q.get("crowd")))
        const rooms = (db as unknown as { rooms: Map<string, { id: string; name: string }> }).rooms
        writePref("qaRooms", JSON.stringify([...(rooms?.values?.() ?? [])].map((r) => [r.name, r.id])))
        return m.layerFake(db) as Layer.Layer<never>
      })
    : Promise.resolve(layerReal(s.url, localTokens) as Layer.Layer<never>)
