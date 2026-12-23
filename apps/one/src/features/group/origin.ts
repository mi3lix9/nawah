import { savedServer } from "../../session/backend.ts"

/** Where invite and template links point: the server this phone is on (it has no origin of its own). */
export const appOrigin = () => {
  const server = savedServer()
  return server?.kind === "real" ? server.url.replace(/\/+$/, "") : ""
}
