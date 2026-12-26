// The browser plays a Story's video: from the start, paused while the Story is.
import { useEffect, useRef } from "react"
import type { StoryVideoProps } from "./StoryVideo.tsx"

export const StoryVideo = ({ url, paused, onReady, onFailed }: StoryVideoProps) => {
  const ref = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (paused) return v.pause()
    // A browser may refuse to start one with sound; then it plays without.
    void v.play().catch(() => {
      v.muted = true
      void v.play().catch(() => {})
    })
  }, [paused])
  return (
    <video
      ref={ref}
      src={url}
      autoPlay
      playsInline
      className="h-full w-full object-cover"
      onPlaying={() => onReady?.()}
      onError={() => onFailed?.()}
    />
  )
}
