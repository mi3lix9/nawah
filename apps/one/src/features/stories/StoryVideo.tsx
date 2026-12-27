// Native has no <video> element in One 3.11: the video's tile, and the system player from its button.
import { useEffect } from "react"
import { VideoPlayer, VideoThumb } from "../conversation/message/Video"

export interface StoryVideoProps {
  readonly url: string
  readonly paused: boolean
  readonly onReady?: () => void
  readonly onFailed?: () => void
}

export const StoryVideo = ({ url, onReady }: StoryVideoProps) => {
  useEffect(() => onReady?.(), [url])
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <div className="absolute inset-0">
        <VideoThumb url={url} />
      </div>
      <VideoPlayer url={url} />
    </div>
  )
}
