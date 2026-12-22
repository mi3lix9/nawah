import { buildPage, PAGE_IMAGES_WAIT_MS, readyPage } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useSession } from "../../../session/provider.tsx"

/**
 * The page's source to show, null while its images are on their way. Once there is one it never changes: a frame whose
 * source changes would reload in front of the reader, and its leave guard would take that for the page leaving.
 */
export const usePage = (m: Message): string | null => {
  const session = useSession()
  const [shown, setShown] = useState<{ id: string; source: string } | null>(() => {
    const source = readyPage(m)
    return source === null ? null : { id: m.id, source }
  })
  const done = shown?.id === m.id
  useEffect(() => {
    if (done) return
    const show = (source: string) => setShown({ id: m.id, source })
    if (m.pageImages === null) {
      const timer = setTimeout(() => show(m.body), PAGE_IMAGES_WAIT_MS)
      return () => clearTimeout(timer)
    }
    let live = true
    void buildPage(m, (id) => session.mediaUrl(id)).then((source) => live && show(source))
    return () => {
      live = false
    }
  }, [done, m.id, m.body, m.pageImages, session])
  return done ? shown.source : null
}
