// The preview of the draft's first link, at the top of the composer; its cross sends the link without it.
import type { LinkPreview } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { useMediaUrl } from "../message/useMediaUrl.ts"
import { PillRow } from "./Over.tsx"
import { dismissLink, draftLink } from "./send.ts"

/** Previews the composer fetched, by link: retyping or another draft with the same link shows it at once. */
const cache = new Map<string, LinkPreview | null>()

/** `links.preview` for the draft's link, 500 ms after it stops changing; null on nothing to show or a failure. */
const usePreview = (url: string | null): { readonly url: string; readonly preview?: LinkPreview } | null => {
  const session = useSession()
  const [, setLoaded] = useState(0)
  useEffect(() => {
    if (url === null || cache.has(url)) return
    let live = true
    const timer = setTimeout(() => {
      session
        .call("links.preview", { url })
        .then(
          (p) => cache.set(url, p),
          () => cache.set(url, null),
        )
        .finally(() => live && setLoaded((n) => n + 1))
    }, 500)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, url])
  if (url === null) return null
  if (!cache.has(url)) return { url }
  const preview = cache.get(url)
  return preview ? { url, preview } : null
}

export const LinkRow = ({ draftKey }: { draftKey: string }) => {
  const draft = useUi((u) => u.drafts[draftKey] ?? "")
  const dismissed = useUi((u) => u.linkDismissed[draftKey])
  const choice = draftLink(draft, dismissed)
  const found = usePreview(choice ? choice.url : null)
  const thumb = useMediaUrl(found?.preview?.image?.id ?? null)
  if (!found) return null
  const p = found.preview
  return (
    <PillRow
      data-link-strip=""
      icon="link"
      {...(p?.image
        ? {
            lead: (
              <span className="-ms-1.5 h-13 w-13 shrink-0 overflow-hidden rounded-control bg-field">
                {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" /> : null}
              </span>
            ),
          }
        : {})}
      title={p ? (p.title ?? p.siteName ?? found.url) : t("link.loading")}
      sub={p ? (p.title ? (p.siteName ?? p.description) : p.description) : found.url}
      close={t("link.removePreview")}
      onClose={() => dismissLink(draftKey, found.url)}
    />
  )
}
