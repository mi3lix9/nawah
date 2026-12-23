// The editor's look at a video (the part that is kept, over and over) or a Lottie file.
import { useEffect, useRef } from "react"
import { loadPlayer } from "../auth/Lottie.web.tsx"
import type { ClipPreviewProps } from "./ClipPreview.tsx"

const LottiePreview = ({ uri, style }: ClipPreviewProps) => {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let live = true
    let stop = () => {}
    void Promise.all([loadPlayer(), fetch(uri).then((r) => r.text())]).then(([DotLottie, data]) => {
      if (!live || !canvas.current) return
      const l = new DotLottie({ canvas: canvas.current, data, loop: true, autoplay: true })
      stop = () => l.destroy()
    })
    return () => {
      live = false
      stop()
    }
  }, [uri])
  return <canvas ref={canvas} style={style as React.CSSProperties} />
}

const VideoPreview = ({ uri, start, ms, style }: ClipPreviewProps) => {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    const from = start / 1000
    const restart = () => {
      v.currentTime = from
      void v.play().catch(() => {})
    }
    const tick = () => v.currentTime >= from + ms / 1000 && restart()
    restart()
    v.addEventListener("timeupdate", tick)
    v.addEventListener("ended", restart)
    return () => {
      v.removeEventListener("timeupdate", tick)
      v.removeEventListener("ended", restart)
    }
  }, [uri, start, ms])
  return (
    <video
      ref={ref}
      src={uri}
      muted
      playsInline
      className="pointer-events-none max-w-none"
      style={{ position: "absolute", ...(style as React.CSSProperties) }}
    />
  )
}

export const ClipPreview = (p: ClipPreviewProps) => (p.lottie ? <LottiePreview {...p} /> : <VideoPreview {...p} />)
