// The browser plays a story's video: from the start, paused while the story is held or a sheet is open.
import { useEffect, useRef } from "react"

export const StoryVideo = ({ url, paused }: { url: string; paused: boolean }) => {
  const ref = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (paused) v.pause()
    // Autoplay with sound can be refused; then it plays muted.
    else
      void v.play().catch(() => {
        v.muted = true
        void v.play().catch(() => {})
      })
  }, [paused])
  return <video ref={ref} src={url} autoPlay playsInline className="h-full w-full object-cover" />
}
