// Web (native: backend.ts): `?fake=1` (or ONE_PUBLIC_NAWAH_FAKE=1) runs the in-memory backend, `?nobucket` plays a server without S3_*.
// Real mode talks to ONE_PUBLIC_NAWAH_URL, else this origin (apps/web/src/main.ts, platform/serverUrl.ts).
import { layerReal } from "@nawah/client"
import type { Layer } from "effect"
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
export const fake = query.has("fake") || process.env.ONE_PUBLIC_NAWAH_FAKE === "1"

// Only the fake is a dynamic import, so it stays out of the production bundle unless the flag is set.
export const backend = (): Promise<Layer.Layer<never>> =>
  fake
    ? import("@nawah/client/fake").then(
        (m) => m.layerFake(new m.FakeDb(Date.now, { photoBucket: !query.has("nobucket") })) as Layer.Layer<never>,
      )
    : Promise.resolve(
        layerReal(
          parseServerUrl(process.env.ONE_PUBLIC_NAWAH_URL) ?? location.origin,
          localTokens,
        ) as Layer.Layer<never>,
      )
