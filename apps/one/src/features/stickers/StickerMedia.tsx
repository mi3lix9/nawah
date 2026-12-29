// A sticker's picture on Android and iOS: images (GIF and WebP as the platform draws them). One 3.11 has no <video>
// and no Lottie player there, so those show their emoji, like a file that didn't load. The web: StickerMedia.web.tsx.
import { useState } from "react"
import { Fallback, type StickerMediaProps, useStickerUrl } from "./mediaShared.tsx"

export const StickerMedia = ({ sticker, size }: StickerMediaProps) => {
  const url = useStickerUrl(sticker.mediaId)
  const [failed, setFailed] = useState(false)
  if (sticker.format !== "image" || failed || url === "failed") return <Fallback emoji={sticker.tags[0]!} size={size} />
  return url ? (
    <img
      src={url}
      alt=""
      className="object-contain"
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
    />
  ) : (
    // `block`: a span has no size of its own here, and the row would grow under the reader when the picture comes.
    <span className="block" style={{ width: size, height: size }} />
  )
}
