import type { MediaId } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useSession } from "../../../session/provider.tsx"
import { loadable } from "./loadable"

/** A phone's own loaders refuse plain HTTP, though the rest of the app works with such a server. */
const refused = (url: string) => process.env.ONE_PLATFORM !== "web" && /^http:/i.test(url)

/** An uploaded file's URL, resolved once per mount; `failed` when the server didn't give one, `retry` asks again, and so
 *  does the connection when it is back. `insecure`: the server has no HTTPS, so asking again won't help. */
export const useMedia = (id: MediaId | null) => {
  const session = useSession()
  const [got, setGot] = useState<{ id: MediaId; url: string | null } | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!id) return
    let live = true
    session
      .mediaUrl(id)
      .then(loadable)
      .then(
        (url) => live && setGot({ id, url }),
        () => live && setGot({ id, url: null }),
      )
    return () => {
      live = false
    }
  }, [session, id, tries])
  const mine = got?.id === id ? got : null
  const insecure = !!mine?.url && refused(mine.url)
  const failed = mine !== null && mine.url === null
  useEffect(() => {
    if (!failed) return
    let was = session.getState().connection
    return session.subscribe(() => {
      const now = session.getState().connection
      if (now === "online" && was !== "online") setTries((n) => n + 1)
      was = now
    })
  }, [session, failed])
  return {
    url: insecure ? null : (mine?.url ?? null),
    failed: failed || insecure,
    insecure,
    /** For another app or a download, which plain HTTP doesn't stop. */
    link: mine?.url ?? null,
    retry: () => {
      setGot(null)
      setTries((n) => n + 1)
    },
  }
}

/** The URL an <img>, <video> or player loads for an uploaded file; null until then. */
export const useMediaUrl = (id: MediaId | null) => useMedia(id).url
