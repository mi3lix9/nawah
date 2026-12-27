import type { MediaId } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useSession } from "../../../session/provider.tsx"
import { loadable } from "./loadable"

/** An uploaded file's URL, resolved once per mount; `failed` when the server didn't give one, `retry` asks again. */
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
  return {
    url: mine?.url ?? null,
    failed: mine !== null && mine.url === null,
    retry: () => {
      setGot(null)
      setTries((n) => n + 1)
    },
  }
}

/** The URL an <img>, <video> or player loads for an uploaded file; null until then. */
export const useMediaUrl = (id: MediaId | null) => useMedia(id).url
