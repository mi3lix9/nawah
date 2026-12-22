// What both players of a sticker share: its props, its file's address, and the emoji that stands in for it.
import type { Sticker } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useSession } from "../../session/provider.tsx"
import { loadable } from "../conversation/message/loadable"

export interface StickerMediaProps {
  readonly sticker: Pick<Sticker, "mediaId" | "format" | "tags">
  readonly size: number
  /** Big ones loop; the others play once, then again when `play` goes up (a hover or a tap). */
  readonly loop: boolean
  readonly play: number
}

/** The sticker's file as a URL to draw; null while it is on its way, "failed" when it can't be had. */
export const useStickerUrl = (mediaId: Sticker["mediaId"]): string | "failed" | null => {
  const session = useSession()
  const [got, setGot] = useState<{ readonly id: string; readonly url: string } | null>(null)
  useEffect(() => {
    let live = true
    session
      .mediaUrl(mediaId)
      .then(loadable)
      .then(
        (url) => live && setGot({ id: mediaId, url }),
        () => live && setGot({ id: mediaId, url: "failed" }),
      )
    return () => {
      live = false
    }
  }, [session, mediaId])
  return got?.id === mediaId ? got.url : null
}

/** What stands in for a sticker that can't be drawn: the emoji it is tagged with. */
export const Fallback = ({ emoji, size }: { emoji: string; size: number }) => (
  <span
    aria-hidden="true"
    data-sticker-fallback=""
    className="flex items-center justify-center leading-none"
    style={{ width: size, height: size, fontSize: Math.round(size * 0.78) }}
  >
    {emoji}
  </span>
)
