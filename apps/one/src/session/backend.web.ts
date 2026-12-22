// Web (native: backend.ts): `?fake=1` (or ONE_PUBLIC_NAWAH_FAKE=1) runs the in-memory backend, `?nobucket` plays a server without S3_*.
// Real mode talks to ONE_PUBLIC_NAWAH_URL, else this origin (apps/web/src/main.ts, platform/serverUrl.ts).
// The server is fixed here: no picker on the web.
import { layerReal } from "@nawah/client"
import { WORKSPACE_RULES } from "@nawah/contracts"
import type { Layer } from "effect"
import { demo, type Server } from "./server.ts"
import { localTokens } from "./storage.ts"

/** `value` as a server URL without a trailing slash, or null when it isn't one with a host (e.g. "https://"). */
export const parseServerUrl = (value: string | undefined): string | null => {
  try {
    return value && new URL(value).host ? value.replace(/\/+$/, "") : null
  } catch {
    return null
  }
}

const query = new URLSearchParams(location.search)
const fake = query.has("fake") || process.env.ONE_PUBLIC_NAWAH_FAKE === "1"

export const pickable = false

/** The server sheet never shows on the web (its server is the page origin); `?fake=1` is the web's demo. */
export const demoAllowed = false

export const savedServer = (): Server | null =>
  fake ? demo : { kind: "real", url: parseServerUrl(process.env.ONE_PUBLIC_NAWAH_URL) ?? location.origin, name: null }

export const saveServer = (_: Server) => {}

// Only the fake is a dynamic import, so it stays out of the production bundle unless the flag is set.
export const backend = (s: Server): Promise<Layer.Layer<never>> =>
  s.kind === "demo"
    ? import("@nawah/client/fake").then(
        (m) =>
          m.layerFake(
            new m.FakeDb(Date.now, {
              photoBucket: !query.has("nobucket"),
              ...(query.has("workspace") ? { rules: WORKSPACE_RULES } : {}),
            }),
          ) as Layer.Layer<never>,
      )
    : Promise.resolve(layerReal(s.url, localTokens) as Layer.Layer<never>)
