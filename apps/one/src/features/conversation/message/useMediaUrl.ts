import type { MediaId } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useSession } from "../../../session/provider.tsx"
import { loadable } from "./loadable.ts"

/** The URL an <img>, <video> or player loads for an uploaded file, resolved once per mount; null until then. */
export const useMediaUrl = (id: MediaId | null) => {
  const session = useSession()
  const [url, setUrl] = useState<{ id: MediaId; url: string } | null>(null)
  useEffect(() => {
    if (!id) return
    let live = true
    session
      .mediaUrl(id)
      .then(loadable)
      .then(
        (u) => live && setUrl({ id, url: u }),
        () => {},
      )
    return () => {
      live = false
    }
  }, [session, id])
  return url?.id === id ? url.url : null
}
