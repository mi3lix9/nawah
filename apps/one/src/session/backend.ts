// Native (the web has backend.web.ts): the in-memory fake unless the build sets ONE_PUBLIC_NAWAH_FAKE=0, so screenshots work without a server.
// Real mode talks to ONE_PUBLIC_NAWAH_URL (a phone has no same origin to fall back to).
import { layerReal } from "@nawah/client"
import type { Layer } from "effect"
import { localTokens } from "./storage.ts"

export const fake = process.env.ONE_PUBLIC_NAWAH_FAKE !== "0"

export const backend = (): Promise<Layer.Layer<never>> =>
  fake
    ? import("@nawah/client/fake").then((m) => m.layerFake(new m.FakeDb(Date.now)) as Layer.Layer<never>)
    : Promise.resolve(
        layerReal(
          (process.env.ONE_PUBLIC_NAWAH_URL ?? "http://10.0.2.2:4410").replace(/\/+$/, ""),
          localTokens,
        ) as Layer.Layer<never>,
      )
