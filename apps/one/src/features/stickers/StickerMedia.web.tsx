// A sticker's picture in the browser: an image, a silent video, or a Lottie file on the onboarding's player. Big ones
// loop. Small ones play once, then again on a hover or tap. With reduced motion nothing moves until it is played.
import { animationMs } from "@nawah/client"
import { useEffect, useRef, useState } from "react"
import { loadPlayer } from "../auth/Lottie.web.tsx"
import { useReducedMotion } from "../auth/story.web.ts"
import { Fallback, type StickerMediaProps, useStickerUrl } from "./mediaShared.tsx"

interface Part {
  readonly url: string
  readonly size: number
  readonly loop: boolean
  readonly play: number
  readonly reduced: boolean
  readonly onFail: () => void
}

/** An image file's bytes and how long it moves (null: it doesn't), by media id; the newest 200. */
const files = new Map<string, Promise<{ readonly blob: Blob; readonly ms: number | null }>>()
const fileOf = (id: string, url: string) => {
  const known = files.get(id)
  if (known) return known
  const file = fetch(url).then(async (r) => {
    if (!r.ok) throw new Error(String(r.status))
    const blob = await r.blob()
    return { blob, ms: animationMs(new Uint8Array(await blob.arrayBuffer())) }
  })
  files.set(id, file)
  if (files.size > 200) files.delete(files.keys().next().value!)
  file.catch(() => files.delete(id))
  return file
}

/** An animated picture has no pause: it plays as an <img> for one round, over its first frame on a canvas. */
const OnceImage = ({ id, url, size, play, reduced, onFail }: Part & { id: string }) => {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [file, setFile] = useState<{ blob: Blob; ms: number | null } | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const [plain, setPlain] = useState(false)
  useEffect(() => {
    let live = true
    fileOf(id, url).then(
      (f) => live && (f.ms === null ? setPlain(true) : setFile(f)),
      // Not readable from here (another origin): the plain picture still shows.
      () => live && setPlain(true),
    )
    return () => {
      live = false
    }
  }, [id, url])
  useEffect(() => {
    if (!file) return
    let live = true
    void createImageBitmap(file.blob).then((bitmap) => {
      const c = canvas.current
      if (live && c) {
        const k = Math.min(1, (size * 2) / Math.max(bitmap.width, bitmap.height))
        c.width = Math.max(1, Math.round(bitmap.width * k))
        c.height = Math.max(1, Math.round(bitmap.height * k))
        c.getContext("2d")!.drawImage(bitmap, 0, 0, c.width, c.height)
      }
      bitmap.close()
    }, onFail)
    return () => {
      live = false
    }
  }, [file, size])
  useEffect(() => {
    if (!file || (reduced && play === 0)) return
    // A new address each time, so the picture starts from its first frame.
    const src = URL.createObjectURL(file.blob)
    setPlaying(src)
    const timer = setTimeout(() => setPlaying(null), file.ms ?? 0)
    return () => {
      clearTimeout(timer)
      setPlaying(null)
      URL.revokeObjectURL(src)
    }
  }, [file, play, reduced])
  if (plain) return <img src={url} alt="" className="h-full w-full object-contain" onError={onFail} />
  return (
    <span className="relative block h-full w-full">
      <canvas ref={canvas} className={`h-full w-full object-contain ${playing ? "opacity-0" : ""}`} />
      {playing ? <img src={playing} alt="" className="absolute inset-0 h-full w-full object-contain" /> : null}
    </span>
  )
}

const VideoSticker = ({ url, loop, play, reduced, onFail }: Part) => {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v || (reduced && play === 0)) return
    v.currentTime = 0
    void v.play().catch(() => {})
  }, [play, reduced, url])
  return (
    <video
      ref={ref}
      src={reduced ? `${url}#t=0.01` : url}
      loop={loop && !reduced}
      muted
      playsInline
      preload="auto"
      className="h-full w-full object-contain"
      onError={onFail}
    />
  )
}

const LottieSticker = ({ url, loop, play, reduced, onFail }: Part) => {
  const canvas = useRef<HTMLCanvasElement>(null)
  const lottie = useRef<import("@lottiefiles/dotlottie-web").DotLottie | null>(null)
  const now = useRef({ play, reduced })
  now.current = { play, reduced }
  useEffect(() => {
    let live = true
    Promise.all([loadPlayer(), fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))])
      .then(([DotLottie, data]) => {
        if (!live || !canvas.current) return
        const l = new DotLottie({
          canvas: canvas.current,
          data,
          loop: loop && !reduced,
          renderConfig: { autoResize: true, freezeOnOffscreen: true },
        })
        l.addEventListener("load", () => {
          if (now.current.reduced && now.current.play === 0) l.setFrame(0)
          else l.play()
        })
        l.addEventListener("loadError", () => live && onFail())
        lottie.current = l
      })
      .catch(() => live && onFail())
    return () => {
      live = false
      lottie.current?.destroy()
      lottie.current = null
    }
  }, [url, loop, reduced])
  useEffect(() => {
    const l = lottie.current
    if (play === 0 || !l?.isLoaded) return
    l.stop()
    l.play()
  }, [play])
  return <canvas ref={canvas} className="h-full w-full" />
}

export const StickerMedia = ({ sticker, size, loop, play }: StickerMediaProps) => {
  const url = useStickerUrl(sticker.mediaId)
  const reduced = useReducedMotion()
  const [failed, setFailed] = useState<string | null>(null)
  if (url === "failed" || failed === sticker.mediaId) return <Fallback emoji={sticker.tags[0]!} size={size} />
  const part = url === null ? null : { url, size, loop, play, reduced, onFail: () => setFailed(sticker.mediaId) }
  return (
    // The pointer goes to the button around it: a browser would start dragging the image itself.
    <span className="pointer-events-none block" style={{ width: size, height: size }}>
      {part === null ? null : sticker.format === "video" ? (
        <VideoSticker {...part} />
      ) : sticker.format === "lottie" ? (
        <LottieSticker {...part} />
      ) : loop && !reduced ? (
        <img src={part.url} alt="" className="h-full w-full object-contain" onError={part.onFail} />
      ) : (
        <OnceImage key={sticker.mediaId} id={sticker.mediaId} {...part} />
      )}
    </span>
  )
}
